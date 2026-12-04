import {
  GameEngine,
  InputController,
  ReplayRecorder,
  TICK_DURATION_MS,
  type EngineConfig,
  type EngineEvent,
  type ReplayData,
  type TelemetryState,
} from '@tetrax/engine';
import { sharedSynth } from '@/audio/ProceduralSynth';
import { generateCryptoSeed } from '@/lib/formatters';
import { BoardCanvasRenderer } from '@/renderer/BoardCanvasRenderer';
import type { SoloMode } from '@/store/hudStore';
import type { UserSettings } from '@/store/settingsStore';

export interface SoloControllerCallbacks {
  readonly onTelemetry: (telemetry: TelemetryState) => void;
  readonly onGameOver: (telemetry: TelemetryState, replay: ReplayData) => void;
  readonly getSettings: () => UserSettings;
  readonly isInputBlocked: () => boolean;
}

/**
 * Imperative 60-144Hz+ game loop controller driving @tetrax/engine at deterministic 60Hz,
 * sub-frame DAS/ARR InputController updates, BoardCanvasRenderer effects, and ProceduralSynth.
 * Zero 60fps state ever touches React useState.
 */
export class SoloGameController {
  private readonly renderer: BoardCanvasRenderer;
  private readonly callbacks: SoloControllerCallbacks;
  private readonly input: InputController;

  private mode: SoloMode;
  private engine: GameEngine;
  private recorder: ReplayRecorder;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private simAccumulatorMs = 0;
  private hudSyncAccumulatorMs = 0;
  private finishedEmitted = false;
  private pendingTickActions: ReturnType<InputController['update']> = [];

  public constructor(
    canvas: HTMLCanvasElement,
    mode: SoloMode,
    callbacks: SoloControllerCallbacks,
  ) {
    this.renderer = new BoardCanvasRenderer(canvas);
    this.mode = mode;
    this.callbacks = callbacks;

    const settings = callbacks.getSettings();
    this.input = new InputController({
      dasMs: settings.dasMs,
      arrMs: settings.arrMs,
      sdf: settings.sonicDrop ? Infinity : settings.sdf,
    });

    const config = this.buildConfig(mode, settings);
    this.engine = new GameEngine(config);
    this.recorder = new ReplayRecorder(config);
    this.applySettings(settings);
    this.callbacks.onTelemetry(this.engine.getTelemetry());
  }

  private buildConfig(mode: SoloMode, settings: UserSettings): EngineConfig {
    return {
      mode,
      seed: generateCryptoSeed(),
      startLevel: 1,
      allow180: settings.allow180,
      zenGravityLevel: settings.zenGravityLevel,
    };
  }

  public getInputController(): InputController {
    return this.input;
  }

  public resize(width: number, height: number, dpr: number): void {
    this.renderer.resize(width, height, dpr);
  }

  public applySettings(settings: UserSettings): void {
    const effectiveSdf = settings.sonicDrop ? Infinity : settings.sdf;
    this.input.setConfig({
      dasMs: settings.dasMs,
      arrMs: settings.arrMs,
      sdf: effectiveSdf,
    });
    this.engine.setSoftDropFactor(effectiveSdf);
    sharedSynth.configure(settings.soundEnabled, settings.masterVolume);
  }

  public restart(nextMode?: SoloMode): void {
    if (nextMode) {
      this.mode = nextMode;
    }
    const settings = this.callbacks.getSettings();
    const config = this.buildConfig(this.mode, settings);

    this.input.reset();
    this.renderer.clearEffects();
    this.engine = new GameEngine(config);
    this.recorder = new ReplayRecorder(config);
    this.simAccumulatorMs = 0;
    this.hudSyncAccumulatorMs = 0;
    this.finishedEmitted = false;
    this.pendingTickActions = [];

    this.applySettings(settings);
    this.callbacks.onTelemetry(this.engine.getTelemetry());
  }

  public undoZen(): void {
    if (this.mode !== 'ZEN') return;
    if (this.engine.undo()) {
      this.callbacks.onTelemetry(this.engine.getTelemetry());
    }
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
  }

  private tickFrame(dtMs: number): void {
    const settings = this.callbacks.getSettings();
    const paused = this.callbacks.isInputBlocked();

    if (!paused && this.engine.getStatus() === 'PLAYING') {
      const subFrameActions = this.input.update(dtMs);
      if (subFrameActions.length > 0) {
        this.pendingTickActions.push(...subFrameActions);
      }

      this.simAccumulatorMs += dtMs;
      while (
        this.simAccumulatorMs >= TICK_DURATION_MS &&
        this.engine.getStatus() === 'PLAYING'
      ) {
        this.simAccumulatorMs -= TICK_DURATION_MS;
        const actionsForTick = this.pendingTickActions;
        this.pendingTickActions = [];
        const targetTick = this.engine.getTick() + 1;
        if (actionsForTick.length > 0) {
          this.recorder.recordActions(targetTick, actionsForTick);
        }
        this.engine.stepTick(actionsForTick);
        this.processEvents(this.engine.drainEvents(), settings, actionsForTick.length > 0);
      }
    } else if (paused) {
      this.input.reset();
      this.pendingTickActions = [];
    }

    this.renderer.stepEffects(dtMs);
    this.renderer.render({
      board: this.engine.getBoard(),
      activePiece: this.engine.getActivePiece(),
      ghostY: this.engine.getGhostPieceY(),
      colorblindMode: settings.colorblindMode,
      boardNudgeEnabled: settings.boardNudge,
      particlesEnabled: settings.particles,
    });

    this.hudSyncAccumulatorMs += dtMs;
    if (this.hudSyncAccumulatorMs >= 66) {
      this.hudSyncAccumulatorMs = 0;
      this.callbacks.onTelemetry(this.engine.getTelemetry());
    }
  }

  private processEvents(
    events: readonly EngineEvent[],
    settings: UserSettings,
    fromImmediateAction: boolean,
  ): void {
    if (events.length === 0) return;

    sharedSynth.processEngineEvents(events);

    let discreteHudUpdate = false;
    for (const ev of events) {
      switch (ev.type) {
        case 'WALL_SLAM':
          if (settings.boardNudge) {
            this.renderer.triggerNudge(ev.direction * 3, 0);
          }
          break;
        case 'HARD_DROP':
          this.renderer.emitHardDropTrail(
            ev.cells,
            ev.piece,
            settings.colorblindMode,
          );
          if (settings.boardNudge) {
            this.renderer.triggerNudge(0, 3);
          }
          discreteHudUpdate = true;
          break;
        case 'PIECE_LOCKED':
        case 'PIECE_HELD':
        case 'LEVEL_UP':
          discreteHudUpdate = true;
          break;
        case 'LINES_CLEARED':
          this.renderer.emitLineClear(
            ev.rows,
            settings.colorblindMode,
            settings.particles,
          );
          if (settings.boardNudge && ev.count >= 2) {
            this.renderer.triggerNudge(0, 2.5);
          }
          discreteHudUpdate = true;
          break;
        case 'GAME_OVER':
          discreteHudUpdate = true;
          if (!this.finishedEmitted) {
            this.finishedEmitted = true;
            const telemetry = this.engine.getTelemetry();
            this.callbacks.onTelemetry(telemetry);
            this.callbacks.onGameOver(telemetry, this.recorder.export(this.engine));
          }
          break;
        default:
          if (fromImmediateAction) {
            discreteHudUpdate = true;
          }
          break;
      }
    }

    if (discreteHudUpdate && !this.finishedEmitted) {
      this.callbacks.onTelemetry(this.engine.getTelemetry());
    }
  }
}
