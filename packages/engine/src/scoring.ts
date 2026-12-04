import { isCellBlocked } from './board.js';
import type { ActivePiece, BoardGrid, RotationState, TSpinType } from './types.js';

export interface PlacementScoreInput {
  readonly linesCleared: number;
  readonly tSpin: TSpinType;
  readonly isAllClear: boolean;
  readonly level: number;
  readonly prevB2bStreak: number;
  readonly prevCombo: number;
}

export interface PlacementScoreResult {
  readonly points: number;
  readonly attack: number;
  readonly nextB2bStreak: number;
  readonly nextCombo: number;
  readonly isDifficult: boolean;
  readonly label: string | null;
  readonly subLabel: string | null;
}

const FRONT_CORNER_INDICES: Readonly<Record<RotationState, readonly [number, number]>> = {
  '0': [0, 1], // Top-Left, Top-Right
  'R': [1, 2], // Top-Right, Bottom-Right
  '2': [2, 3], // Bottom-Right, Bottom-Left
  'L': [3, 0], // Bottom-Left, Top-Left
};

/**
 * Guideline 3-corner rule + front-2-corner / Test-5 kick check.
 */
export function detectTSpin(
  board: BoardGrid,
  piece: ActivePiece,
  wasLastMoveRotation: boolean,
  lastKickIndex: number,
): TSpinType {
  if (piece.type !== 'T' || !wasLastMoveRotation) {
    return 'NONE';
  }

  const cx = piece.x + 1;
  const cy = piece.y + 1;

  // Order: 0=Top-Left, 1=Top-Right, 2=Bottom-Right, 3=Bottom-Left
  const corners: readonly boolean[] = [
    isCellBlocked(board, cx - 1, cy + 1),
    isCellBlocked(board, cx + 1, cy + 1),
    isCellBlocked(board, cx + 1, cy - 1),
    isCellBlocked(board, cx - 1, cy - 1),
  ];

  let occupiedCount = 0;
  for (const occupied of corners) {
    if (occupied) occupiedCount += 1;
  }

  if (occupiedCount < 3) {
    return 'NONE';
  }

  const [frontA, frontB] = FRONT_CORNER_INDICES[piece.rotation];
  if ((corners[frontA] && corners[frontB]) || lastKickIndex === 4) {
    return 'TSPIN';
  }

  return 'TSPIN_MINI';
}

const COMBO_ATTACK_TABLE: readonly number[] = [
  0, // combo 0 (first clear)
  0, // combo 1 (2nd consecutive clear)
  1, // combo 2
  1, // combo 3
  2, // combo 4
  2, // combo 5
  3, // combo 6
  3, // combo 7
  4, // combo 8
  4, // combo 9
  4, // combo 10
  5, // combo 11+
];

function getComboAttack(combo: number): number {
  if (combo <= 0) return 0;
  if (combo >= COMBO_ATTACK_TABLE.length) {
    return COMBO_ATTACK_TABLE[COMBO_ATTACK_TABLE.length - 1]!;
  }
  return COMBO_ATTACK_TABLE[combo]!;
}

export function evaluatePlacement(input: PlacementScoreInput): PlacementScoreResult {
  const { linesCleared, tSpin, isAllClear, level, prevB2bStreak, prevCombo } = input;

  if (linesCleared === 0) {
    const points =
      tSpin === 'TSPIN'
        ? 400 * level
        : tSpin === 'TSPIN_MINI'
          ? 100 * level
          : 0;
    const label =
      tSpin === 'TSPIN'
        ? 'T-SPIN'
        : tSpin === 'TSPIN_MINI'
          ? 'T-SPIN MINI'
          : null;

    return {
      points,
      attack: 0,
      nextB2bStreak: prevB2bStreak, // 0-line lock preserves existing B2B state
      nextCombo: -1,
      isDifficult: false,
      label,
      subLabel: null,
    };
  }

  let basePoints = 0;
  let baseAttack = 0;
  let isDifficult = false;
  let label = '';

  if (tSpin === 'TSPIN') {
    isDifficult = true;
    switch (linesCleared) {
      case 1:
        basePoints = 800;
        baseAttack = 2;
        label = 'T-SPIN SINGLE';
        break;
      case 2:
        basePoints = 1200;
        baseAttack = 4;
        label = 'T-SPIN DOUBLE';
        break;
      default:
        basePoints = 1600;
        baseAttack = 6;
        label = 'T-SPIN TRIPLE';
        break;
    }
  } else if (tSpin === 'TSPIN_MINI') {
    isDifficult = true;
    switch (linesCleared) {
      case 1:
        basePoints = 200;
        baseAttack = 0;
        label = 'T-SPIN MINI SINGLE';
        break;
      default:
        basePoints = 400;
        baseAttack = 1;
        label = 'T-SPIN MINI DOUBLE';
        break;
    }
  } else {
    switch (linesCleared) {
      case 1:
        basePoints = 100;
        baseAttack = 0;
        label = 'SINGLE';
        break;
      case 2:
        basePoints = 300;
        baseAttack = 1;
        label = 'DOUBLE';
        break;
      case 3:
        basePoints = 500;
        baseAttack = 2;
        label = 'TRIPLE';
        break;
      default:
        basePoints = 800;
        baseAttack = 4;
        isDifficult = true;
        label = 'TETRIS';
        break;
    }
  }

  const isB2BActive = isDifficult && prevB2bStreak >= 0;
  const nextB2bStreak = isDifficult ? prevB2bStreak + 1 : -1;

  const lineScore = (isB2BActive ? Math.floor(basePoints * 1.5) : basePoints) * level;

  const nextCombo = prevCombo + 1;
  const comboScore = nextCombo >= 1 ? 50 * nextCombo * level : 0;

  let allClearBase = 0;
  if (isAllClear) {
    if (linesCleared === 4 && isB2BActive) {
      allClearBase = 3200;
    } else if (linesCleared === 4) {
      allClearBase = 2000;
    } else if (linesCleared === 3) {
      allClearBase = 1800;
    } else if (linesCleared === 2) {
      allClearBase = 1200;
    } else {
      allClearBase = 800;
    }
  }
  const allClearScore = allClearBase * level;

  const totalPoints = lineScore + comboScore + allClearScore;

  let totalAttack = baseAttack;
  if (isB2BActive) {
    totalAttack += 1;
  }
  totalAttack += getComboAttack(nextCombo);
  if (isAllClear) {
    totalAttack += 10;
  }

  const subParts: string[] = [];
  if (isB2BActive) {
    subParts.push(`B2B x${nextB2bStreak}`);
  }
  if (nextCombo >= 1) {
    subParts.push(`COMBO x${nextCombo}`);
  }
  if (isAllClear) {
    subParts.push('ALL CLEAR');
  }

  return {
    points: totalPoints,
    attack: totalAttack,
    nextB2bStreak,
    nextCombo,
    isDifficult,
    label,
    subLabel: subParts.length > 0 ? subParts.join(' · ') : null,
  };
}
