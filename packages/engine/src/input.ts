import {
  DEFAULT_ARR_MS,
  DEFAULT_DAS_MS,
  DEFAULT_SDF,
  TICK_DURATION_MS,
} from './constants.js';
import type { InputAction, InputTimingConfig } from './types.js';

export type HorizontalDirection = -1 | 1;

/**
 * Pure headless keyboard timing controller supporting sub-frame DAS, ARR (down to 0ms),
 * SDF (up to Infinity sonic drop), and last-pressed SOCD horizontal priority.
 */
export class InputController {
  private config: InputTimingConfig;
  private leftHeld = false;
  private rightHeld = false;
  private softDropHeld = false;
  private activeDirection: HorizontalDirection | null = null;
  private dasElapsedMs = 0;
  private dasCharged = false;
  private arrElapsedMs = 0;
  private pendingActions: InputAction[] = [];

  public constructor(config?: Partial<InputTimingConfig>) {
    this.config = {
      dasMs: config?.dasMs ?? DEFAULT_DAS_MS,
      arrMs: config?.arrMs ?? DEFAULT_ARR_MS,
      sdf: config?.sdf ?? DEFAULT_SDF,
    };
  }

  public setConfig(config: Partial<InputTimingConfig>): void {
    this.config = {
      dasMs: config.dasMs ?? this.config.dasMs,
      arrMs: config.arrMs ?? this.config.arrMs,
      sdf: config.sdf ?? this.config.sdf,
    };
  }

  public getConfig(): InputTimingConfig {
    return { ...this.config };
  }

  public pressLeft(): void {
    if (this.leftHeld) return;
    this.leftHeld = true;
    this.activateHorizontal(-1);
  }

  public releaseLeft(): void {
    if (!this.leftHeld) return;
    this.leftHeld = false;
    if (this.activeDirection === -1) {
      if (this.rightHeld) {
        this.activateHorizontal(1);
      } else {
        this.clearHorizontal();
      }
    }
  }

  public pressRight(): void {
    if (this.rightHeld) return;
    this.rightHeld = true;
    this.activateHorizontal(1);
  }

  public releaseRight(): void {
    if (!this.rightHeld) return;
    this.rightHeld = false;
    if (this.activeDirection === 1) {
      if (this.leftHeld) {
        this.activateHorizontal(-1);
      } else {
        this.clearHorizontal();
      }
    }
  }

  public pressSoftDrop(): void {
    if (this.softDropHeld) return;
    this.softDropHeld = true;
    if (!Number.isFinite(this.config.sdf)) {
      this.pendingActions.push('SONIC_DROP');
    } else {
      this.pendingActions.push('SOFT_DROP_START');
    }
  }

  public releaseSoftDrop(): void {
    if (!this.softDropHeld) return;
    this.softDropHeld = false;
    this.pendingActions.push('SOFT_DROP_END');
  }

  public pressRotateCW(): void {
    this.pendingActions.push('ROTATE_CW');
  }

  public pressRotateCCW(): void {
    this.pendingActions.push('ROTATE_CCW');
  }

  public pressRotate180(): void {
    this.pendingActions.push('ROTATE_180');
  }

  public pressHardDrop(): void {
    this.pendingActions.push('HARD_DROP');
  }

  public pressHold(): void {
    this.pendingActions.push('HOLD');
  }

  public reset(): void {
    this.leftHeld = false;
    this.rightHeld = false;
    this.softDropHeld = false;
    this.clearHorizontal();
    this.pendingActions = [];
  }

  private activateHorizontal(direction: HorizontalDirection): void {
    this.activeDirection = direction;
    this.dasElapsedMs = 0;
    this.dasCharged = false;
    this.arrElapsedMs = 0;
    this.pendingActions.push(direction === -1 ? 'MOVE_LEFT' : 'MOVE_RIGHT');
  }

  private clearHorizontal(): void {
    this.activeDirection = null;
    this.dasElapsedMs = 0;
    this.dasCharged = false;
    this.arrElapsedMs = 0;
  }

  /**
   * Advances input timers by `dtMs` (supports sub-frame intervals as well as 16.6667ms ticks)
   * and returns ordered InputActions to apply to the GameEngine.
   */
  public update(dtMs: number = TICK_DURATION_MS): InputAction[] {
    const actions = this.pendingActions;
    this.pendingActions = [];

    if (this.activeDirection !== null && dtMs > 0) {
      const dirAction: InputAction = this.activeDirection === -1 ? 'MOVE_LEFT' : 'MOVE_RIGHT';
      const dasAction: InputAction = this.activeDirection === -1 ? 'DAS_LEFT' : 'DAS_RIGHT';

      if (!this.dasCharged) {
        this.dasElapsedMs += dtMs;
        if (this.dasElapsedMs >= this.config.dasMs) {
          const overflow = this.dasElapsedMs - this.config.dasMs;
          this.dasCharged = true;
          this.arrElapsedMs = overflow;

          if (this.config.arrMs <= 0) {
            actions.push(dasAction);
          } else {
            actions.push(dirAction);
            while (this.arrElapsedMs >= this.config.arrMs) {
              this.arrElapsedMs -= this.config.arrMs;
              actions.push(dirAction);
            }
          }
        }
      } else if (this.config.arrMs <= 0) {
        actions.push(dasAction);
      } else {
        this.arrElapsedMs += dtMs;
        while (this.arrElapsedMs >= this.config.arrMs) {
          this.arrElapsedMs -= this.config.arrMs;
          actions.push(dirAction);
        }
      }
    }

    if (this.softDropHeld && !Number.isFinite(this.config.sdf)) {
      actions.push('SONIC_DROP');
    }

    return actions;
  }
}
