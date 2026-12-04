import { isValidPosition } from './board.js';
import {
  I_180_KICK_TABLE,
  I_KICK_TABLE,
  JLSTZ_180_KICK_TABLE,
  JLSTZ_KICK_TABLE,
  type CellOffset,
} from './constants.js';
import type {
  ActivePiece,
  BoardGrid,
  RotationDirection,
  RotationState,
} from './types.js';

const ROTATION_ORDER: readonly RotationState[] = ['0', 'R', '2', 'L'];

export interface RotationResult {
  readonly rotated: boolean;
  readonly piece: ActivePiece;
  readonly kickIndex: number;
  readonly kickOffset: CellOffset;
}

export function getNextRotationState(
  current: RotationState,
  direction: RotationDirection,
): RotationState {
  const index = ROTATION_ORDER.indexOf(current);
  switch (direction) {
    case 'CW':
      return ROTATION_ORDER[(index + 1) % 4]!;
    case 'CCW':
      return ROTATION_ORDER[(index + 3) % 4]!;
    case '180':
      return ROTATION_ORDER[(index + 2) % 4]!;
  }
}

export function getKickOffsets(
  pieceType: ActivePiece['type'],
  from: RotationState,
  to: RotationState,
  direction: RotationDirection,
): readonly CellOffset[] {
  if (pieceType === 'O') {
    return [[0, 0]];
  }
  const key = `${from}->${to}`;
  if (direction === '180') {
    const table180 = pieceType === 'I' ? I_180_KICK_TABLE : JLSTZ_180_KICK_TABLE;
    return table180[key] ?? [[0, 0]];
  }
  const table = pieceType === 'I' ? I_KICK_TABLE : JLSTZ_KICK_TABLE;
  return table[key] ?? [[0, 0]];
}

export function attemptRotation(
  board: BoardGrid,
  piece: ActivePiece,
  direction: RotationDirection,
  allow180: boolean,
): RotationResult {
  if (direction === '180' && !allow180) {
    return {
      rotated: false,
      piece,
      kickIndex: -1,
      kickOffset: [0, 0],
    };
  }

  const nextRotation = getNextRotationState(piece.rotation, direction);
  const kicks = getKickOffsets(piece.type, piece.rotation, nextRotation, direction);

  for (let i = 0; i < kicks.length; i++) {
    const offset = kicks[i]!;
    const nx = piece.x + offset[0];
    const ny = piece.y + offset[1];
    if (isValidPosition(board, piece.type, nx, ny, nextRotation)) {
      return {
        rotated: true,
        piece: {
          ...piece,
          x: nx,
          y: ny,
          rotation: nextRotation,
          wasLastMoveRotation: true,
          lastKickIndex: i,
        },
        kickIndex: i,
        kickOffset: offset,
      };
    }
  }

  return {
    rotated: false,
    piece,
    kickIndex: -1,
    kickOffset: [0, 0],
  };
}
