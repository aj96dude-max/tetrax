import { describe, expect, it } from 'vitest';
import {
  BLITZ_DURATION_TICKS,
  GameEngine,
  InputController,
  SPRINT_TARGET_LINES,
} from '../src/index.js';

describe('InputController DAS / ARR / SDF / SOCD', () => {
  it('supports sub-frame DAS (133ms) and ARR (10ms) timing', () => {
    const input = new InputController({ dasMs: 133, arrMs: 10, sdf: 20 });
    input.pressLeft();

    // Initial tap at t = 0..10ms
    expect(input.update(10)).toEqual(['MOVE_LEFT']);
    // Still charging DAS at 130ms total
    expect(input.update(120)).toEqual([]);
    // At 140ms total (10ms + 120ms + 10ms): 133ms DAS triggers + 7ms overflow (< 10ms ARR)
    expect(input.update(10)).toEqual(['MOVE_LEFT']);
    // Next 20ms triggers 2 ARR steps (7 + 20 = 27ms -> 2 steps of 10ms, 7ms remainder)
    expect(input.update(20)).toEqual(['MOVE_LEFT', 'MOVE_LEFT']);
  });

  it('emits instant DAS_RIGHT wall-snap when ARR is 0ms and resolves SOCD last-pressed priority', () => {
    const input = new InputController({ dasMs: 100, arrMs: 0, sdf: Infinity });
    input.pressLeft();
    expect(input.update(16)).toEqual(['MOVE_LEFT']);

    // Press right while left is still held -> switches immediately to right
    input.pressRight();
    expect(input.update(50)).toEqual(['MOVE_RIGHT']);
    // Another 55ms charges 100ms DAS and snaps to right wall with DAS_RIGHT
    expect(input.update(55)).toEqual(['DAS_RIGHT']);

    // Releasing right while left is still held resumes left
    input.releaseRight();
    expect(input.update(16)).toEqual(['MOVE_LEFT']);
  });
});

describe('Game Modes (Sprint, Blitz, Zen)', () => {
  it('completes 40-Line Sprint immediately upon reaching 40 lines', () => {
    const engine = new GameEngine({ mode: 'SPRINT', seed: 10, startLevel: 1 });
    // Clear 10 Tetrises (40 lines)
    for (let batch = 0; batch < 10; batch++) {
      for (let y = 0; y < 4; y++) {
        for (let x = 1; x < 10; x++) {
          engine.setCellForTest(x, y, 'G');
        }
      }
      engine.setActivePieceForTest({
        type: 'I',
        x: -2,
        y: 0,
        rotation: 'R',
        lowestY: 0,
        lockTimerTicks: 0,
        lockResets: 0,
        wasLastMoveRotation: false,
        lastKickIndex: -1,
      });
      engine.stepTick(['HARD_DROP']);
    }

    expect(engine.getTelemetry().lines).toBe(SPRINT_TARGET_LINES);
    expect(engine.getStatus()).toBe('COMPLETED');
    expect(engine.getActivePiece()).toBeNull();
  });

  it('completes 2-Minute Blitz at exactly 7200 ticks', () => {
    const engine = new GameEngine({ mode: 'BLITZ', seed: 20, startLevel: 1 });
    for (let t = 0; t < BLITZ_DURATION_TICKS - 1; t++) {
      engine.stepTick();
    }
    expect(engine.getStatus()).toBe('PLAYING');

    engine.stepTick();
    expect(engine.getTick()).toBe(BLITZ_DURATION_TICKS);
    expect(engine.getStatus()).toBe('COMPLETED');
  });

  it('prevents top-out in Zen mode and supports undo()', () => {
    const engine = new GameEngine({
      mode: 'ZEN',
      seed: 30,
      startLevel: 1,
      zenGravityLevel: 1,
    });

    // Stack blocks into the spawn zone to force a would-be top-out
    for (let y = 0; y <= 21; y++) {
      for (let x = 3; x <= 6; x++) {
        engine.setCellForTest(x, y, 'G');
      }
    }

    const beforePieces = engine.getTelemetry().piecesPlaced;
    engine.stepTick(['HARD_DROP']);
    expect(engine.getStatus()).toBe('PLAYING');
    expect(engine.getTelemetry().piecesPlaced).toBe(beforePieces + 1);
    expect(engine.canUndo()).toBe(true);

    const undone = engine.undo();
    expect(undone).toBe(true);
    expect(engine.getTelemetry().piecesPlaced).toBe(beforePieces);
  });
});
