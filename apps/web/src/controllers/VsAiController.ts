import {
  BOT_PROFILES,
  BotController,
  GameEngine,
  InputController,
  TICK_DURATION_MS,
  findBestBotMove,
  type BotDifficulty,
  type EngineEvent,
  type InputAction,
  type TelemetryState,
} from '@tetrax/engine';
import { sharedSynth } from '@/audio/ProceduralSynth';
import { generateCryptoSeed } from '@/lib/formatters';
import { BoardCanvasRenderer } from '@/renderer/BoardCanvasRenderer';
import type { UserSettings } from '@/store/settingsStore';
import type { BotWorkerRequest, BotWorkerResponse } from '@/workers/bot.worker';

export interface VsAiMatchState {
  readonly player: TelemetryState;
  readonly bot: TelemetryState;
  readonly winner: 'PLAYER' | 'BOT' | null;
  readonly difficulty: BotDifficulty;
}

export interface VsAiCallbacks {
  readonly onState: (state: VsAiMatchState) => void;
  readonly getSettings: () => UserSettings;
  readonly isInputBlocked: () => boolean;
}

/**
 * Coordinates split-screen 1v1 battle against the Web Worker heuristic bot
 * with synchronized 7-bag PRNG seed and live bidirectional garbage combat.
 */
export class VsAiController {
  private readonly playerRenderer: BoardCanvasRenderer;
  private readonly botRenderer: BoardCanvasRenderer;
  private readonly callbacks: VsAiCallbacks;
  private readonly input: InputController;

  private difficulty: BotDifficulty;
  private playerEngine: GameEngine;
  private botEngine: GameEngine;
  private botController: BotController;
  private worker: Worker | null = null;
  private workerRequestId = 0;
  private awaitingWorkerPiece: number | null = null;
  private botPendingActions: InputAction[] = [];
  private botTickCounter = 0;
  private botStepInterval = 1;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private simAccumulatorMs = 0;
  private hudSyncAccMs = 0;
  private pendingPlayerActions: InputAction[] = [];
  private winner: 'PLAYER' | 'BOT' | null = null;

  public constructor(
    playerCanvas: HTMLCanvasElement,
    botCanvas: HTMLCanvasElement,
    difficulty: BotDifficulty,
    callbacks: VsAiCallbacks,
  ) {
    this.playerRenderer = new BoardCanvasRenderer(playerCanvas);
    this.botRenderer = new BoardCanvasRenderer(botCanvas);
    this.difficulty = difficulty;
    this.callbacks = callbacks;

    const settings = callbacks.getSettings();
    this.input = new InputController({
      dasMs: settings.dasMs,
      arrMs: settings.arrMs,
      sdf: settings.sonicDrop ? Infinity : settings.sdf,
    });

    const seed = generateCryptoSeed();
    this.playerEngine = new GameEngine({
      mode: 'VS',
      seed,
      startLevel: 1,
      allow180: settings.allow180,
    });
    this.botEngine = new GameEngine({
      mode: 'VS',
      seed,
      startLevel: 1,
      allow180: true,
    });
    this.botController = new BotController(difficulty);
    this.initWorker();
    this.applySettings(settings);
    this.emitState();
  }

  private initWorker(): void {
    if (typeof Worker === 'undefined') return;
    try {
      const worker = new Worker(
        new URL('../workers/bot.worker.ts', import.meta.url),
        { type: 'module' },
      );
      worker.onmessage = (event: MessageEvent<BotWorkerResponse>): void => {
        if (event.data.requestId !== this.workerRequestId) return;
        this.awaitingWorkerPiece = null;
        this.botPendingActions = [...event.data.actions];
        const profile = BOT_PROFILES[this.difficulty];
        const count = Math.max(1, this.botPendingActions.length);
        this.botStepInterval = Math.max(1, Math.floor(profile.ticksPerPiece / count));
        this.botTickCounter = this.botStepInterval;
      };
      this.worker = worker;
    } catch {
      this.worker = null;
    }
  }

  public getInputController(): InputController {
    return this.input;
  }

  public resize(width: number, height: number, dpr: number): void {
    this.playerRenderer.resize(width, height, dpr);
    this.botRenderer.resize(width, height, dpr);
  }

  public applySettings(settings: UserSettings): void {
    const sdf = settings.sonicDrop ? Infinity : settings.sdf;
    this.input.setConfig({
      dasMs: settings.dasMs,
      arrMs: settings.arrMs,
      sdf,
    });
    this.playerEngine.setSoftDropFactor(sdf);
    sharedSynth.configure(settings.soundEnabled, settings.masterVolume);
  }

  public restart(nextDifficulty?: BotDifficulty): void {
    if (nextDifficulty) {
      this.difficulty = nextDifficulty;
    }
    const settings = this.callbacks.getSettings();
    const seed = generateCryptoSeed();

    this.input.reset();
    this.pendingPlayerActions = [];
    this.playerRenderer.clearEffects();
    this.botRenderer.clearEffects();

    this.playerEngine = new GameEngine({
      mode: 'VS',
      seed,
      startLevel: 1,
      allow180: settings.allow180,
    });
    this.botEngine = new GameEngine({
      mode: 'VS',
      seed,
      startLevel: 1,
      allow180: true,
    });
    this.botController = new BotController(this.difficulty);
    this.workerRequestId += 1;
    this.awaitingWorkerPiece = null;
    this.botPendingActions = [];
    this.winner = null;
    this.simAccumulatorMs = 0;
    this.hudSyncAccMs = 0;

    this.applySettings(settings);
    this.emitState();
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const loop = (now: number): void => {
      const dtMs = Math.min(50, Math.max(0, now - this.lastFrameMs));
      this.lastFrameMs = now;
      this.tickFrame(dtMs);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input.reset();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  private requestBotPlanIfNeeded(): void {
    if (this.botEngine.getStatus() !== 'PLAYING') return;
    const piecesPlaced = this.botEngine.getTelemetry().piecesPlaced;
    if (
      this.botPendingActions.length > 0 ||
      this.awaitingWorkerPiece === piecesPlaced
    ) {
      return;
    }

    const snapshot = this.botEngine.getSnapshot();
    const noiseSeed = this.workerRequestId + 1;

    if (this.worker) {
      this.awaitingWorkerPiece = piecesPlaced;
      this.workerRequestId += 1;
      const msg: BotWorkerRequest = {
        requestId: this.workerRequestId,
        snapshot,
        difficulty: this.difficulty,
        noiseSeed,
      };
      this.worker.postMessage(msg);
    } else {
      const decision = findBestBotMove(snapshot, this.difficulty, noiseSeed);
      this.botPendingActions = decision ? [...decision.actions] : ['HARD_DROP'];
      const profile = BOT_PROFILES[this.difficulty];
      const count = Math.max(1, this.botPendingActions.length);
      this.botStepInterval = Math.max(1, Math.floor(profile.ticksPerPiece / count));
      this.botTickCounter = this.botStepInterval;
    }
  }

  private popBotActionsForTick(): InputAction[] {
    if (this.worker === null && this.botPendingActions.length === 0) {
      return this.botController.nextTickActions(this.botEngine.getSnapshot());
    }
    if (this.botPendingActions.length === 0) {
      return [];
    }
    if (this.botTickCounter > 1) {
      this.botTickCounter -= 1;
      return [];
    }
    const action = this.botPendingActions.shift()!;
    this.botTickCounter = this.botStepInterval;
    return [action];
  }

  private tickFrame(dtMs: number): void {
    const settings = this.callbacks.getSettings();
    const paused = this.callbacks.isInputBlocked();

    if (!paused && this.winner === null) {
      const subActions = this.input.update(dtMs);
      if (subActions.length > 0) {
        this.pendingPlayerActions.push(...subActions);
      }

      this.simAccumulatorMs += dtMs;
      while (this.simAccumulatorMs >= TICK_DURATION_MS && this.winner === null) {
        this.simAccumulatorMs -= TICK_DURATION_MS;

        this.requestBotPlanIfNeeded();

        const pActions = this.pendingPlayerActions;
        this.pendingPlayerActions = [];
        this.playerEngine.stepTick(pActions);

        const bActions = this.popBotActionsForTick();
        this.botEngine.stepTick(bActions);

        const playerEvents = this.playerEngine.drainEvents();
        const botEvents = this.botEngine.drainEvents();

        this.handleEngineEvents(
          playerEvents,
          this.playerRenderer,
          this.botEngine,
          settings,
          true,
        );
        this.handleEngineEvents(
          botEvents,
          this.botRenderer,
          this.playerEngine,
          settings,
          false,
        );

        if (this.playerEngine.getStatus() === 'TOP_OUT') {
          this.winner = 'BOT';
          sharedSynth.playGameOver(false);
          this.emitState();
        } else if (this.botEngine.getStatus() === 'TOP_OUT') {
          this.winner = 'PLAYER';
          sharedSynth.playGameOver(true);
          this.emitState();
        }
      }
    } else if (paused) {
      this.input.reset();
      this.pendingPlayerActions = [];
    }

    this.playerRenderer.stepEffects(dtMs);
    this.botRenderer.stepEffects(dtMs);

    this.playerRenderer.render({
      board: this.playerEngine.getBoard(),
      activePiece: this.playerEngine.getActivePiece(),
      ghostY: this.playerEngine.getGhostPieceY(),
      colorblindMode: settings.colorblindMode,
      boardNudgeEnabled: settings.boardNudge,
      particlesEnabled: settings.particles,
    });

    this.botRenderer.render({
      board: this.botEngine.getBoard(),
      activePiece: this.botEngine.getActivePiece(),
      ghostY: this.botEngine.getGhostPieceY(),
      colorblindMode: settings.colorblindMode,
      boardNudgeEnabled: settings.boardNudge,
      particlesEnabled: settings.particles,
    });

    this.hudSyncAccMs += dtMs;
    if (this.hudSyncAccMs >= 66) {
      this.hudSyncAccMs = 0;
      this.emitState();
    }
  }

  private handleEngineEvents(
    events: readonly EngineEvent[],
    renderer: BoardCanvasRenderer,
    opponentEngine: GameEngine,
    settings: UserSettings,
    isPlayer: boolean,
  ): void {
    if (events.length === 0) return;

    if (isPlayer) {
      sharedSynth.processEngineEvents(
        events.filter((e) => e.type !== 'GAME_OVER'),
      );
    }

    let hudDirty = false;
    for (const ev of events) {
      switch (ev.type) {
        case 'WALL_SLAM':
          if (settings.boardNudge) renderer.triggerNudge(ev.direction * 3, 0);
          break;
        case 'HARD_DROP':
          renderer.emitHardDropTrail(ev.cells, ev.piece, settings.colorblindMode);
          if (settings.boardNudge) renderer.triggerNudge(0, 3);
          hudDirty = true;
          break;
        case 'LINES_CLEARED':
          renderer.emitLineClear(ev.rows, settings.colorblindMode, settings.particles);
          if (settings.boardNudge && ev.count >= 2) renderer.triggerNudge(0, 2.5);
          hudDirty = true;
          break;
        case 'ATTACK_SENT':
          opponentEngine.enqueueGarbage(ev.lines);
          hudDirty = true;
          break;
        case 'PIECE_HELD':
        case 'PIECE_LOCKED':
        case 'GARBAGE_RECEIVED':
          hudDirty = true;
          break;
        default:
          break;
      }
    }

    if (hudDirty && this.winner === null) {
      this.emitState();
    }
  }

  private emitState(): void {
    this.callbacks.onState({
      player: this.playerEngine.getTelemetry(),
      bot: this.botEngine.getTelemetry(),
      winner: this.winner,
      difficulty: this.difficulty,
    });
  }
}
