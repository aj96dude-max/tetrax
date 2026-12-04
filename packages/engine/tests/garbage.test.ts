import { describe, expect, it } from 'vitest';
import {
  GARBAGE_GRACE_TICKS,
  GameEngine,
  GarbageManager,
} from '../src/index.js';

describe('Garbage Queue, Grace Window, and Cancellation', () => {
  it('enforces the 36-tick (600ms) grace buffer before garbage can enter the board', () => {
    const manager = new GarbageManager(42);
    manager.enqueue(4);

    // For 35 ticks, grace has not expired yet
    for (let t = 0; t < GARBAGE_GRACE_TICKS - 1; t++) {
      manager.tick();
      expect(manager.popReadyBatches()).toEqual([]);
      expect(manager.getTotalPendingLines()).toBe(4);
    }

    // On the 36th tick, grace reaches 0 and garbage is ready
    manager.tick();
    const batches = manager.popReadyBatches();
    expect(batches).toHaveLength(1);
    expect(batches[0]!.lines).toBe(4);
    expect(batches[0]!.holeColumn).toBeGreaterThanOrEqual(0);
    expect(batches[0]!.holeColumn).toBeLessThan(10);
    expect(manager.getTotalPendingLines()).toBe(0);
  });

  it('cancels queued garbage FIFO (even during grace window) and forwards overflow attack', () => {
    const engine = new GameEngine({ mode: 'VS', seed: 777, startLevel: 1 });
    engine.enqueueGarbage(2);
    engine.enqueueGarbage(1);

    // Fill rows 0..3 except col 0 so an I-piece Tetris emits 4 attack lines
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

    // Clear garbage with Tetris before grace expires
    engine.stepTick(['HARD_DROP']);
    const events = engine.drainEvents();
    const cancelledEv = events.find((e) => e.type === 'GARBAGE_CANCELLED');
    const attackEv = events.find((e) => e.type === 'ATTACK_SENT');

    expect(engine.getTelemetry().pendingGarbageTotal).toBe(0);
    expect(cancelledEv && cancelledEv.type === 'GARBAGE_CANCELLED' ? cancelledEv.cancelled : 0).toBe(3);
    // Tetris (4) + All Clear (10) = 14 attack -> 3 cancelled, 11 overflow!
    expect(attackEv && attackEv.type === 'ATTACK_SENT' ? attackEv.lines : 0).toBe(11);
  });

  it('inserts garbage rows after grace expires without perturbing the 7-bag piece sequence', () => {
    const clean = new GameEngine({ mode: 'VS', seed: 555, startLevel: 1 });
    const withGarbage = new GameEngine({ mode: 'VS', seed: 555, startLevel: 1 });

    withGarbage.enqueueGarbage(3);

    // Wait 36 ticks for grace to expire, then hard-drop a piece with 0 line clears
    for (let t = 0; t < GARBAGE_GRACE_TICKS; t++) {
      clean.stepTick();
      withGarbage.stepTick();
    }

    clean.stepTick(['HARD_DROP']);
    withGarbage.stepTick(['HARD_DROP']);

    const events = withGarbage.drainEvents();
    const received = events.find((e) => e.type === 'GARBAGE_RECEIVED');
    expect(received).toBeDefined();

    // Check bottom 3 rows of withGarbage have 'G' and 1 empty hole
    const board = withGarbage.getBoard();
    for (let y = 0; y < 3; y++) {
      const garbageCells = board[y]!.filter((c) => c === 'G').length;
      expect(garbageCells).toBe(9);
    }

    // Verify 7-bag sequence parity: active piece and nextQueue match cleanly
    expect(withGarbage.getActivePiece()!.type).toBe(clean.getActivePiece()!.type);
    expect(withGarbage.getTelemetry().nextQueue).toEqual(clean.getTelemetry().nextQueue);
  });
});
