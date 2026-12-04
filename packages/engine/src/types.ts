export type PieceType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';

export type CellValue = 0 | PieceType | 'G';

export type BoardGrid = CellValue[][];

export type RotationState = '0' | 'R' | '2' | 'L';

export type RotationDirection = 'CW' | 'CCW' | '180';

export type GameMode = 'MARATHON' | 'SPRINT' | 'BLITZ' | 'ZEN' | 'VS';

export type GameStatus = 'PLAYING' | 'TOP_OUT' | 'COMPLETED';

export type TSpinType = 'NONE' | 'TSPIN_MINI' | 'TSPIN';

export type InputAction =
  | 'MOVE_LEFT'
  | 'MOVE_RIGHT'
  | 'DAS_LEFT'
  | 'DAS_RIGHT'
  | 'ROTATE_CW'
  | 'ROTATE_CCW'
  | 'ROTATE_180'
  | 'SOFT_DROP_STEP'
  | 'SONIC_DROP'
  | 'SOFT_DROP_START'
  | 'SOFT_DROP_END'
  | 'HARD_DROP'
  | 'HOLD';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface ActivePiece {
  readonly type: PieceType;
  readonly x: number;
  readonly y: number;
  readonly rotation: RotationState;
  readonly lowestY: number;
  readonly lockTimerTicks: number;
  readonly lockResets: number;
  readonly wasLastMoveRotation: boolean;
  readonly lastKickIndex: number;
}

export interface PendingGarbage {
  readonly id: number;
  readonly lines: number;
  readonly remainingGraceTicks: number;
}

export interface EngineConfig {
  readonly mode: GameMode;
  readonly seed: number;
  readonly startLevel: number;
  readonly allow180: boolean;
  readonly zenGravityLevel?: number;
}

export interface ActionCallout {
  readonly id: number;
  readonly tick: number;
  readonly label: string;
  readonly subLabel: string | null;
  readonly points: number;
  readonly isDifficult: boolean;
  readonly isAllClear: boolean;
}

export type EngineEvent =
  | { readonly type: 'PIECE_MOVED'; readonly tick: number; readonly dx: number; readonly dy: number }
  | { readonly type: 'WALL_SLAM'; readonly tick: number; readonly direction: -1 | 1 }
  | { readonly type: 'PIECE_ROTATED'; readonly tick: number; readonly direction: RotationDirection; readonly kickIndex: number; readonly tSpin: TSpinType }
  | { readonly type: 'PIECE_HELD'; readonly tick: number; readonly heldPiece: PieceType }
  | { readonly type: 'HARD_DROP'; readonly tick: number; readonly piece: PieceType; readonly dropDistance: number; readonly cells: readonly Point[] }
  | { readonly type: 'PIECE_LOCKED'; readonly tick: number; readonly piece: PieceType; readonly cells: readonly Point[] }
  | { readonly type: 'LINES_CLEARED'; readonly tick: number; readonly rows: readonly number[]; readonly count: number; readonly tSpin: TSpinType; readonly b2bStreak: number; readonly combo: number; readonly isAllClear: boolean; readonly points: number; readonly attack: number }
  | { readonly type: 'GARBAGE_CANCELLED'; readonly tick: number; readonly cancelled: number }
  | { readonly type: 'ATTACK_SENT'; readonly tick: number; readonly lines: number }
  | { readonly type: 'GARBAGE_RECEIVED'; readonly tick: number; readonly lines: number; readonly holeColumn: number }
  | { readonly type: 'LEVEL_UP'; readonly tick: number; readonly level: number }
  | { readonly type: 'GAME_OVER'; readonly tick: number; readonly status: Exclude<GameStatus, 'PLAYING'> };

export interface TelemetryState {
  readonly mode: GameMode;
  readonly status: GameStatus;
  readonly tick: number;
  readonly elapsedMs: number;
  readonly score: number;
  readonly lines: number;
  readonly level: number;
  readonly piecesPlaced: number;
  readonly pps: number;
  readonly b2bStreak: number;
  readonly combo: number;
  readonly holdPiece: PieceType | null;
  readonly canHold: boolean;
  readonly nextQueue: readonly PieceType[];
  readonly pendingGarbageTotal: number;
  readonly pendingGarbagePackets: readonly PendingGarbage[];
  readonly callouts: readonly ActionCallout[];
  readonly lastTSpin: TSpinType;
}

export interface EngineSnapshot {
  readonly config: EngineConfig;
  readonly status: GameStatus;
  readonly tick: number;
  readonly board: BoardGrid;
  readonly activePiece: ActivePiece | null;
  readonly holdPiece: PieceType | null;
  readonly canHold: boolean;
  readonly bagState: {
    readonly prngState: number;
    readonly currentBag: readonly PieceType[];
    readonly nextBag: readonly PieceType[];
  };
  readonly garbageState: {
    readonly prngState: number;
    readonly queue: readonly PendingGarbage[];
    readonly nextId: number;
    readonly lastHoleColumn: number;
  };
  readonly score: number;
  readonly lines: number;
  readonly level: number;
  readonly piecesPlaced: number;
  readonly b2bStreak: number;
  readonly combo: number;
  readonly gravityAccumulator: number;
  readonly softDropActive: boolean;
  readonly softDropAccumulator: number;
  readonly callouts: readonly ActionCallout[];
  readonly nextCalloutId: number;
  readonly lastTSpin: TSpinType;
}

export type ReplayFrameEvent =
  | { readonly tick: number; readonly type: 'ACTION'; readonly action: InputAction }
  | { readonly tick: number; readonly type: 'GARBAGE'; readonly lines: number };

export interface ReplayFinalStats {
  readonly ticks: number;
  readonly score: number;
  readonly lines: number;
  readonly level: number;
  readonly piecesPlaced: number;
  readonly status: GameStatus;
  readonly stateHash: number;
}

export interface ReplayData {
  readonly version: 1;
  readonly config: EngineConfig;
  readonly events: readonly ReplayFrameEvent[];
  readonly finalStats: ReplayFinalStats;
}

export interface ReplayVerificationResult {
  readonly valid: boolean;
  readonly reason: string | null;
  readonly computed: ReplayFinalStats;
}

export interface InputTimingConfig {
  readonly dasMs: number;
  readonly arrMs: number;
  readonly sdf: number;
}
