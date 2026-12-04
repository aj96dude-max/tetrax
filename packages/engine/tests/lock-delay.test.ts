import { describe, expect, it } from 'vitest';
import {
  GameEngine,
  LOCK_DELAY_TICKS,
  MAX_LOCK_RESETS,
} from '../src/index.js';

describe('Extended Placement Lock Delay', () => {
  it('locks a grounded piece after exactly 30 ticks (500ms at 60Hz)', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 101, startLevel: 1 });
    engine.setActivePieceForTest({
      type: 'T',
      x: 3,
      y: -1, // bottom row of T state '0' is at dy=1 -> y=0 (resting on floor)
      rotation: '0',
      lowestY: -1,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    for (let t = 0; t < LOCK_DELAY_TICKS - 1; t++) {
      engine.stepTick();
      expect(engine.getTelemetry().piecesPlaced).toBe(0);
    }

    // 30th tick on the surface locks the piece
    engine.stepTick();
    expect(engine.getTelemetry().piecesPlaced).toBe(1);
  });

  it('caps move/rotate lock resets at 15 and refuses a 16th reset', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 102, startLevel: 1 });
    engine.setActivePieceForTest({
      type: 'T',
      x: 3,
      y: -1,
      rotation: '0',
      lowestY: -1,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    // Perform 15 grounded moves alternating left/right after letting timer reach 10 each time
    for (let i = 0; i < MAX_LOCK_RESETS; i++) {
      for (let t = 0; t < 10; t++) {
        engine.stepTick();
      }
      engine.stepTick([i % 2 === 0 ? 'MOVE_LEFT' : 'MOVE_RIGHT']);
      const piece = engine.getActivePiece();
      expect(piece).not.toBeNull();
      expect(piece!.lockResets).toBe(i + 1);
      // Reset happens during action phase, then gravity/lock phase increments by 1 on the same tick
      expect(piece!.lockTimerTicks).toBe(1);
    }

    // Wait 10 ticks, then attempt a 16th move: lockResets is maxed out, so timer must NOT reset
    for (let t = 0; t < 10; t++) {
      engine.stepTick();
    }
    engine.stepTick(['MOVE_LEFT']);
    const after16th = engine.getActivePiece();
    expect(after16th).not.toBeNull();
    expect(after16th!.lockResets).toBe(MAX_LOCK_RESETS);
    expect(after16th!.lockTimerTicks).toBe(12);

    // Remaining 18 ticks lock the piece without allowing further reset
    for (let t = 0; t < LOCK_DELAY_TICKS - 12; t++) {
      engine.stepTick();
    }
    expect(engine.getTelemetry().piecesPlaced).toBe(1);
  });

  it('resets lockResets counter when descending to a new lowestY', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 103, startLevel: 1 });
    // Build a step at y = 0..1 on cols 0..9 except col 4..6 is empty at y=0..1?
    // Put a ledge at x=4, y=0 so T at (3, 0) is grounded on row 0, and moving left to (2, 0) drops to y=-1.
    engine.setCellForTest(4, 0, 'G');
    engine.setActivePieceForTest({
      type: 'T',
      x: 3,
      y: 0, // cells at (4,2), (3,1), (4,1), (5,1) -> grounded on (4,0)
      rotation: '0',
      lowestY: 0,
      lockTimerTicks: 15,
      lockResets: 10,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    // Move right to x=4 -> grounded? No, (5,1) is over empty? Wait: (4,1) is over (4,0)! Moving right to x=4 puts (4,1) at (5,1), no longer over (4,0)!
    // Let's keep (4,0) and (5,0) filled so moving right stays grounded, then soft drop off the edge at x=5.
    engine.setCellForTest(5, 0, 'G');
    engine.stepTick(['MOVE_RIGHT']); // x=4, y=0 -> still grounded over (5,0), lockResets=11, lockTimerTicks=0
    expect(engine.getActivePiece()!.lockResets).toBe(11);

    engine.stepTick(['MOVE_RIGHT']); // x=5, y=0 -> (5,1) is still over (5,0), lockResets=12
    engine.stepTick(['MOVE_RIGHT']); // x=6, y=0 -> cells at (7,2),(6,1),(7,1),(8,1), ungrounded!
    engine.stepTick(['SOFT_DROP_STEP']); // drops to y=-1 < lowestY(0) -> resets lockResets to 0!
    const dropped = engine.getActivePiece()!;
    expect(dropped.y).toBe(-1);
    expect(dropped.lowestY).toBe(-1);
    expect(dropped.lockResets).toBe(0);
    // Piece lands on floor during action phase, then gravity/lock phase ticks lockTimerTicks to 1
    expect(dropped.lockTimerTicks).toBe(1);
  });
});
