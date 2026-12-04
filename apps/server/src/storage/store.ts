import { PrismaClient, type Prisma } from '@prisma/client';
import {
  BotController,
  GameEngine,
  ReplayRecorder,
  TICK_RATE,
  type ReplayData,
} from '@tetrax/engine';
import { Redis } from 'ioredis';
import type { LeaderboardMode, UpsertUserSettingsBody } from '../schemas.js';

export interface StoredUser {
  readonly id: string;
  readonly username: string;
  elo: number;
  wins: number;
  losses: number;
}

export interface StoredRun {
  readonly id: string;
  readonly userId: string;
  readonly username: string;
  readonly mode: LeaderboardMode;
  readonly score: number;
  readonly lines: number;
  readonly level: number;
  readonly durationMs: number;
  readonly pps: number;
  readonly seed: number;
  readonly stateHash: string;
  readonly verified: boolean;
  readonly replay: ReplayData;
  readonly createdAt: string;
}

export interface LeaderboardEntryDto {
  readonly rank: number;
  readonly runId: string;
  readonly username: string;
  readonly mode: LeaderboardMode;
  readonly score: number;
  readonly lines: number;
  readonly durationMs: number;
  readonly pps: number;
  readonly createdAt: string;
  readonly verified: boolean;
}

export interface MatchRecordInput {
  readonly roomCode: string | null;
  readonly seed: number;
  readonly playerAUsername: string;
  readonly playerBUsername: string;
  readonly winnerUsername: string | null;
  readonly reason: string;
  readonly playerAEloOld: number;
  readonly playerAEloNew: number;
  readonly playerBEloOld: number;
  readonly playerBEloNew: number;
}

class InMemoryZSet {
  private readonly members = new Map<string, number>();

  public zadd(score: number, member: string): void {
    this.members.set(member, score);
  }

  public zrem(member: string): void {
    this.members.delete(member);
  }

  public zrange(start: number, stop: number): string[] {
    const sorted = [...this.members.entries()].sort((a, b) => a[1] - b[1]);
    return sorted.slice(start, stop + 1).map(([m]) => m);
  }

  public zrevrange(start: number, stop: number): string[] {
    const sorted = [...this.members.entries()].sort((a, b) => b[1] - a[1]);
    return sorted.slice(start, stop + 1).map(([m]) => m);
  }

  public zrank(member: string): number | null {
    const sorted = [...this.members.entries()].sort((a, b) => a[1] - b[1]);
    const idx = sorted.findIndex(([m]) => m === member);
    return idx === -1 ? null : idx;
  }

  public zrevrank(member: string): number | null {
    const sorted = [...this.members.entries()].sort((a, b) => b[1] - a[1]);
    const idx = sorted.findIndex(([m]) => m === member);
    return idx === -1 ? null : idx;
  }

  public entries(): Array<{ member: string; score: number }> {
    return [...this.members.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([member, score]) => ({ member, score }));
  }
}

function leaderboardKey(mode: LeaderboardMode): string {
  return `tetrax:lb:${mode}`;
}

function generateSampleVerifiedRun(
  mode: LeaderboardMode,
  seed: number,
  maxTicks: number,
): ReplayData {
  const config = {
    mode,
    seed,
    startLevel: 1,
    allow180: true,
  } as const;
  const engine = new GameEngine(config);
  const recorder = new ReplayRecorder(config);
  const bot = new BotController('MASTER');

  for (let i = 0; i < maxTicks; i++) {
    if (engine.getStatus() !== 'PLAYING') break;
    const actions = bot.nextTickActions(engine.getSnapshot());
    const targetTick = engine.getTick() + 1;
    if (actions.length > 0) {
      recorder.recordActions(targetTick, actions);
    }
    engine.stepTick(actions);
  }

  return recorder.export(engine);
}

/**
 * Production storage layer backed by Prisma (PostgreSQL) and Redis (ZSETs),
 * with automatic in-memory fallback when local DB/Redis services are offline.
 */
export class TetraxStore {
  private prisma: PrismaClient | null = null;
  private redis: Redis | null = null;
  private useMemoryDb = true;
  private useMemoryRedis = true;

  private readonly memUsers = new Map<string, StoredUser>();
  private readonly memSettings = new Map<string, UpsertUserSettingsBody>();
  private readonly memRuns = new Map<string, StoredRun>();
  private readonly memZSets = new Map<string, InMemoryZSet>();
  private nextId = 1;

  public constructor(options?: { readonly forceMemory?: boolean }) {
    if (!options?.forceMemory) {
      this.tryInitializeExternalClients();
    }
    this.seedInitialSamples();
  }

  private tryInitializeExternalClients(): void {
    const dbUrl = process.env.DATABASE_URL;
    const redisUrl = process.env.REDIS_URL;

    if (dbUrl && dbUrl.length > 0) {
      this.prisma = new PrismaClient();
      this.prisma
        .$connect()
        .then(() => {
          this.useMemoryDb = false;
        })
        .catch(() => {
          this.useMemoryDb = true;
        });
    }

    if (redisUrl && redisUrl.length > 0) {
      const client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
      });
      client.on('error', () => {
        this.useMemoryRedis = true;
      });
      client
        .connect()
        .then(() => {
          this.redis = client;
          this.useMemoryRedis = false;
        })
        .catch(() => {
          this.useMemoryRedis = true;
        });
    }
  }

  private getMemZSet(key: string): InMemoryZSet {
    let set = this.memZSets.get(key);
    if (!set) {
      set = new InMemoryZSet();
      this.memZSets.set(key, set);
    }
    return set;
  }

  private seedInitialSamples(): void {
    const sprintReplay = generateSampleVerifiedRun('SPRINT', 1001, 4500);
    const blitzReplay = generateSampleVerifiedRun('BLITZ', 2002, 7200);
    const marathonReplay = generateSampleVerifiedRun('MARATHON', 3003, 1200);

    const samples: Array<{ username: string; replay: ReplayData }> = [
      { username: 'Kurogane', replay: sprintReplay },
      { username: 'Valkyrie', replay: blitzReplay },
      { username: 'ObsidianAI', replay: marathonReplay },
    ];

    for (const s of samples) {
      const user = this.ensureMemoryUser(s.username);
      const mode = s.replay.config.mode as LeaderboardMode;
      if (mode === 'SPRINT' && s.replay.finalStats.status !== 'COMPLETED') {
        continue;
      }
      const durationMs = Math.round((s.replay.finalStats.ticks / TICK_RATE) * 1000);
      const pps =
        s.replay.finalStats.ticks > 0
          ? s.replay.finalStats.piecesPlaced / (s.replay.finalStats.ticks / TICK_RATE)
          : 0;
      const runId = `sample-${mode.toLowerCase()}-${this.nextId++}`;
      const stored: StoredRun = {
        id: runId,
        userId: user.id,
        username: user.username,
        mode,
        score: s.replay.finalStats.score,
        lines: s.replay.finalStats.lines,
        level: s.replay.finalStats.level,
        durationMs,
        pps,
        seed: s.replay.config.seed,
        stateHash: String(s.replay.finalStats.stateHash),
        verified: true,
        replay: s.replay,
        createdAt: new Date().toISOString(),
      };
      this.memRuns.set(runId, stored);
      const zScore = mode === 'SPRINT' ? durationMs : stored.score;
      this.getMemZSet(leaderboardKey(mode)).zadd(zScore, runId);
    }
  }

  private ensureMemoryUser(username: string): StoredUser {
    const existing = this.memUsers.get(username);
    if (existing) return existing;
    const created: StoredUser = {
      id: `usr-${this.nextId++}`,
      username,
      elo: 1200,
      wins: 0,
      losses: 0,
    };
    this.memUsers.set(username, created);
    return created;
  }

  public async getOrCreateUser(username: string): Promise<StoredUser> {
    if (!this.useMemoryDb && this.prisma) {
      try {
        const user = await this.prisma.user.upsert({
          where: { username },
          create: { username },
          update: {},
        });
        return {
          id: user.id,
          username: user.username,
          elo: user.elo,
          wins: user.wins,
          losses: user.losses,
        };
      } catch {
        // Fall back cleanly if DB becomes unreachable
      }
    }
    return this.ensureMemoryUser(username);
  }

  public async upsertUserSettings(
    username: string,
    settings: UpsertUserSettingsBody,
  ): Promise<void> {
    if (!this.useMemoryDb && this.prisma) {
      try {
        const user = await this.prisma.user.upsert({
          where: { username },
          create: { username },
          update: {},
        });
        await this.prisma.userSettings.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            dasMs: settings.dasMs,
            arrMs: settings.arrMs,
            sdf: settings.sdf,
            sonicDrop: settings.sonicDrop,
            allow180: settings.allow180,
            colorblindMode: settings.colorblindMode,
            boardNudge: settings.boardNudge,
            particles: settings.particles,
            keybindsJson: settings.keybinds as Prisma.InputJsonValue,
          },
          update: {
            dasMs: settings.dasMs,
            arrMs: settings.arrMs,
            sdf: settings.sdf,
            sonicDrop: settings.sonicDrop,
            allow180: settings.allow180,
            colorblindMode: settings.colorblindMode,
            boardNudge: settings.boardNudge,
            particles: settings.particles,
            keybindsJson: settings.keybinds as Prisma.InputJsonValue,
          },
        });
        return;
      } catch {
        // Fallback below
      }
    }
    this.ensureMemoryUser(username);
    this.memSettings.set(username, settings);
  }

  public async saveVerifiedRun(
    username: string,
    replay: ReplayData,
  ): Promise<{ run: StoredRun; rank: number | null }> {
    const mode = replay.config.mode as LeaderboardMode;
    const durationMs = Math.round((replay.finalStats.ticks / TICK_RATE) * 1000);
    const pps =
      replay.finalStats.ticks > 0
        ? replay.finalStats.piecesPlaced / (replay.finalStats.ticks / TICK_RATE)
        : 0;

    let run: StoredRun;

    if (!this.useMemoryDb && this.prisma) {
      try {
        const user = await this.prisma.user.upsert({
          where: { username },
          create: { username },
          update: {},
        });
        const created = await this.prisma.run.create({
          data: {
            userId: user.id,
            mode,
            score: replay.finalStats.score,
            lines: replay.finalStats.lines,
            level: replay.finalStats.level,
            durationMs,
            pps,
            seed: replay.config.seed,
            stateHash: String(replay.finalStats.stateHash),
            verified: true,
            replayJson: replay as unknown as Prisma.InputJsonValue,
          },
        });
        run = {
          id: created.id,
          userId: user.id,
          username: user.username,
          mode,
          score: created.score,
          lines: created.lines,
          level: created.level,
          durationMs: created.durationMs,
          pps: created.pps,
          seed: created.seed,
          stateHash: created.stateHash,
          verified: true,
          replay,
          createdAt: created.createdAt.toISOString(),
        };
      } catch {
        const user = this.ensureMemoryUser(username);
        const runId = `run-${this.nextId++}`;
        run = {
          id: runId,
          userId: user.id,
          username: user.username,
          mode,
          score: replay.finalStats.score,
          lines: replay.finalStats.lines,
          level: replay.finalStats.level,
          durationMs,
          pps,
          seed: replay.config.seed,
          stateHash: String(replay.finalStats.stateHash),
          verified: true,
          replay,
          createdAt: new Date().toISOString(),
        };
        this.memRuns.set(runId, run);
      }
    } else {
      const user = this.ensureMemoryUser(username);
      const runId = `run-${this.nextId++}`;
      run = {
        id: runId,
        userId: user.id,
        username: user.username,
        mode,
        score: replay.finalStats.score,
        lines: replay.finalStats.lines,
        level: replay.finalStats.level,
        durationMs,
        pps,
        seed: replay.config.seed,
        stateHash: String(replay.finalStats.stateHash),
        verified: true,
        replay,
        createdAt: new Date().toISOString(),
      };
      this.memRuns.set(runId, run);
    }

    const zScore = mode === 'SPRINT' ? durationMs : run.score;
    const key = leaderboardKey(mode);
    let rank: number | null = null;

    if (!this.useMemoryRedis && this.redis) {
      try {
        await this.redis.zadd(key, zScore, run.id);
        const idx =
          mode === 'SPRINT'
            ? await this.redis.zrank(key, run.id)
            : await this.redis.zrevrank(key, run.id);
        rank = idx !== null ? idx + 1 : null;
        return { run, rank };
      } catch {
        // Fallback below
      }
    }

    const zset = this.getMemZSet(key);
    zset.zadd(zScore, run.id);
    const idx = mode === 'SPRINT' ? zset.zrank(run.id) : zset.zrevrank(run.id);
    rank = idx !== null ? idx + 1 : null;
    return { run, rank };
  }

  public async getLeaderboard(
    mode: LeaderboardMode,
    limit = 50,
  ): Promise<LeaderboardEntryDto[]> {
    const key = leaderboardKey(mode);
    let runIds: string[];

    if (!this.useMemoryRedis && this.redis) {
      try {
        runIds =
          mode === 'SPRINT'
            ? await this.redis.zrange(key, 0, limit - 1)
            : await this.redis.zrevrange(key, 0, limit - 1);
      } catch {
        const zset = this.getMemZSet(key);
        runIds =
          mode === 'SPRINT'
            ? zset.zrange(0, limit - 1)
            : zset.zrevrange(0, limit - 1);
      }
    } else {
      const zset = this.getMemZSet(key);
      runIds =
        mode === 'SPRINT'
          ? zset.zrange(0, limit - 1)
          : zset.zrevrange(0, limit - 1);
    }

    const entries: LeaderboardEntryDto[] = [];
    let rank = 1;
    for (const id of runIds) {
      const run = await this.getRunById(id);
      if (!run) continue;
      entries.push({
        rank: rank++,
        runId: run.id,
        username: run.username,
        mode: run.mode,
        score: run.score,
        lines: run.lines,
        durationMs: run.durationMs,
        pps: run.pps,
        createdAt: run.createdAt,
        verified: run.verified,
      });
    }

    return entries;
  }

  public async getRunById(runId: string): Promise<StoredRun | null> {
    if (!this.useMemoryDb && this.prisma) {
      try {
        const found = await this.prisma.run.findUnique({
          where: { id: runId },
          include: { user: true },
        });
        if (found) {
          return {
            id: found.id,
            userId: found.userId,
            username: found.user.username,
            mode: found.mode as LeaderboardMode,
            score: found.score,
            lines: found.lines,
            level: found.level,
            durationMs: found.durationMs,
            pps: found.pps,
            seed: found.seed,
            stateHash: found.stateHash,
            verified: found.verified,
            replay: found.replayJson as unknown as ReplayData,
            createdAt: found.createdAt.toISOString(),
          };
        }
      } catch {
        // Fallback below
      }
    }
    return this.memRuns.get(runId) ?? null;
  }

  public async recordMultiplayerMatch(input: MatchRecordInput): Promise<void> {
    const userA = await this.getOrCreateUser(input.playerAUsername);
    const userB = await this.getOrCreateUser(input.playerBUsername);

    const aWon = input.winnerUsername === userA.username;
    const bWon = input.winnerUsername === userB.username;

    if (!this.useMemoryDb && this.prisma) {
      try {
        await this.prisma.$transaction([
          this.prisma.user.update({
            where: { id: userA.id },
            data: {
              elo: input.playerAEloNew,
              wins: aWon ? { increment: 1 } : undefined,
              losses: bWon ? { increment: 1 } : undefined,
            },
          }),
          this.prisma.user.update({
            where: { id: userB.id },
            data: {
              elo: input.playerBEloNew,
              wins: bWon ? { increment: 1 } : undefined,
              losses: aWon ? { increment: 1 } : undefined,
            },
          }),
          this.prisma.multiplayerMatch.create({
            data: {
              roomCode: input.roomCode,
              seed: input.seed,
              playerAId: userA.id,
              playerBId: userB.id,
              winnerId: aWon ? userA.id : bWon ? userB.id : null,
              reason: input.reason,
              playerAEloOld: input.playerAEloOld,
              playerAEloNew: input.playerAEloNew,
              playerBEloOld: input.playerBEloOld,
              playerBEloNew: input.playerBEloNew,
            },
          }),
        ]);
        return;
      } catch {
        // Fallback below
      }
    }

    userA.elo = input.playerAEloNew;
    userB.elo = input.playerBEloNew;
    if (aWon) {
      userA.wins += 1;
      userB.losses += 1;
    } else if (bWon) {
      userB.wins += 1;
      userA.losses += 1;
    }
  }

  public async enqueueMatchmaking(socketId: string, elo: number): Promise<void> {
    const key = 'tetrax:mm:queue';
    if (!this.useMemoryRedis && this.redis) {
      try {
        await this.redis.zadd(key, elo, socketId);
        return;
      } catch {
        // Fallback below
      }
    }
    this.getMemZSet(key).zadd(elo, socketId);
  }

  public async dequeueMatchmaking(socketId: string): Promise<void> {
    const key = 'tetrax:mm:queue';
    if (!this.useMemoryRedis && this.redis) {
      try {
        await this.redis.zrem(key, socketId);
        return;
      } catch {
        // Fallback below
      }
    }
    this.getMemZSet(key).zrem(socketId);
  }

  public async getMatchmakingQueueEntries(): Promise<
    Array<{ socketId: string; elo: number }>
  > {
    const key = 'tetrax:mm:queue';
    if (!this.useMemoryRedis && this.redis) {
      try {
        const raw = await this.redis.zrange(key, 0, -1, 'WITHSCORES');
        const result: Array<{ socketId: string; elo: number }> = [];
        for (let i = 0; i < raw.length; i += 2) {
          result.push({
            socketId: raw[i]!,
            elo: Number(raw[i + 1]!),
          });
        }
        return result;
      } catch {
        // Fallback below
      }
    }
    return this.getMemZSet(key)
      .entries()
      .map((e) => ({ socketId: e.member, elo: e.score }));
  }

  public async close(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
    }
    if (this.prisma) {
      await this.prisma.$disconnect().catch(() => undefined);
    }
  }
}
