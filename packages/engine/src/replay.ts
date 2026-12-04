import { TICK_DURATION_MS } from './constants.js';
import { GameEngine } from './engine.js';
import type {
  EngineConfig,
  InputAction,
  ReplayData,
  ReplayFinalStats,
  ReplayFrameEvent,
  ReplayVerificationResult,
} from './types.js';

export class ReplayRecorder {
  private readonly config: EngineConfig;
  private readonly events: ReplayFrameEvent[] = [];

  public constructor(config: EngineConfig) {
    this.config = { ...config };
  }

  public recordActions(tick: number, actions: readonly InputAction[]): void {
    for (const action of actions) {
      this.events.push({
        tick,
        type: 'ACTION',
        action,
      });
    }
  }

  public recordGarbage(tick: number, lines: number): void {
    if (lines <= 0) return;
    this.events.push({
      tick,
      type: 'GARBAGE',
      lines,
    });
  }

  public export(engine: GameEngine): ReplayData {
    const telemetry = engine.getTelemetry();
    return {
      version: 1,
      config: { ...this.config },
      events: this.events.map((e) => ({ ...e })),
      finalStats: {
        ticks: telemetry.tick,
        score: telemetry.score,
        lines: telemetry.lines,
        level: telemetry.level,
        piecesPlaced: telemetry.piecesPlaced,
        status: telemetry.status,
        stateHash: engine.getStateHash(),
      },
    };
  }
}

/**
 * Deterministic replay playback controller supporting fixed-step ticks,
 * 0.5x / 1x / 2x speed delta updates, and instant tick seeking.
 */
export class ReplayPlayer {
  private readonly replay: ReplayData;
  private engine: GameEngine;
  private eventCursor = 0;
  private accumulatorMs = 0;

  public constructor(replay: ReplayData) {
    this.replay = replay;
    this.engine = new GameEngine(replay.config);
  }

  public getEngine(): GameEngine {
    return this.engine;
  }

  public isFinished(): boolean {
    return (
      this.engine.getTick() >= this.replay.finalStats.ticks ||
      this.engine.getStatus() !== 'PLAYING'
    );
  }

  public reset(): void {
    this.engine = new GameEngine(this.replay.config);
    this.eventCursor = 0;
    this.accumulatorMs = 0;
  }

  public stepOneTick(): boolean {
    if (this.engine.getTick() >= this.replay.finalStats.ticks) {
      return false;
    }

    const nextTick = this.engine.getTick() + 1;
    const actions: InputAction[] = [];

    while (this.eventCursor < this.replay.events.length) {
      const event = this.replay.events[this.eventCursor]!;
      if (event.tick > nextTick) {
        break;
      }
      if (event.tick === nextTick) {
        if (event.type === 'ACTION') {
          actions.push(event.action);
        } else if (event.type === 'GARBAGE') {
          this.engine.enqueueGarbage(event.lines);
        }
      }
      this.eventCursor += 1;
    }

    this.engine.stepTick(actions);
    return true;
  }

  public stepTicks(count: number): void {
    for (let i = 0; i < count; i++) {
      if (!this.stepOneTick()) {
        break;
      }
    }
  }

  public updateByDeltaMs(dtMs: number, speedMultiplier = 1): number {
    if (dtMs <= 0 || speedMultiplier <= 0) return 0;
    this.accumulatorMs += dtMs * speedMultiplier;
    let steps = 0;
    while (this.accumulatorMs >= TICK_DURATION_MS) {
      this.accumulatorMs -= TICK_DURATION_MS;
      if (!this.stepOneTick()) {
        this.accumulatorMs = 0;
        break;
      }
      steps += 1;
    }
    return steps;
  }

  public seekToTick(targetTick: number): void {
    const clampedTarget = Math.max(0, Math.min(targetTick, this.replay.finalStats.ticks));
    if (clampedTarget < this.engine.getTick()) {
      this.reset();
    }
    while (this.engine.getTick() < clampedTarget) {
      if (!this.stepOneTick()) break;
    }
  }

  public runToEnd(): void {
    this.seekToTick(this.replay.finalStats.ticks);
  }
}

export function verifyReplay(replay: ReplayData): ReplayVerificationResult {
  if (replay.version !== 1) {
    return {
      valid: false,
      reason: `Unsupported replay version: ${String(replay.version)}`,
      computed: {
        ticks: 0,
        score: 0,
        lines: 0,
        level: replay.config.startLevel,
        piecesPlaced: 0,
        status: 'PLAYING',
        stateHash: 0,
      },
    };
  }

  for (let i = 0; i < replay.events.length; i++) {
    const ev = replay.events[i]!;
    if (ev.tick < 1 || ev.tick > replay.finalStats.ticks) {
      return {
        valid: false,
        reason: `Event at index ${i} has out-of-range tick ${ev.tick}`,
        computed: {
          ticks: 0,
          score: 0,
          lines: 0,
          level: replay.config.startLevel,
          piecesPlaced: 0,
          status: 'PLAYING',
          stateHash: 0,
        },
      };
    }
    if (i > 0 && ev.tick < replay.events[i - 1]!.tick) {
      return {
        valid: false,
        reason: `Replay events are not monotonically ordered at index ${i}`,
        computed: {
          ticks: 0,
          score: 0,
          lines: 0,
          level: replay.config.startLevel,
          piecesPlaced: 0,
          status: 'PLAYING',
          stateHash: 0,
        },
      };
    }
  }

  const player = new ReplayPlayer(replay);
  player.runToEnd();
  const engine = player.getEngine();
  const telemetry = engine.getTelemetry();

  const computed: ReplayFinalStats = {
    ticks: telemetry.tick,
    score: telemetry.score,
    lines: telemetry.lines,
    level: telemetry.level,
    piecesPlaced: telemetry.piecesPlaced,
    status: telemetry.status,
    stateHash: engine.getStateHash(),
  };

  const expected = replay.finalStats;
  if (computed.ticks !== expected.ticks) {
    return { valid: false, reason: `Tick mismatch: expected ${expected.ticks}, got ${computed.ticks}`, computed };
  }
  if (computed.score !== expected.score) {
    return { valid: false, reason: `Score mismatch: expected ${expected.score}, got ${computed.score}`, computed };
  }
  if (computed.lines !== expected.lines) {
    return { valid: false, reason: `Lines mismatch: expected ${expected.lines}, got ${computed.lines}`, computed };
  }
  if (computed.level !== expected.level) {
    return { valid: false, reason: `Level mismatch: expected ${expected.level}, got ${computed.level}`, computed };
  }
  if (computed.piecesPlaced !== expected.piecesPlaced) {
    return { valid: false, reason: `Pieces mismatch: expected ${expected.piecesPlaced}, got ${computed.piecesPlaced}`, computed };
  }
  if (computed.status !== expected.status) {
    return { valid: false, reason: `Status mismatch: expected ${expected.status}, got ${computed.status}`, computed };
  }
  if (computed.stateHash !== expected.stateHash) {
    return { valid: false, reason: `State hash mismatch: expected ${expected.stateHash}, got ${computed.stateHash}`, computed };
  }

  return {
    valid: true,
    reason: null,
    computed,
  };
}
