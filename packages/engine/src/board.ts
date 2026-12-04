import {
  BOARD_WIDTH,
  PIECE_SHAPES,
  TOTAL_HEIGHT,
} from './constants.js';
import type {
  ActivePiece,
  BoardGrid,
  CellValue,
  PieceType,
  Point,
  RotationState,
} from './types.js';

export function createEmptyBoard(): BoardGrid {
  const board: BoardGrid = [];
  for (let y = 0; y < TOTAL_HEIGHT; y++) {
    const row: CellValue[] = new Array<CellValue>(BOARD_WIDTH).fill(0);
    board.push(row);
  }
  return board;
}

export function cloneBoard(board: BoardGrid): BoardGrid {
  return board.map((row) => [...row]);
}

export function getPieceCells(
  type: PieceType,
  x: number,
  y: number,
  rotation: RotationState,
): Point[] {
  const offsets = PIECE_SHAPES[type][rotation];
  return offsets.map(([dx, dy]) => ({
    x: x + dx,
    y: y + dy,
  }));
}

export function isCellBlocked(board: BoardGrid, x: number, y: number): boolean {
  if (x < 0 || x >= BOARD_WIDTH || y < 0) {
    return true;
  }
  if (y >= TOTAL_HEIGHT) {
    return false;
  }
  return board[y]![x] !== 0;
}

export function isValidPosition(
  board: BoardGrid,
  type: PieceType,
  x: number,
  y: number,
  rotation: RotationState,
): boolean {
  const offsets = PIECE_SHAPES[type][rotation];
  for (const [dx, dy] of offsets) {
    const cx = x + dx;
    const cy = y + dy;
    if (cx < 0 || cx >= BOARD_WIDTH || cy < 0 || cy >= TOTAL_HEIGHT) {
      return false;
    }
    if (board[cy]![cx] !== 0) {
      return false;
    }
  }
  return true;
}

export function getGhostY(board: BoardGrid, piece: ActivePiece): number {
  let y = piece.y;
  while (isValidPosition(board, piece.type, piece.x, y - 1, piece.rotation)) {
    y -= 1;
  }
  return y;
}

export function lockPieceOnBoard(board: BoardGrid, piece: ActivePiece): Point[] {
  const cells = getPieceCells(piece.type, piece.x, piece.y, piece.rotation);
  for (const cell of cells) {
    if (
      cell.x >= 0 &&
      cell.x < BOARD_WIDTH &&
      cell.y >= 0 &&
      cell.y < TOTAL_HEIGHT
    ) {
      board[cell.y]![cell.x] = piece.type;
    }
  }
  return cells;
}

export function clearFullLines(board: BoardGrid): number[] {
  const clearedRows: number[] = [];
  for (let y = 0; y < TOTAL_HEIGHT; y++) {
    const row = board[y]!;
    let full = true;
    for (let x = 0; x < BOARD_WIDTH; x++) {
      if (row[x] === 0) {
        full = false;
        break;
      }
    }
    if (full) {
      clearedRows.push(y);
    }
  }

  if (clearedRows.length === 0) {
    return clearedRows;
  }

  const clearedSet = new Set(clearedRows);
  let writeY = 0;
  for (let readY = 0; readY < TOTAL_HEIGHT; readY++) {
    if (!clearedSet.has(readY)) {
      if (writeY !== readY) {
        board[writeY] = board[readY]!;
      }
      writeY += 1;
    }
  }
  while (writeY < TOTAL_HEIGHT) {
    board[writeY] = new Array<CellValue>(BOARD_WIDTH).fill(0);
    writeY += 1;
  }

  return clearedRows;
}

export function isBoardEmpty(board: BoardGrid): boolean {
  for (let y = 0; y < TOTAL_HEIGHT; y++) {
    const row = board[y]!;
    for (let x = 0; x < BOARD_WIDTH; x++) {
      if (row[x] !== 0) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Inserts `lines` garbage rows at the bottom (y = 0..lines-1), shifting existing rows up.
 * Returns true if any non-empty cell was pushed above TOTAL_HEIGHT (top-out overflow).
 */
export function insertGarbageRows(
  board: BoardGrid,
  lines: number,
  holeColumn: number,
): boolean {
  if (lines <= 0) {
    return false;
  }

  let overflowed = false;
  const clampedLines = Math.min(lines, TOTAL_HEIGHT);

  for (let y = TOTAL_HEIGHT - clampedLines; y < TOTAL_HEIGHT; y++) {
    const row = board[y]!;
    for (let x = 0; x < BOARD_WIDTH; x++) {
      if (row[x] !== 0) {
        overflowed = true;
        break;
      }
    }
    if (overflowed) break;
  }

  for (let y = TOTAL_HEIGHT - 1; y >= clampedLines; y--) {
    board[y] = board[y - clampedLines]!;
  }

  for (let y = 0; y < clampedLines; y++) {
    const row = new Array<CellValue>(BOARD_WIDTH).fill('G');
    if (holeColumn >= 0 && holeColumn < BOARD_WIDTH) {
      row[holeColumn] = 0;
    }
    board[y] = row;
  }

  return overflowed;
}

/**
 * Removes `lines` rows from the bottom of the board (used in Zen mode safety relief).
 */
export function removeBottomRows(board: BoardGrid, lines: number): void {
  const count = Math.min(Math.max(0, lines), TOTAL_HEIGHT);
  if (count === 0) return;

  for (let y = 0; y < TOTAL_HEIGHT - count; y++) {
    board[y] = board[y + count]!;
  }
  for (let y = TOTAL_HEIGHT - count; y < TOTAL_HEIGHT; y++) {
    board[y] = new Array<CellValue>(BOARD_WIDTH).fill(0);
  }
}

export function getHighestOccupiedRow(board: BoardGrid): number {
  for (let y = TOTAL_HEIGHT - 1; y >= 0; y--) {
    const row = board[y]!;
    for (let x = 0; x < BOARD_WIDTH; x++) {
      if (row[x] !== 0) {
        return y;
      }
    }
  }
  return -1;
}

/**
 * Deterministic 32-bit FNV-1a hash of the 10x40 matrix.
 */
export function hashBoard(board: BoardGrid): number {
  let hash = 0x811c9dc5;
  for (let y = 0; y < TOTAL_HEIGHT; y++) {
    const row = board[y]!;
    for (let x = 0; x < BOARD_WIDTH; x++) {
      const cell = row[x]!;
      const code = cell === 0 ? 0 : cell.charCodeAt(0);
      hash ^= code;
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return hash >>> 0;
}
