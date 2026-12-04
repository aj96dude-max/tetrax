import cors from '@fastify/cors';
import {
  SPRINT_TARGET_LINES,
  verifyReplay,
  type ReplayData,
} from '@tetrax/engine';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  LeaderboardModeSchema,
  SubmitRunBodySchema,
  SyncUserBodySchema,
  UpsertUserSettingsBodySchema,
} from './schemas.js';
import { TetraxStore } from './storage/store.js';

export interface BuildAppResult {
  readonly app: FastifyInstance;
  readonly store: TetraxStore;
}

export async function buildApp(options?: {
  readonly forceMemoryStore?: boolean;
  readonly corsOrigin?: string;
}): Promise<BuildAppResult> {
  const app = Fastify({ logger: false });
  const store = new TetraxStore({ forceMemory: options?.forceMemoryStore });

  await app.register(cors, {
    origin: options?.corsOrigin ?? process.env.CORS_ORIGIN ?? true,
  });

  app.get('/health', async () => {
    return { status: 'ok', service: 'tetrax-server' };
  });

  app.post('/api/users/sync', async (request, reply) => {
    const parsed = SyncUserBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid username payload' });
    }
    const user = await store.getOrCreateUser(parsed.data.username);
    return { user };
  });

  app.put('/api/users/:username/settings', async (request, reply) => {
    const params = request.params as { readonly username?: string };
    const usernameCheck = SyncUserBodySchema.safeParse({
      username: params.username ?? '',
    });
    const bodyCheck = UpsertUserSettingsBodySchema.safeParse(request.body);

    if (!usernameCheck.success || !bodyCheck.success) {
      return reply.code(400).send({ error: 'Invalid settings payload' });
    }

    await store.upsertUserSettings(usernameCheck.data.username, bodyCheck.data);
    return { saved: true };
  });

  app.post('/api/runs', async (request, reply) => {
    const parsed = SubmitRunBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        verified: false,
        error: 'Malformed run payload',
      });
    }

    const { username, replay } = parsed.data;
    const modeCheck = LeaderboardModeSchema.safeParse(replay.config.mode);
    if (!modeCheck.success) {
      return reply.code(400).send({
        verified: false,
        error: `Mode ${replay.config.mode} is not ranked on leaderboards`,
      });
    }

    if (replay.finalStats.status === 'PLAYING') {
      return reply.code(400).send({
        verified: false,
        error: 'Run is still in progress and cannot be ranked',
      });
    }

    if (
      modeCheck.data === 'SPRINT' &&
      (replay.finalStats.status !== 'COMPLETED' ||
        replay.finalStats.lines < SPRINT_TARGET_LINES)
    ) {
      return reply.code(400).send({
        verified: false,
        error: '40L Sprint runs must complete all 40 lines',
      });
    }

    const verification = verifyReplay(replay as ReplayData);
    if (!verification.valid) {
      return reply.code(400).send({
        verified: false,
        error: verification.reason ?? 'Server replay verification failed',
      });
    }

    const { run, rank } = await store.saveVerifiedRun(
      username,
      replay as ReplayData,
    );
    return {
      verified: true,
      runId: run.id,
      rank,
      run: {
        id: run.id,
        username: run.username,
        mode: run.mode,
        score: run.score,
        lines: run.lines,
        durationMs: run.durationMs,
        pps: run.pps,
        createdAt: run.createdAt,
      },
    };
  });

  app.get('/api/leaderboards/:mode', async (request, reply) => {
    const params = request.params as { readonly mode?: string };
    const parsedMode = LeaderboardModeSchema.safeParse(
      (params.mode ?? '').toUpperCase(),
    );
    if (!parsedMode.success) {
      return reply.code(400).send({ error: 'Invalid leaderboard mode' });
    }
    const entries = await store.getLeaderboard(parsedMode.data);
    return {
      mode: parsedMode.data,
      entries,
    };
  });

  app.get('/api/runs/:id/replay', async (request, reply) => {
    const params = request.params as { readonly id?: string };
    const id = params.id ?? '';
    const run = await store.getRunById(id);
    if (!run) {
      return reply.code(404).send({ error: 'Replay not found' });
    }
    return {
      runId: run.id,
      username: run.username,
      replay: run.replay,
    };
  });

  app.addHook('onClose', async () => {
    await store.close();
  });

  return { app, store };
}
