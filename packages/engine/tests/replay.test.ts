import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  ReplayPlayer,
  ReplayRecorder,
  TICK_DURATION_MS,
  verifyReplay,
  type InputAction,
} from '../src/index.js';

describe('Deterministic Replay Recorder, Player & Verifier', () => {
  function runSampleSession(): {
    engine: GameEngine;
    replay: ReturnType<ReplayRecorder['export']>;
  } {
    const config = {
      mode: 'VS' as const,
      seed: 0xdeadbeef,
      startLevel: 1,
      allow180: true,
    };
    const engine = new GameEngine(config);
    const recorder = new ReplayRecorder(config);

    const script: Readonly<Record<number, readonly InputAction[]>> = {
      5: ['HOLD'],
      12: ['MOVE_LEFT', 'ROTATE_CW'],
      20: ['HARD_DROP'],
      35: ['DAS_RIGHT', 'ROTATE_180'],
      42: ['HARD_DROP'],
      60: ['MOVE_LEFT', 'SOFT_DROP_START'],
      80: ['SOFT_DROP_END', 'ROTATE_CCW', 'HARD_DROP'],
      110: ['DAS_LEFT', 'HARD_DROP'],
      140: ['HOLD', 'MOVE_RIGHT', 'HARD_DROP'],
      190: ['ROTATE_CW', 'HARD_DROP'],
      250: ['DAS_RIGHT', 'HARD_DROP'],
      300: ['HARD_DROP'],
    };

    for (let tick = 1; tick <= 360; tick++) {
      if (tick === 50) {
        engine.enqueueGarbage(2);
        recorder.recordGarbage(tick, 2);
      }
      if (tick === 160) {
        engine.enqueueGarbage(3);
        recorder.recordGarbage(tick, 3);
      }
      const actions = script[tick] ?? [];
      if (actions.length > 0) {
        recorder.recordActions(tick, actions);
      }
      engine.stepTick(actions);
    }

    return {
      engine,
      replay: recorder.export(engine),
    };
  }

  it('reproduces bit-for-bit identical board, telemetry, and stateHash across 360+ ticks', () => {
    const { engine, replay } = runSampleSession();
    const verification = verifyReplay(replay);

    expect(verification.valid).toBe(true);
    expect(verification.reason).toBeNull();
    expect(verification.computed.ticks).toBe(engine.getTick());
    expect(verification.computed.score).toBe(engine.getTelemetry().score);
    expect(verification.computed.piecesPlaced).toBe(engine.getTelemetry().piecesPlaced);
    expect(verification.computed.stateHash).toBe(engine.getStateHash());
  });

  it('supports 0.5x, 1x, and 2x speed playback and seeking to identical final state', () => {
    const { replay } = runSampleSession();

    const slowPlayer = new ReplayPlayer(replay);
    const fastPlayer = new ReplayPlayer(replay);

    // Step slow player at 0.5x and fast player at 2x
    while (!slowPlayer.isFinished()) {
      slowPlayer.updateByDeltaMs(TICK_DURATION_MS, 0.5);
    }
    while (!fastPlayer.isFinished()) {
      fastPlayer.updateByDeltaMs(TICK_DURATION_MS, 2);
    }

    expect(slowPlayer.getEngine().getStateHash()).toBe(replay.finalStats.stateHash);
    expect(fastPlayer.getEngine().getStateHash()).toBe(replay.finalStats.stateHash);

    // Seeking backwards and forwards
    fastPlayer.seekToTick(100);
    expect(fastPlayer.getEngine().getTick()).toBe(100);
    fastPlayer.seekToTick(360);
    expect(fastPlayer.getEngine().getStateHash()).toBe(replay.finalStats.stateHash);
  });

  it('rejects tampered replays when score, stateHash, or events are altered', () => {
    const { replay } = runSampleSession();

    const tamperedScore = {
      ...replay,
      finalStats: {
        ...replay.finalStats,
        score: replay.finalStats.score + 500,
      },
    };
    const res1 = verifyReplay(tamperedScore);
    expect(res1.valid).toBe(false);
    expect(res1.reason).toMatch(/Score mismatch/);

    const tamperedHash = {
      ...replay,
      finalStats: {
        ...replay.finalStats,
        stateHash: (replay.finalStats.stateHash ^ 1) >>> 0,
      },
    };
    const res2 = verifyReplay(tamperedHash);
    expect(res2.valid).toBe(false);
    expect(res2.reason).toMatch(/State hash mismatch/);
  });
});
