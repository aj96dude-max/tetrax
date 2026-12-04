import { SevenBag } from './bag.js';
import {
  clearFullLines,
  cloneBoard,
  getGhostY,
  isValidPosition,
  lockPieceOnBoard,
} from './board.js';
import {
  BOARD_WIDTH,
  SPAWN_POSITIONS,
  TOTAL_HEIGHT,
} from './constants.js';
import { Mulberry32 } from './prng.js';
import type {
  ActivePiece,
  BoardGrid,
  EngineSnapshot,
  InputAction,
  PieceType,
  RotationState,
} from './types.js';

export type BotDifficulty = 'BEGINNER' | 'CLUB' | 'MASTER' | 'GRANDMASTER';

export interface BotWeights {
  readonly aggregateHeight: number;
  readonly holes: number;
  readonly coveredCells: number;
  readonly bumpiness: number;
  readonly wells: number;
  readonly linesCleared: number;
  readonly tetrisBonus: number;
  readonly dangerHeightPenalty: number;
}

export interface BotDifficultyProfile {
  readonly difficulty: BotDifficulty;
  readonly label: string;
  readonly ticksPerPiece: number;
  readonly allowHold: boolean;
  readonly lookaheadDepth: 1 | 2;
  readonly noiseAmplitude: number;
  readonly weights: BotWeights;
}

export interface BotEvaluationFeatures {
  readonly aggregateHeight: number;
  readonly maxHeight: number;
  readonly holes: number;
  readonly coveredCells: number;
  readonly bumpiness: number;
  readonly wells: number;
  readonly linesCleared: number;
}

export interface BotDecision {
  readonly useHold: boolean;
  readonly pieceType: PieceType;
  readonly targetRotation: RotationState;
  readonly targetX: number;
  readonly actions: readonly InputAction[];
  readonly score: number;
}

const DEFAULT_WEIGHTS: BotWeights = {
  aggregateHeight: -0.52,
  holes: -7.8,
  coveredCells: -1.1,
  bumpiness: -0.75,
  wells: -0.45,
  linesCleared: 1.9,
  tetrisBonus: 4.5,
  dangerHeightPenalty: -1.6,
};

export const BOT_PROFILES: Readonly<Record<BotDifficulty, BotDifficultyProfile>> = {
  BEGINNER: {
    difficulty: 'BEGINNER',
    label: 'Beginner',
    ticksPerPiece: 44,
    allowHold: false,
    lookaheadDepth: 1,
    noiseAmplitude: 9.5,
    weights: {
      ...DEFAULT_WEIGHTS,
      holes: -3.6,
      bumpiness: -0.35,
      tetrisBonus: 0.5,
    },
  },
  CLUB: {
    difficulty: 'CLUB',
    label: 'Club',
    ticksPerPiece: 25,
    allowHold: true,
    lookaheadDepth: 1,
    noiseAmplitude: 2.2,
    weights: {
      ...DEFAULT_WEIGHTS,
      holes: -6.2,
      tetrisBonus: 2.2,
    },
  },
  MASTER: {
    difficulty: 'MASTER',
    label: 'Master',
    ticksPerPiece: 13,
    allowHold: true,
    lookaheadDepth: 1,
    noiseAmplitude: 0,
    weights: DEFAULT_WEIGHTS,
  },
  GRANDMASTER: {
    difficulty: 'GRANDMASTER',
    label: 'Grandmaster',
    ticksPerPiece: 8,
    allowHold: true,
    lookaheadDepth: 2,
    noiseAmplitude: 0,
    weights: {
      ...DEFAULT_WEIGHTS,
      holes: -8.6,
      coveredCells: -1.35,
      tetrisBonus: 5.5,
    },
  },
};

export function evaluateBoardFeatures(
  board: BoardGrid,
  linesCleared: number,
): BotEvaluationFeatures {
  const heights = new Array<number>(BOARD_WIDTH).fill(0);

  for (let x = 0; x < BOARD_WIDTH; x++) {
    for (let y = TOTAL_HEIGHT - 1; y >= 0; y--) {
      if (board[y]![x] !== 0) {
        heights[x] = y + 1;
        break;
      }
    }
  }

  let aggregateHeight = 0;
  let maxHeight = 0;
  for (let x = 0; x < BOARD_WIDTH; x++) {
    const h = heights[x]!;
    aggregateHeight += h;
    if (h > maxHeight) maxHeight = h;
  }

  let holes = 0;
  let coveredCells = 0;
  for (let x = 0; x < BOARD_WIDTH; x++) {
    let seenBlock = false;
    let blocksAboveHole = 0;
    for (let y = heights[x]! - 1; y >= 0; y--) {
      if (board[y]![x] !== 0) {
        seenBlock = true;
        blocksAboveHole += 1;
      } else if (seenBlock) {
        holes += 1;
        coveredCells += blocksAboveHole;
      }
    }
  }

  let bumpiness = 0;
  for (let x = 0; x < BOARD_WIDTH - 1; x++) {
    bumpiness += Math.abs(heights[x]! - heights[x + 1]!);
  }

  let wells = 0;
  for (let x = 0; x < BOARD_WIDTH; x++) {
    const left = x === 0 ? TOTAL_HEIGHT : heights[x - 1]!;
    const right = x === BOARD_WIDTH - 1 ? TOTAL_HEIGHT : heights[x + 1]!;
    const minNeighbor = Math.min(left, right);
    const depth = minNeighbor - heights[x]!;
    if (depth >= 2) {
      wells += depth;
    }
  }

  return {
    aggregateHeight,
    maxHeight,
    holes,
    coveredCells,
    bumpiness,
    wells,
    linesCleared,
  };
}

export function scoreBoardHeuristic(
  board: BoardGrid,
  linesCleared: number,
  weights: BotWeights,
): number {
  const f = evaluateBoardFeatures(board, linesCleared);

  // Switch to aggressive downstacking when stack rises into danger zone (>= 12 rows)
  const inDanger = f.maxHeight >= 12;
  const lineWeight = inDanger ? Math.max(weights.linesCleared, 5.0) : weights.linesCleared;
  const dangerPenalty = inDanger
    ? (f.maxHeight - 11) * weights.dangerHeightPenalty
    : 0;
  const tetrisReward =
    !inDanger && f.linesCleared === 4 ? weights.tetrisBonus : 0;

  return (
    f.aggregateHeight * weights.aggregateHeight +
    f.holes * weights.holes +
    f.coveredCells * weights.coveredCells +
    f.bumpiness * weights.bumpiness +
    f.wells * weights.wells +
    f.linesCleared * lineWeight +
    tetrisReward +
    dangerPenalty
  );
}

const ROTATION_ACTION_PLANS: readonly {
  readonly state: RotationState;
  readonly actions: readonly InputAction[];
}[] = [
  { state: '0', actions: [] },
  { state: 'R', actions: ['ROTATE_CW'] },
  { state: 'L', actions: ['ROTATE_CCW'] },
  { state: '2', actions: ['ROTATE_180'] },
];

interface SimulatedPlacement {
  readonly boardAfter: BoardGrid;
  readonly targetRotation: RotationState;
  readonly targetX: number;
  readonly actions: readonly InputAction[];
  readonly baseScore: number;
}

function enumeratePlacementsForPiece(
  board: BoardGrid,
  pieceType: PieceType,
  allow180: boolean,
  weights: BotWeights,
): SimulatedPlacement[] {
  const [spawnX, spawnY] = SPAWN_POSITIONS[pieceType];
  const placements: SimulatedPlacement[] = [];
  const rotationPlans = pieceType === 'O' ? [ROTATION_ACTION_PLANS[0]!] : ROTATION_ACTION_PLANS;

  for (const plan of rotationPlans) {
    const rotActions: InputAction[] =
      plan.state === '2' && !allow180
        ? ['ROTATE_CW', 'ROTATE_CW']
        : [...plan.actions];

    if (!isValidPosition(board, pieceType, spawnX, spawnY, plan.state)) {
      continue;
    }

    // Sweep left and right from spawnX to guarantee every targetX is horizontally reachable
    const reachableXs: number[] = [spawnX];
    for (let x = spawnX - 1; x >= -2; x--) {
      if (!isValidPosition(board, pieceType, x, spawnY, plan.state)) break;
      reachableXs.push(x);
    }
    for (let x = spawnX + 1; x < BOARD_WIDTH; x++) {
      if (!isValidPosition(board, pieceType, x, spawnY, plan.state)) break;
      reachableXs.push(x);
    }

    for (const targetX of reachableXs) {
      const dummyPiece: ActivePiece = {
        type: pieceType,
        x: targetX,
        y: spawnY,
        rotation: plan.state,
        lowestY: spawnY,
        lockTimerTicks: 0,
        lockResets: 0,
        wasLastMoveRotation: false,
        lastKickIndex: -1,
      };
      const ghostY = getGhostY(board, dummyPiece);
      const nextBoard = cloneBoard(board);
      lockPieceOnBoard(nextBoard, { ...dummyPiece, y: ghostY });
      const cleared = clearFullLines(nextBoard);
      const baseScore = scoreBoardHeuristic(nextBoard, cleared.length, weights);

      const moveActions: InputAction[] = [...rotActions];
      const dx = targetX - spawnX;
      const moveAction: InputAction = dx < 0 ? 'MOVE_LEFT' : 'MOVE_RIGHT';
      for (let i = 0; i < Math.abs(dx); i++) {
        moveActions.push(moveAction);
      }
      moveActions.push('HARD_DROP');

      placements.push({
        boardAfter: nextBoard,
        targetRotation: plan.state,
        targetX,
        actions: moveActions,
        baseScore,
      });
    }
  }

  return placements;
}

function peekNextPiecesFromSnapshot(snapshot: EngineSnapshot, count: number): PieceType[] {
  const prng = new Mulberry32(snapshot.bagState.prngState);
  const bag = new SevenBag(prng);
  bag.restoreSnapshot(snapshot.bagState);
  return bag.peek(count);
}

/**
 * Computes the optimal placement decision for an EngineSnapshot using the requested difficulty tier.
 * Pure, deterministic, and safe for both Node verification and Web Workers.
 */
export function findBestBotMove(
  snapshot: EngineSnapshot,
  difficulty: BotDifficulty,
  noiseSeed = 0,
): BotDecision | null {
  if (!snapshot.activePiece || snapshot.status !== 'PLAYING') {
    return null;
  }

  const profile = BOT_PROFILES[difficulty];
  const noisePrng = new Mulberry32((snapshot.config.seed ^ noiseSeed ^ 0xa5a5a5a5) >>> 0);
  const nextQueue = peekNextPiecesFromSnapshot(snapshot, 2);

  const candidates: BotDecision[] = [];

  const evaluateOption = (
    pieceType: PieceType,
    useHold: boolean,
    lookaheadPiece: PieceType | null,
  ): void => {
    const firstLevel = enumeratePlacementsForPiece(
      snapshot.board,
      pieceType,
      snapshot.config.allow180,
      profile.weights,
    );

    if (profile.lookaheadDepth === 2 && lookaheadPiece !== null && firstLevel.length > 0) {
      firstLevel.sort((a, b) => b.baseScore - a.baseScore);
      const topCandidates = firstLevel.slice(0, 6);
      for (const first of topCandidates) {
        const secondLevel = enumeratePlacementsForPiece(
          first.boardAfter,
          lookaheadPiece,
          snapshot.config.allow180,
          profile.weights,
        );
        let bestSecond = -10000;
        for (const second of secondLevel) {
          if (second.baseScore > bestSecond) {
            bestSecond = second.baseScore;
          }
        }
        const combinedScore =
          secondLevel.length > 0 ? first.baseScore + bestSecond * 0.55 : first.baseScore;
        candidates.push({
          useHold,
          pieceType,
          targetRotation: first.targetRotation,
          targetX: first.targetX,
          actions: useHold ? ['HOLD', ...first.actions] : first.actions,
          score: combinedScore,
        });
      }
      return;
    }

    for (const placement of firstLevel) {
      const noise =
        profile.noiseAmplitude > 0
          ? (noisePrng.next() - 0.5) * profile.noiseAmplitude
          : 0;
      candidates.push({
        useHold,
        pieceType,
        targetRotation: placement.targetRotation,
        targetX: placement.targetX,
        actions: useHold ? ['HOLD', ...placement.actions] : placement.actions,
        score: placement.baseScore + noise,
      });
    }
  };

  // Option 1: current active piece
  evaluateOption(snapshot.activePiece.type, false, nextQueue[0] ?? null);

  // Option 2: hold piece (if enabled for this difficulty and hold is available)
  if (profile.allowHold && snapshot.canHold) {
    const swappedPiece = snapshot.holdPiece ?? nextQueue[0] ?? null;
    const lookaheadAfterHold = snapshot.holdPiece
      ? (nextQueue[0] ?? null)
      : (nextQueue[1] ?? null);
    if (swappedPiece !== null && swappedPiece !== snapshot.activePiece.type) {
      evaluateOption(swappedPiece, true, lookaheadAfterHold);
    }
  }

  if (candidates.length === 0) {
    return {
      useHold: false,
      pieceType: snapshot.activePiece.type,
      targetRotation: snapshot.activePiece.rotation,
      targetX: snapshot.activePiece.x,
      actions: ['HARD_DROP'],
      score: -99999,
    };
  }

  let best = candidates[0]!;
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i]!.score > best.score) {
      best = candidates[i]!;
    }
  }
  return best;
}

/**
 * Stateful tick-paced bot driver for headless tests and single-thread fallback.
 */
export class BotController {
  private readonly difficulty: BotDifficulty;
  private plannedActions: InputAction[] = [];
  private ticksUntilNextAction = 0;
  private stepIntervalTicks = 1;
  private lastPieceCount = -1;
  private decisionIndex = 0;

  public constructor(difficulty: BotDifficulty) {
    this.difficulty = difficulty;
  }

  public getDifficulty(): BotDifficulty {
    return this.difficulty;
  }

  public setPlan(actions: readonly InputAction[]): void {
    const profile = BOT_PROFILES[this.difficulty];
    this.plannedActions = [...actions];
    const count = Math.max(1, this.plannedActions.length);
    this.stepIntervalTicks = Math.max(
      1,
      Math.floor(profile.ticksPerPiece / count),
    );
    this.ticksUntilNextAction = this.stepIntervalTicks;
  }

  public needsPlan(piecesPlaced: number): boolean {
    return this.plannedActions.length === 0 && piecesPlaced !== this.lastPieceCount;
  }

  public markPlanned(piecesPlaced: number): void {
    this.lastPieceCount = piecesPlaced;
  }

  public nextTickActions(snapshot: EngineSnapshot): InputAction[] {
    if (snapshot.status !== 'PLAYING' || !snapshot.activePiece) {
      return [];
    }

    if (this.needsPlan(snapshot.piecesPlaced)) {
      const decision = findBestBotMove(
        snapshot,
        this.difficulty,
        this.decisionIndex++,
      );
      this.markPlanned(snapshot.piecesPlaced);
      if (decision) {
        this.setPlan(decision.actions);
      }
    }

    if (this.plannedActions.length === 0) {
      return [];
    }

    if (this.ticksUntilNextAction > 1) {
      this.ticksUntilNextAction -= 1;
      return [];
    }

    const next = this.plannedActions.shift()!;
    this.ticksUntilNextAction = this.stepIntervalTicks;
    return [next];
  }
}
