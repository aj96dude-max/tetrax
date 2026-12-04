import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/index.js';

function fillRowExcept(engine: GameEngine, y: number, openCols: readonly number[]): void {
  const open = new Set(openCols);
  for (let x = 0; x < 10; x++) {
    if (!open.has(x)) {
      engine.setCellForTest(x, y, 'G');
    }
  }
}

describe('T-Spin Detection, B2B, Combo, All Clear & Scoring', () => {
  it('detects T-Spin Double via rotation + 0-distance Hard Drop and awards 1200 * level', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 1, startLevel: 1 });
    // Build TSD slot at x=3..5, y=0..1 with overhang at (3,2)
    fillRowExcept(engine, 0, [4]);
    fillRowExcept(engine, 1, [3, 4, 5]);
    engine.setCellForTest(3, 2, 'G'); // front-left overhang when facing '2'

    // T starts in state 'R' at (3, 0) -> cells (4,2), (4,1), (5,1), (4,0)
    // Wait: (3,2) is blocked, (4,2) is open, (5,2) is open.
    // Rotating CW R -> 2 at (3,0) puts cells at (3,1), (4,1), (5,1), (4,0) -> clears rows 0 and 1!
    // Center is (4,1). Corners: (3,2)=blocked, (5,2)=open, (5,0)=blocked, (3,0)=blocked -> 3 corners!
    // Front corners for '2' are bottom-left (3,0) and bottom-right (5,0) -> BOTH blocked -> full TSPIN!
    engine.setActivePieceForTest({
      type: 'T',
      x: 3,
      y: 0,
      rotation: 'R',
      lowestY: 0,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    engine.stepTick(['ROTATE_CW', 'HARD_DROP']);
    const telemetry = engine.getTelemetry();
    const events = engine.drainEvents();
    const clearEv = events.find((e) => e.type === 'LINES_CLEARED');

    expect(telemetry.lines).toBe(2);
    expect(telemetry.score).toBe(1200);
    expect(telemetry.lastTSpin).toBe('TSPIN');
    expect(telemetry.b2bStreak).toBe(0);
    expect(clearEv && clearEv.type === 'LINES_CLEARED' ? clearEv.tSpin : null).toBe('TSPIN');
  });

  it('detects T-Spin Mini Single when only 1 front corner is occupied and kickIndex < 4', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 2, startLevel: 1 });
    // Setup T-Spin Mini Single on row 0:
    // Put T in state '0' at (3, 0): cells (4,2),(3,1),(4,1),(5,1). Rotate CW to 'R' at (3,0): (4,2),(4,1),(5,1),(4,0).
    // Fill row 0 except col 4 so row 0 clears!
    // Note: row 0 cols 3 and 5 are filled -> bottom-left (3,0) & bottom-right (5,0) are blocked.
    // For state 'R', front corners are top-right (5,2) and bottom-right (5,0).
    // Leave (5,2) empty, block (3,2) -> corners blocked: (3,2), (5,0), (3,0) = 3 corners, only 1 front corner (5,0)!
    fillRowExcept(engine, 0, [4]);
    engine.setCellForTest(3, 2, 'G');

    engine.setActivePieceForTest({
      type: 'T',
      x: 3,
      y: 0,
      rotation: '0',
      lowestY: 0,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    engine.stepTick(['ROTATE_CW', 'HARD_DROP']);
    const telemetry = engine.getTelemetry();
    expect(telemetry.lines).toBe(1);
    expect(telemetry.lastTSpin).toBe('TSPIN_MINI');
    expect(telemetry.score).toBe(200);
  });

  it('does NOT award T-Spin if piece drops > 0 rows after rotating in mid-air', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 3, startLevel: 1 });
    // Even with 3 corners occupied at the landing site ((3,0), (5,0), (3,2)),
    // rotating in mid-air and dropping 5 rows must NOT award a T-Spin.
    fillRowExcept(engine, 0, [4]);
    fillRowExcept(engine, 1, [4, 5]);
    engine.setCellForTest(3, 2, 'G');

    engine.setActivePieceForTest({
      type: 'T',
      x: 3,
      y: 5, // mid-air above the slot
      rotation: '0',
      lowestY: 5,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    engine.stepTick(['ROTATE_CW', 'HARD_DROP']);
    const telemetry = engine.getTelemetry();
    expect(telemetry.lines).toBe(2);
    expect(telemetry.lastTSpin).toBe('NONE');
    // Double (300) + Hard Drop 5 cells * 2 (10) = 310
    expect(telemetry.score).toBe(310);
  });

  it('tracks B2B 1.5x multiplier, preserves B2B on 0-line lock, breaks B2B on normal clear, and awards Combo + All Clear', () => {
    const engine = new GameEngine({ mode: 'MARATHON', seed: 4, startLevel: 1 });

    // 1) Tetris + All Clear (800 + 2000 = 2800 pts, b2bStreak -> 0, combo -> 0)
    for (let y = 0; y < 4; y++) {
      fillRowExcept(engine, y, [0]);
    }
    engine.setActivePieceForTest({
      type: 'I',
      x: -2, // I in state 'R' has cells at dx=2 -> col 0, dy=0..3 -> y=0..3
      y: 0,
      rotation: 'R',
      lowestY: 0,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });
    engine.stepTick(['HARD_DROP']);
    expect(engine.getTelemetry().b2bStreak).toBe(0);
    expect(engine.getTelemetry().combo).toBe(0);
    expect(engine.getTelemetry().score).toBe(2800);

    // 2) 0-line lock should preserve b2bStreak=0 and reset combo to -1
    engine.setActivePieceForTest({
      type: 'O',
      x: 7,
      y: -1, // lands at cols 8,9 rows 0,1
      rotation: '0',
      lowestY: -1,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });
    engine.stepTick(['HARD_DROP']);
    expect(engine.getTelemetry().b2bStreak).toBe(0);
    expect(engine.getTelemetry().combo).toBe(-1);

    // 3) Second Tetris on rows 2..5 (resting on (0,1) so dropDistance = 0)
    engine.setCellForTest(0, 1, 'G');
    for (let y = 2; y < 6; y++) {
      fillRowExcept(engine, y, [0]);
    }
    engine.setActivePieceForTest({
      type: 'I',
      x: -2,
      y: 2,
      rotation: 'R',
      lowestY: 2,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });
    engine.stepTick(['HARD_DROP']);
    // B2B Tetris = 800 * 1.5 = 1200; total = 2800 + 1200 = 4000
    expect(engine.getTelemetry().score).toBe(4000);
    expect(engine.getTelemetry().b2bStreak).toBe(1);
    expect(engine.getTelemetry().combo).toBe(0);

    // 4) Consecutive Single on row 0 breaks B2B, increments combo to 1 (+50 * 1)
    for (let x = 4; x < 8; x++) {
      engine.setCellForTest(x, 0, 'G');
    }
    engine.setActivePieceForTest({
      type: 'I',
      x: 0,
      y: -2, // state '0' dy=2 -> y=0, cols 0..3
      rotation: '0',
      lowestY: -2,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });
    engine.stepTick(['HARD_DROP']);
    // Single (100) + Combo 1 (50) = 150 -> total 4150, b2bStreak = -1
    expect(engine.getTelemetry().score).toBe(4150);
    expect(engine.getTelemetry().b2bStreak).toBe(-1);
    expect(engine.getTelemetry().combo).toBe(1);
  });
});
