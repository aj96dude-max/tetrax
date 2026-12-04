import {
  BotController,
  GameEngine,
  ReplayRecorder,
  type ReplayData,
} from '@tetrax/engine';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

function simulateReplay(
  mode: 'SPRINT' | 'BLITZ' | 'MARATHON',
  seed: number,
  maxTicks: number,
): ReplayData {
  const config = { mode, seed, startLevel: 1, allow180: true } as const;
  const engine = new GameEngine(config);
  const recorder = new ReplayRecorder(config);
  const bot = new BotController('GRANDMASTER');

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

describe('Server Anti-Cheat Replay Verification & ZSET Leaderboards', () => {
  it('accepts valid 40L Sprint & 2-Minute Blitz replays, ranks them, and serves replay JSON', async () => {
    const { app } = await buildApp({ forceMemoryStore: true });

    const sprintReplay = simulateReplay('SPRINT', 12345, 5000);
    expect(sprintReplay.finalStats.status).toBe('COMPLETED');
    expect(sprintReplay.finalStats.lines).toBeGreaterThanOrEqual(40);

    const submitSprint = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { username: 'SpeedRunner', replay: sprintReplay },
    });
    expect(submitSprint.statusCode).toBe(200);
    const sprintBody = submitSprint.json() as {
      verified: boolean;
      runId: string;
      rank: number;
    };
    expect(sprintBody.verified).toBe(true);
    expect(sprintBody.rank).toBeGreaterThanOrEqual(1);

    const lbRes = await app.inject({
      method: 'GET',
      url: '/api/leaderboards/SPRINT',
    });
    expect(lbRes.statusCode).toBe(200);
    const lbBody = lbRes.json() as {
      entries: Array<{ runId: string; username: string; durationMs: number }>;
    };
    expect(lbBody.entries.some((e) => e.runId === sprintBody.runId)).toBe(true);

    const replayRes = await app.inject({
      method: 'GET',
      url: `/api/runs/${sprintBody.runId}/replay`,
    });
    expect(replayRes.statusCode).toBe(200);
    const replayPayload = replayRes.json() as { replay: ReplayData };
    expect(replayPayload.replay.finalStats.stateHash).toBe(
      sprintReplay.finalStats.stateHash,
    );

    await app.close();
  });

  it('rejects tampered scores, forged stateHashes, and incomplete Sprint submissions', async () => {
    const { app } = await buildApp({ forceMemoryStore: true });

    const blitzReplay = simulateReplay('BLITZ', 8888, 7200);
    const tamperedScore: ReplayData = {
      ...blitzReplay,
      finalStats: {
        ...blitzReplay.finalStats,
        score: blitzReplay.finalStats.score + 99999,
      },
    };

    const resScore = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { username: 'Cheater01', replay: tamperedScore },
    });
    expect(resScore.statusCode).toBe(400);
    expect((resScore.json() as { verified: boolean }).verified).toBe(false);

    const tamperedHash: ReplayData = {
      ...blitzReplay,
      finalStats: {
        ...blitzReplay.finalStats,
        stateHash: (blitzReplay.finalStats.stateHash ^ 0xff) >>> 0,
      },
    };
    const resHash = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { username: 'Cheater02', replay: tamperedHash },
    });
    expect(resHash.statusCode).toBe(400);

    // Incomplete sprint (<40 lines)
    const shortSprint = simulateReplay('SPRINT', 999, 120);
    expect(shortSprint.finalStats.status).toBe('PLAYING');
    const resShort = await app.inject({
      method: 'POST',
      url: '/api/runs',
      payload: { username: 'EarlyQuit', replay: shortSprint },
    });
    expect(resShort.statusCode).toBe(400);

    await app.close();
  });
});
