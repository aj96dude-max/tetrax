import { describe, expect, it } from 'vitest';
import {
  attemptRotation,
  createEmptyBoard,
  getPieceCells,
  type ActivePiece,
} from '../src/index.js';

function makePiece(
  type: ActivePiece['type'],
  x: number,
  y: number,
  rotation: ActivePiece['rotation'] = '0',
): ActivePiece {
  return {
    type,
    x,
    y,
    rotation,
    lowestY: y,
    lockTimerTicks: 0,
    lockResets: 0,
    wasLastMoveRotation: false,
    lastKickIndex: -1,
  };
}

describe('SRS Wall Kicks', () => {
  it('performs basic CW and CCW rotation in open space with kickIndex 0', () => {
    const board = createEmptyBoard();
    const piece = makePiece('T', 4, 10, '0');

    const cw = attemptRotation(board, piece, 'CW', true);
    expect(cw.rotated).toBe(true);
    expect(cw.piece.rotation).toBe('R');
    expect(cw.kickIndex).toBe(0);
    expect(cw.kickOffset).toEqual([0, 0]);

    const ccw = attemptRotation(board, cw.piece, 'CCW', true);
    expect(ccw.rotated).toBe(true);
    expect(ccw.piece.rotation).toBe('0');
    expect(ccw.kickIndex).toBe(0);
  });

  it('kicks T piece off left wall from L -> 0 using offset (-1 or +1) and R -> 0', () => {
    const board = createEmptyBoard();
    // T in state L at x = -1 occupies column x=0 (left wall), missing x=-1.
    // Rotating L -> 0 requires shifting right (+1, 0)? Wait: L->0 table is [0,0], [-1,0], ...
    // Let's test R -> 0 flush against the left wall at x = -1? No, R occupies x+1 and x+2, so at x=-1 it occupies cols 0 & 1.
    // Rotating R -> 0 needs col -1, so test 0 fails and Test 2 (+1, 0) kicks it to x = 0!
    const tAgainstLeftWall = makePiece('T', -1, 10, 'R');
    const result = attemptRotation(board, tAgainstLeftWall, 'CCW', true);
    expect(result.rotated).toBe(true);
    expect(result.piece.rotation).toBe('0');
    expect(result.kickIndex).toBe(1);
    expect(result.kickOffset).toEqual([1, 0]);
    expect(result.piece.x).toBe(0);
  });

  it('executes T-Spin Triple Test-5 SRS kick (-1, -2) for 0 -> L / R -> 2 overhang', () => {
    const board = createEmptyBoard();
    // Classic TST setup on left wall:
    // T starts in state '0' at x = 1, y = 4 -> cells at (2,6), (1,5), (2,5), (3,5).
    // Rotating 0 -> L tests: [0,0], [1,0], [1,1], [0,-2], [1,-2].
    // Fill board so tests 0..3 are blocked and test 4 ([1, -2] -> x=2, y=2) succeeds!
    // Block column 0 & 1 below y=5 except TST pocket:
    for (let y = 0; y <= 5; y++) {
      board[y]![0] = 'G';
      board[y]![1] = 'G';
    }
    // Carve TST pocket for T in state L at (x=2, y=2) -> cells: (3,4), (2,3), (3,3), (3,2)
    // And overhang blocks to force test 0..3 to fail:
    // State L at (1,4) [0,0] needs (2,6),(1,5),(2,5),(1,4) -> (1,5) is blocked!
    // State L at (2,4) [1,0] needs (3,6),(2,5),(3,5),(2,4) -> block (3,6)
    // State L at (2,5) [1,1] needs (3,7),(2,6),(3,6),(2,5) -> (3,6) blocked!
    // State L at (1,2) [0,-2] needs (2,4),(1,3),(2,3),(1,2) -> (1,3) & (1,2) blocked!
    board[6]![3] = 'G'; // blocks test 1 and test 2
    board[6]![4] = 'G'; // overhang

    const tPiece = makePiece('T', 1, 4, '0');
    const result = attemptRotation(board, tPiece, 'CCW', true);
    expect(result.rotated).toBe(true);
    expect(result.piece.rotation).toBe('L');
    expect(result.kickIndex).toBe(4);
    expect(result.kickOffset).toEqual([1, -2]);
    expect(result.piece.x).toBe(2);
    expect(result.piece.y).toBe(2);
  });

  it('executes official I-piece wall and floor kicks', () => {
    const board = createEmptyBoard();
    // I piece in state 'R' against right wall at x = 7 (occupies col 9, rows 8..11)
    // Rotating R -> 0 tries [0,0], [2,0], [-1,0], [2,1], [-1,-2] -> [0,0] fails, [2,0] fails, [-1,0] fails?
    // Wait: state '0' at x=7 occupies cols 7,8,9,10 (out of bounds), at x=6 occupies 6,7,8,9 (valid!).
    // So [-1, 0] is kickIndex 2!
    const iRightWall = makePiece('I', 7, 8, 'R');
    const rTo0 = attemptRotation(board, iRightWall, 'CCW', true);
    expect(rTo0.rotated).toBe(true);
    expect(rTo0.piece.rotation).toBe('0');
    expect(rTo0.kickIndex).toBe(2);
    expect(rTo0.kickOffset).toEqual([-1, 0]);

    // Floor kick for I piece: state '0' lying on floor (y = -2 -> cells at y = 0).
    // Rotating 0 -> R tries [0,0] (needs y=-2..-1, blocked), [-2,0] (blocked), [1,0] (blocked),
    // [-2,-1] (blocked), [1,2] -> y = 0, cells at y = 0..3 -> succeeds!
    const iFloor = makePiece('I', 3, -2, '0');
    const floorKick = attemptRotation(board, iFloor, 'CW', true);
    expect(floorKick.rotated).toBe(true);
    expect(floorKick.piece.rotation).toBe('R');
    expect(floorKick.kickIndex).toBe(4);
    expect(floorKick.kickOffset).toEqual([1, 2]);
    const cells = getPieceCells(
      floorKick.piece.type,
      floorKick.piece.x,
      floorKick.piece.y,
      floorKick.piece.rotation,
    );
    expect(cells.every((c) => c.y >= 0)).toBe(true);
  });

  it('respects allow180 toggle for 180-degree rotation', () => {
    const board = createEmptyBoard();
    const piece = makePiece('T', 4, 10, '0');

    const disabled = attemptRotation(board, piece, '180', false);
    expect(disabled.rotated).toBe(false);
    expect(disabled.piece.rotation).toBe('0');

    const enabled = attemptRotation(board, piece, '180', true);
    expect(enabled.rotated).toBe(true);
    expect(enabled.piece.rotation).toBe('2');
  });
});
