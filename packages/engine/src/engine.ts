import { SevenBag } from './bag.js';
import {
  cloneBoard,
  createEmptyBoard,
  clearFullLines,
  getGhostY,
  getHighestOccupiedRow,
  getPieceCells,
  hashBoard,
  insertGarbageRows,
  isBoardEmpty,
  isValidPosition,
  lockPieceOnBoard,
  removeBottomRows,
} from './board.js';
import {
  BLITZ_DURATION_TICKS,
  BOARD_WIDTH,
  LOCK_DELAY_TICKS,
  MAX_LOCK_RESETS,
  SPAWN_POSITIONS,
  SPRINT_TARGET_LINES,
  TICK_DURATION_MS,
  TICK_RATE,
  TOTAL_HEIGHT,
} from './constants.js';
import { GarbageManager } from './garbage.js';
import { getGravityPerTick } from './gravity.js';
import { Mulberry32 } from './prng.js';
import { detectTSpin, evaluatePlacement } from './scoring.js';
import { attemptRotation } from './srs.js';
import type {
  ActionCallout,
  ActivePiece,
  BoardGrid,
  EngineConfig,
  EngineEvent,
  EngineSnapshot,
  GameStatus,
  InputAction,
  PieceType,
  RotationDirection,
  TSpinType,
  TelemetryState,
} from './types.js';

const MAX_CALLOUTS = 8;
const MAX_ZEN_UNDO = 50;

export class GameEngine {
  private readonly config: EngineConfig;
  private readonly bagPrng: Mulberry32;
  private readonly bag: SevenBag;
  private readonly garbage: GarbageManager;

  private board: BoardGrid;
  private status: GameStatus = 'PLAYING';
  private tick = 0;
  private activePiece: ActivePiece | null = null;
  private holdPiece: PieceType | null = null;
  private canHold = true;

  private score = 0;
  private lines = 0;
  private level: number;
  private piecesPlaced = 0;
  private b2bStreak = -1;
  private combo = -1;
  private gravityAccumulator = 0;
  private softDropActive = false;
  private softDropFactor = 20;
  private softDropAccumulator = 0;

  private callouts: ActionCallout[] = [];
  private nextCalloutId = 1;
  private lastTSpin: TSpinType = 'NONE';
  private events: EngineEvent[] = [];
  private zenUndoStack: EngineSnapshot[] = [];

  public constructor(config: Partial<EngineConfig> & { readonly seed?: number } = {}) {
    const startLevel = Math.max(1, config.startLevel ?? 1);
    this.config = {
      mode: config.mode ?? 'MARATHON',
      seed: (config.seed ?? 1) >>> 0,
      startLevel,
      allow180: config.allow180 ?? true,
      zenGravityLevel: config.zenGravityLevel,
    };
    this.level = startLevel;
    this.bagPrng = new Mulberry32(this.config.seed);
    this.bag = new SevenBag(this.bagPrng);
    this.garbage = new GarbageManager(this.config.seed);
    this.board = createEmptyBoard();
    this.spawnNextPiece();
  }

  public getConfig(): EngineConfig {
    return { ...this.config };
  }

  public setSoftDropFactor(sdf: number): void {
    this.softDropFactor = Math.max(1, sdf);
  }

  public getBoard(): readonly (readonly (0 | PieceType | 'G')[])[] {
    return this.board;
  }

  public getActivePiece(): ActivePiece | null {
    return this.activePiece;
  }

  public getGhostPieceY(): number | null {
    if (!this.activePiece) return null;
    return getGhostY(this.board, this.activePiece);
  }

  public getStatus(): GameStatus {
    return this.status;
  }

  public getTick(): number {
    return this.tick;
  }

  public drainEvents(): EngineEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  public enqueueGarbage(lines: number): void {
    if (this.status !== 'PLAYING' || lines <= 0) return;
    this.garbage.enqueue(lines);
  }

  public stepTick(actions: readonly InputAction[] = []): void {
    if (this.status !== 'PLAYING') {
      return;
    }

    this.tick += 1;
    this.garbage.tick();

    for (const action of actions) {
      if (this.status !== 'PLAYING') break;
      this.applyAction(action);
    }

    if (this.status === 'PLAYING' && this.activePiece !== null) {
      this.applyGravityAndLock();
    }

    if (
      this.config.mode === 'BLITZ' &&
      this.status === 'PLAYING' &&
      this.tick >= BLITZ_DURATION_TICKS
    ) {
      this.status = 'COMPLETED';
      this.activePiece = null;
      this.events.push({
        type: 'GAME_OVER',
        tick: this.tick,
        status: 'COMPLETED',
      });
    }
  }

  public applyAction(action: InputAction): void {
    if (this.status !== 'PLAYING' || this.activePiece === null) {
      return;
    }

    switch (action) {
      case 'MOVE_LEFT':
        this.tryMoveHorizontal(-1);
        break;
      case 'MOVE_RIGHT':
        this.tryMoveHorizontal(1);
        break;
      case 'DAS_LEFT':
        this.snapHorizontal(-1);
        break;
      case 'DAS_RIGHT':
        this.snapHorizontal(1);
        break;
      case 'ROTATE_CW':
        this.tryRotate('CW');
        break;
      case 'ROTATE_CCW':
        this.tryRotate('CCW');
        break;
      case 'ROTATE_180':
        this.tryRotate('180');
        break;
      case 'SOFT_DROP_START':
        this.softDropActive = true;
        break;
      case 'SOFT_DROP_END':
        this.softDropActive = false;
        this.softDropAccumulator = 0;
        break;
      case 'SOFT_DROP_STEP':
        this.trySoftDropStep();
        break;
      case 'SONIC_DROP':
        this.sonicDrop();
        break;
      case 'HARD_DROP':
        this.hardDrop();
        break;
      case 'HOLD':
        this.tryHold();
        break;
    }
  }

  private tryMoveHorizontal(dx: -1 | 1): boolean {
    const piece = this.activePiece;
    if (!piece) return false;

    const nx = piece.x + dx;
    if (!isValidPosition(this.board, piece.type, nx, piece.y, piece.rotation)) {
      this.events.push({
        type: 'WALL_SLAM',
        tick: this.tick,
        direction: dx,
      });
      return false;
    }

    let nextPiece: ActivePiece = {
      ...piece,
      x: nx,
      wasLastMoveRotation: false,
    };
    nextPiece = this.applyExtendedLockReset(nextPiece);
    this.activePiece = nextPiece;
    this.events.push({
      type: 'PIECE_MOVED',
      tick: this.tick,
      dx,
      dy: 0,
    });
    return true;
  }

  private snapHorizontal(dx: -1 | 1): void {
    const piece = this.activePiece;
    if (!piece) return;

    let movedSteps = 0;
    let currentX = piece.x;
    while (isValidPosition(this.board, piece.type, currentX + dx, piece.y, piece.rotation)) {
      currentX += dx;
      movedSteps += 1;
    }

    if (movedSteps === 0) {
      this.events.push({
        type: 'WALL_SLAM',
        tick: this.tick,
        direction: dx,
      });
      return;
    }

    let nextPiece: ActivePiece = {
      ...piece,
      x: currentX,
      wasLastMoveRotation: false,
    };
    nextPiece = this.applyExtendedLockReset(nextPiece);
    this.activePiece = nextPiece;
    this.events.push({
      type: 'PIECE_MOVED',
      tick: this.tick,
      dx: dx * movedSteps,
      dy: 0,
    });
  }

  private tryRotate(direction: RotationDirection): boolean {
    const piece = this.activePiece;
    if (!piece) return false;

    const result = attemptRotation(this.board, piece, direction, this.config.allow180);
    if (!result.rotated) {
      return false;
    }

    let nextPiece = result.piece;
    if (nextPiece.y < nextPiece.lowestY) {
      nextPiece = {
        ...nextPiece,
        lowestY: nextPiece.y,
        lockTimerTicks: 0,
        lockResets: 0,
      };
    } else {
      nextPiece = this.applyExtendedLockReset(nextPiece);
    }

    this.activePiece = nextPiece;
    const tSpin = detectTSpin(
      this.board,
      nextPiece,
      nextPiece.wasLastMoveRotation,
      nextPiece.lastKickIndex,
    );
    this.events.push({
      type: 'PIECE_ROTATED',
      tick: this.tick,
      direction,
      kickIndex: result.kickIndex,
      tSpin,
    });
    return true;
  }

  private trySoftDropStep(): boolean {
    const piece = this.activePiece;
    if (!piece) return false;

    const ny = piece.y - 1;
    if (!isValidPosition(this.board, piece.type, piece.x, ny, piece.rotation)) {
      return false;
    }

    this.score += 1;
    this.activePiece = this.updateDescentState({
      ...piece,
      y: ny,
      wasLastMoveRotation: false,
    });
    this.events.push({
      type: 'PIECE_MOVED',
      tick: this.tick,
      dx: 0,
      dy: -1,
    });
    return true;
  }

  private sonicDrop(): void {
    const piece = this.activePiece;
    if (!piece) return;

    const ghostY = getGhostY(this.board, piece);
    const dropDistance = piece.y - ghostY;
    if (dropDistance <= 0) {
      return;
    }

    this.score += dropDistance;
    this.activePiece = this.updateDescentState({
      ...piece,
      y: ghostY,
      wasLastMoveRotation: false,
    });
    this.events.push({
      type: 'PIECE_MOVED',
      tick: this.tick,
      dx: 0,
      dy: -dropDistance,
    });
  }

  private hardDrop(): void {
    const piece = this.activePiece;
    if (!piece) return;

    if (this.config.mode === 'ZEN') {
      this.pushZenUndoSnapshot();
    }

    const ghostY = getGhostY(this.board, piece);
    const dropDistance = piece.y - ghostY;
    this.score += dropDistance * 2;

    const droppedPiece: ActivePiece = {
      ...piece,
      y: ghostY,
      lowestY: Math.min(piece.lowestY, ghostY),
      wasLastMoveRotation: dropDistance > 0 ? false : piece.wasLastMoveRotation,
    };
    this.activePiece = droppedPiece;

    const cells = getPieceCells(
      droppedPiece.type,
      droppedPiece.x,
      droppedPiece.y,
      droppedPiece.rotation,
    );
    this.events.push({
      type: 'HARD_DROP',
      tick: this.tick,
      piece: droppedPiece.type,
      dropDistance,
      cells,
    });

    this.lockActivePiece();
  }

  private tryHold(): boolean {
    if (!this.canHold || this.activePiece === null) {
      return false;
    }

    const currentType = this.activePiece.type;
    const previousHold = this.holdPiece;
    this.holdPiece = currentType;
    this.canHold = false;
    this.gravityAccumulator = 0;

    this.events.push({
      type: 'PIECE_HELD',
      tick: this.tick,
      heldPiece: currentType,
    });

    if (previousHold !== null) {
      this.spawnPiece(previousHold);
    } else {
      this.spawnNextPiece();
    }
    return true;
  }

  private applyGravityAndLock(): void {
    const piece = this.activePiece;
    if (!piece) return;

    const gravityLevel =
      this.config.mode === 'ZEN'
        ? (this.config.zenGravityLevel ?? this.config.startLevel)
        : this.level;

    const baseGravity = getGravityPerTick(gravityLevel);
    const effectiveGravity = this.softDropActive
      ? Number.isFinite(this.softDropFactor)
        ? Math.max(baseGravity * this.softDropFactor, this.softDropFactor / TICK_RATE)
        : 20
      : baseGravity;

    if (this.isPieceGrounded(piece)) {
      this.gravityAccumulator = 0;
      const nextLockTicks = piece.lockTimerTicks + 1;
      if (nextLockTicks >= LOCK_DELAY_TICKS) {
        if (this.config.mode === 'ZEN') {
          this.pushZenUndoSnapshot();
        }
        this.lockActivePiece();
      } else {
        this.activePiece = {
          ...piece,
          lockTimerTicks: nextLockTicks,
        };
      }
      return;
    }

    this.gravityAccumulator += effectiveGravity;
    let current = piece;

    while (this.gravityAccumulator >= 1) {
      if (!isValidPosition(this.board, current.type, current.x, current.y - 1, current.rotation)) {
        this.gravityAccumulator = 0;
        break;
      }

      this.gravityAccumulator -= 1;
      if (this.softDropActive) {
        this.score += 1;
      }
      current = this.updateDescentState({
        ...current,
        y: current.y - 1,
        wasLastMoveRotation: false,
      });
    }

    this.activePiece = current;
  }

  private isPieceGrounded(piece: ActivePiece): boolean {
    return !isValidPosition(this.board, piece.type, piece.x, piece.y - 1, piece.rotation);
  }

  private updateDescentState(piece: ActivePiece): ActivePiece {
    if (piece.y < piece.lowestY) {
      return {
        ...piece,
        lowestY: piece.y,
        lockTimerTicks: 0,
        lockResets: 0,
      };
    }
    return piece;
  }

  private applyExtendedLockReset(piece: ActivePiece): ActivePiece {
    const shouldReset = piece.lockTimerTicks > 0 || this.isPieceGrounded(piece);
    if (!shouldReset) {
      return piece;
    }
    if (piece.lockResets >= MAX_LOCK_RESETS) {
      return piece;
    }
    return {
      ...piece,
      lockTimerTicks: 0,
      lockResets: piece.lockResets + 1,
    };
  }

  private lockActivePiece(): void {
    const piece = this.activePiece;
    if (!piece) return;

    const tSpin = detectTSpin(
      this.board,
      piece,
      piece.wasLastMoveRotation,
      piece.lastKickIndex,
    );
    this.lastTSpin = tSpin;

    const lockedCells = lockPieceOnBoard(this.board, piece);
    this.piecesPlaced += 1;
    this.activePiece = null;
    this.gravityAccumulator = 0;

    this.events.push({
      type: 'PIECE_LOCKED',
      tick: this.tick,
      piece: piece.type,
      cells: lockedCells,
    });

    const clearedRows = clearFullLines(this.board);
    const linesCleared = clearedRows.length;
    const isAllClear = linesCleared > 0 && isBoardEmpty(this.board);

    const placement = evaluatePlacement({
      linesCleared,
      tSpin,
      isAllClear,
      level: this.level,
      prevB2bStreak: this.b2bStreak,
      prevCombo: this.combo,
    });

    this.score += placement.points;
    this.lines += linesCleared;
    this.b2bStreak = placement.nextB2bStreak;
    this.combo = placement.nextCombo;

    if (placement.label !== null) {
      this.callouts.unshift({
        id: this.nextCalloutId++,
        tick: this.tick,
        label: placement.label,
        subLabel: placement.subLabel,
        points: placement.points,
        isDifficult: placement.isDifficult,
        isAllClear,
      });
      if (this.callouts.length > MAX_CALLOUTS) {
        this.callouts.length = MAX_CALLOUTS;
      }
    }

    if (this.config.mode === 'MARATHON' || this.config.mode === 'BLITZ') {
      const nextLevel = Math.max(
        this.config.startLevel,
        Math.floor(this.lines / 10) + 1,
      );
      if (nextLevel > this.level) {
        this.level = nextLevel;
        this.events.push({
          type: 'LEVEL_UP',
          tick: this.tick,
          level: this.level,
        });
      }
    }

    if (linesCleared > 0) {
      let sentAttack = placement.attack;
      if (placement.attack > 0) {
        const cancelResult = this.garbage.cancelOrAttack(placement.attack);
        if (cancelResult.cancelled > 0) {
          this.events.push({
            type: 'GARBAGE_CANCELLED',
            tick: this.tick,
            cancelled: cancelResult.cancelled,
          });
        }
        sentAttack = cancelResult.overflowAttack;
        if (sentAttack > 0) {
          this.events.push({
            type: 'ATTACK_SENT',
            tick: this.tick,
            lines: sentAttack,
          });
        }
      }

      this.events.push({
        type: 'LINES_CLEARED',
        tick: this.tick,
        rows: clearedRows,
        count: linesCleared,
        tSpin,
        b2bStreak: this.b2bStreak,
        combo: this.combo,
        isAllClear,
        points: placement.points,
        attack: sentAttack,
      });
    } else {
      const readyBatches = this.garbage.popReadyBatches();
      for (const batch of readyBatches) {
        const overflowed = insertGarbageRows(
          this.board,
          batch.lines,
          batch.holeColumn,
        );
        this.events.push({
          type: 'GARBAGE_RECEIVED',
          tick: this.tick,
          lines: batch.lines,
          holeColumn: batch.holeColumn,
        });
        if (overflowed && this.config.mode !== 'ZEN') {
          this.triggerTopOut();
          return;
        }
      }
    }

    if (this.config.mode === 'SPRINT' && this.lines >= SPRINT_TARGET_LINES) {
      this.status = 'COMPLETED';
      this.activePiece = null;
      this.events.push({
        type: 'GAME_OVER',
        tick: this.tick,
        status: 'COMPLETED',
      });
      return;
    }

    this.canHold = true;
    this.spawnNextPiece();
  }

  private spawnNextPiece(): void {
    const nextType = this.bag.next();
    this.spawnPiece(nextType);
  }

  private spawnPiece(type: PieceType): void {
    const [spawnX, spawnY] = SPAWN_POSITIONS[type];

    if (!isValidPosition(this.board, type, spawnX, spawnY, '0')) {
      if (this.config.mode === 'ZEN') {
        const highest = getHighestOccupiedRow(this.board);
        const rowsToClear = Math.max(4, highest - 14);
        removeBottomRows(this.board, Math.min(TOTAL_HEIGHT, rowsToClear));
        if (!isValidPosition(this.board, type, spawnX, spawnY, '0')) {
          this.board = createEmptyBoard();
        }
      } else {
        this.triggerTopOut();
        return;
      }
    }

    this.activePiece = {
      type,
      x: spawnX,
      y: spawnY,
      rotation: '0',
      lowestY: spawnY,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    };
    this.gravityAccumulator = 0;
  }

  private triggerTopOut(): void {
    this.status = 'TOP_OUT';
    this.activePiece = null;
    this.events.push({
      type: 'GAME_OVER',
      tick: this.tick,
      status: 'TOP_OUT',
    });
  }

  private pushZenUndoSnapshot(): void {
    this.zenUndoStack.push(this.getSnapshot());
    if (this.zenUndoStack.length > MAX_ZEN_UNDO) {
      this.zenUndoStack.shift();
    }
  }

  public canUndo(): boolean {
    return this.config.mode === 'ZEN' && this.zenUndoStack.length > 0;
  }

  public undo(): boolean {
    if (!this.canUndo()) {
      return false;
    }
    const snapshot = this.zenUndoStack.pop()!;
    this.restoreSnapshot(snapshot);
    return true;
  }

  public getTelemetry(): TelemetryState {
    const elapsedMs = this.tick * TICK_DURATION_MS;
    const elapsedSeconds = this.tick / TICK_RATE;
    const pps = elapsedSeconds > 0 ? this.piecesPlaced / elapsedSeconds : 0;

    return {
      mode: this.config.mode,
      status: this.status,
      tick: this.tick,
      elapsedMs,
      score: this.score,
      lines: this.lines,
      level: this.level,
      piecesPlaced: this.piecesPlaced,
      pps,
      b2bStreak: this.b2bStreak,
      combo: this.combo,
      holdPiece: this.holdPiece,
      canHold: this.canHold,
      nextQueue: this.bag.peek(5),
      pendingGarbageTotal: this.garbage.getTotalPendingLines(),
      pendingGarbagePackets: this.garbage.getQueue().map((packet) => ({ ...packet })),
      callouts: this.callouts.map((c) => ({ ...c })),
      lastTSpin: this.lastTSpin,
    };
  }

  public getSnapshot(): EngineSnapshot {
    return {
      config: { ...this.config },
      status: this.status,
      tick: this.tick,
      board: cloneBoard(this.board),
      activePiece: this.activePiece ? { ...this.activePiece } : null,
      holdPiece: this.holdPiece,
      canHold: this.canHold,
      bagState: this.bag.getSnapshot(),
      garbageState: this.garbage.getSnapshot(),
      score: this.score,
      lines: this.lines,
      level: this.level,
      piecesPlaced: this.piecesPlaced,
      b2bStreak: this.b2bStreak,
      combo: this.combo,
      gravityAccumulator: this.gravityAccumulator,
      softDropActive: this.softDropActive,
      softDropAccumulator: this.softDropAccumulator,
      callouts: this.callouts.map((c) => ({ ...c })),
      nextCalloutId: this.nextCalloutId,
      lastTSpin: this.lastTSpin,
    };
  }

  public restoreSnapshot(snapshot: EngineSnapshot): void {
    this.status = snapshot.status;
    this.tick = snapshot.tick;
    this.board = cloneBoard(snapshot.board);
    this.activePiece = snapshot.activePiece ? { ...snapshot.activePiece } : null;
    this.holdPiece = snapshot.holdPiece;
    this.canHold = snapshot.canHold;
    this.bag.restoreSnapshot(snapshot.bagState);
    this.garbage.restoreSnapshot(snapshot.garbageState);
    this.score = snapshot.score;
    this.lines = snapshot.lines;
    this.level = snapshot.level;
    this.piecesPlaced = snapshot.piecesPlaced;
    this.b2bStreak = snapshot.b2bStreak;
    this.combo = snapshot.combo;
    this.gravityAccumulator = snapshot.gravityAccumulator;
    this.softDropActive = snapshot.softDropActive;
    this.softDropAccumulator = snapshot.softDropAccumulator;
    this.callouts = snapshot.callouts.map((c) => ({ ...c }));
    this.nextCalloutId = snapshot.nextCalloutId;
    this.lastTSpin = snapshot.lastTSpin;
  }

  /**
   * Computes a deterministic 32-bit FNV-1a state fingerprint across board, piece,
   * PRNG states, and telemetry for server-side replay verification.
   */
  public getStateHash(): number {
    let hash = 0x811c9dc5;
    const mix = (val: number): void => {
      hash ^= val >>> 0;
      hash = Math.imul(hash, 0x01000193);
    };
    const mixStr = (str: string): void => {
      for (let i = 0; i < str.length; i++) {
        mix(str.charCodeAt(i));
      }
    };

    mix(hashBoard(this.board));
    mix(this.tick);
    mix(this.score);
    mix(this.lines);
    mix(this.level);
    mix(this.piecesPlaced);
    mix(this.b2bStreak + 10);
    mix(this.combo + 10);
    mix(this.canHold ? 1 : 0);
    mixStr(this.status);
    mixStr(this.holdPiece ?? 'NONE');
    if (this.activePiece) {
      mixStr(this.activePiece.type);
      mix(this.activePiece.x + 100);
      mix(this.activePiece.y + 100);
      mixStr(this.activePiece.rotation);
      mix(this.activePiece.lockTimerTicks);
      mix(this.activePiece.lockResets);
    } else {
      mix(0xffffffff);
    }
    mix(this.bag.getSnapshot().prngState);
    mix(this.garbage.getSnapshot().prngState);

    return hash >>> 0;
  }

  /**
   * Test helper: directly set a board cell (used in deterministic unit tests).
   */
  public setCellForTest(x: number, y: number, value: 0 | PieceType | 'G'): void {
    if (x < 0 || x >= BOARD_WIDTH || y < 0 || y >= TOTAL_HEIGHT) {
      throw new RangeError(`Cell (${x}, ${y}) out of bounds`);
    }
    this.board[y]![x] = value;
  }

  /**
   * Test helper: override active piece position/type/rotation for deterministic SRS & T-Spin tests.
   */
  public setActivePieceForTest(piece: ActivePiece): void {
    this.activePiece = { ...piece };
  }
}
