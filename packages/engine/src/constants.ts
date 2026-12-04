import type { PieceType, RotationState } from './types.js';

export const BOARD_WIDTH = 10;
export const VISIBLE_HEIGHT = 20;
export const BUFFER_HEIGHT = 20;
export const TOTAL_HEIGHT = VISIBLE_HEIGHT + BUFFER_HEIGHT;

export const TICK_RATE = 60;
export const TICK_DURATION_MS = 1000 / TICK_RATE;

export const LOCK_DELAY_TICKS = 30; // 500ms at 60Hz
export const MAX_LOCK_RESETS = 15;
export const GARBAGE_GRACE_TICKS = 36; // 600ms at 60Hz

export const SPRINT_TARGET_LINES = 40;
export const BLITZ_DURATION_TICKS = 120 * TICK_RATE; // 7200 ticks = 2 minutes

export const DEFAULT_DAS_MS = 133;
export const DEFAULT_ARR_MS = 10;
export const DEFAULT_SDF = 20;

export const ALL_PIECES: readonly PieceType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

export type CellOffset = readonly [number, number];
export type KickTable = Readonly<Record<string, readonly CellOffset[]>>;

/**
 * Local (dx, dy) offsets in Y-up coordinate space (+x right, +y up)
 * relative to the piece bounding-box bottom-left (piece.x, piece.y).
 */
export const PIECE_SHAPES: Readonly<Record<PieceType, Readonly<Record<RotationState, readonly CellOffset[]>>>> = {
  I: {
    '0': [[0, 2], [1, 2], [2, 2], [3, 2]],
    'R': [[2, 3], [2, 2], [2, 1], [2, 0]],
    '2': [[0, 1], [1, 1], [2, 1], [3, 1]],
    'L': [[1, 3], [1, 2], [1, 1], [1, 0]],
  },
  O: {
    '0': [[1, 2], [2, 2], [1, 1], [2, 1]],
    'R': [[1, 2], [2, 2], [1, 1], [2, 1]],
    '2': [[1, 2], [2, 2], [1, 1], [2, 1]],
    'L': [[1, 2], [2, 2], [1, 1], [2, 1]],
  },
  T: {
    '0': [[1, 2], [0, 1], [1, 1], [2, 1]],
    'R': [[1, 2], [1, 1], [2, 1], [1, 0]],
    '2': [[0, 1], [1, 1], [2, 1], [1, 0]],
    'L': [[1, 2], [0, 1], [1, 1], [1, 0]],
  },
  J: {
    '0': [[0, 2], [0, 1], [1, 1], [2, 1]],
    'R': [[1, 2], [2, 2], [1, 1], [1, 0]],
    '2': [[0, 1], [1, 1], [2, 1], [2, 0]],
    'L': [[1, 2], [1, 1], [0, 0], [1, 0]],
  },
  L: {
    '0': [[2, 2], [0, 1], [1, 1], [2, 1]],
    'R': [[1, 2], [1, 1], [1, 0], [2, 0]],
    '2': [[0, 1], [1, 1], [2, 1], [0, 0]],
    'L': [[0, 2], [1, 2], [1, 1], [1, 0]],
  },
  S: {
    '0': [[1, 2], [2, 2], [0, 1], [1, 1]],
    'R': [[1, 2], [1, 1], [2, 1], [2, 0]],
    '2': [[1, 1], [2, 1], [0, 0], [1, 0]],
    'L': [[0, 2], [0, 1], [1, 1], [1, 0]],
  },
  Z: {
    '0': [[0, 2], [1, 2], [1, 1], [2, 1]],
    'R': [[2, 2], [1, 1], [2, 1], [1, 0]],
    '2': [[0, 1], [1, 1], [1, 0], [2, 0]],
    'L': [[1, 2], [0, 1], [1, 1], [0, 0]],
  },
};

/**
 * Spawn bounding-box coordinates (x, y) in Y-up 10x40 matrix:
 * Bottom row of state '0' spawns at y = 20 (immediately above the 0..19 visible matrix).
 */
export const SPAWN_POSITIONS: Readonly<Record<PieceType, CellOffset>> = {
  I: [3, 18],
  O: [3, 19],
  T: [3, 19],
  J: [3, 19],
  L: [3, 19],
  S: [3, 19],
  Z: [3, 19],
};

/** Official Guideline SRS wall-kick offsets for J, L, S, T, Z (+x right, +y up). */
export const JLSTZ_KICK_TABLE: KickTable = {
  '0->R': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  'R->0': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  'R->2': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '2->R': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '2->L': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  'L->2': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  'L->0': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '0->L': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
};

/** Official Guideline SRS wall-kick offsets for I piece (+x right, +y up). */
export const I_KICK_TABLE: KickTable = {
  '0->R': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  'R->0': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  'R->2': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  '2->R': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '2->L': [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
  'L->2': [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
  'L->0': [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
  '0->L': [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
};

/** Standard 180-degree rotation kick offsets for JLSTZ (+x right, +y up). */
export const JLSTZ_180_KICK_TABLE: KickTable = {
  '0->2': [[0, 0], [0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0]],
  '2->0': [[0, 0], [0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0]],
  'R->L': [[0, 0], [1, 0], [1, 2], [1, 1], [0, 2], [0, 1]],
  'L->R': [[0, 0], [-1, 0], [-1, 2], [-1, 1], [0, 2], [0, 1]],
};

/** Standard 180-degree rotation kick offsets for I piece (+x right, +y up). */
export const I_180_KICK_TABLE: KickTable = {
  '0->2': [[0, 0], [0, 1], [1, 1], [-1, 1], [1, 0], [-1, 0]],
  '2->0': [[0, 0], [0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0]],
  'R->L': [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0], [0, 1]],
  'L->R': [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, 1]],
};

export const THEME_TOKENS = {
  backdrop: '#090B0E',
  well: '#101318',
  grid: '#1B2028',
  panel: '#141820',
  border: '#262C36',
  textPrimary: '#F3F4F6',
  textSecondary: '#8B949E',
} as const;

export const OBSIDIAN_PALETTE: Readonly<Record<PieceType | 'G', string>> = {
  I: '#00E5FF',
  O: '#FFD600',
  T: '#B36BFF',
  S: '#00E676',
  Z: '#FF3D57',
  J: '#2979FF',
  L: '#FF9100',
  G: '#4A5568',
};

export const COLORBLIND_PALETTE: Readonly<Record<PieceType | 'G', string>> = {
  I: '#56B4E9',
  O: '#F0E442',
  T: '#CC79A7',
  S: '#009E73',
  Z: '#D55E00',
  J: '#0072B2',
  L: '#E69F00',
  G: '#5A6577',
};
