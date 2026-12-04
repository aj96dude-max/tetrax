import { BOARD_WIDTH, GARBAGE_GRACE_TICKS } from './constants.js';
import { Mulberry32 } from './prng.js';
import type { PendingGarbage } from './types.js';

export interface GarbageSnapshot {
  readonly prngState: number;
  readonly queue: readonly PendingGarbage[];
  readonly nextId: number;
  readonly lastHoleColumn: number;
}

export interface CancelResult {
  readonly cancelled: number;
  readonly overflowAttack: number;
}

export interface ReadyGarbageBatch {
  readonly lines: number;
  readonly holeColumn: number;
}

/**
 * Manages incoming VS garbage with a 600ms (36-tick) grace buffer,
 * FIFO line-clear cancellation, and isolated deterministic hole generation.
 */
export class GarbageManager {
  private readonly prng: Mulberry32;
  private queue: PendingGarbage[] = [];
  private nextId = 1;
  private lastHoleColumn = -1;

  public constructor(seed: number) {
    this.prng = new Mulberry32((seed ^ 0x9e3779b9) >>> 0);
  }

  public enqueue(lines: number): void {
    if (lines <= 0) return;
    this.queue.push({
      id: this.nextId++,
      lines,
      remainingGraceTicks: GARBAGE_GRACE_TICKS,
    });
  }

  public tick(): void {
    if (this.queue.length === 0) return;
    this.queue = this.queue.map((packet) => ({
      ...packet,
      remainingGraceTicks: Math.max(0, packet.remainingGraceTicks - 1),
    }));
  }

  /**
   * Cancels queued garbage FIFO (including packets still in grace buffer)
   * and returns remaining attack to forward to the opponent.
   */
  public cancelOrAttack(attackLines: number): CancelResult {
    if (attackLines <= 0) {
      return { cancelled: 0, overflowAttack: 0 };
    }
    let remainingAttack = attackLines;
    let cancelled = 0;

    while (remainingAttack > 0 && this.queue.length > 0) {
      const head = this.queue[0]!;
      if (head.lines <= remainingAttack) {
        remainingAttack -= head.lines;
        cancelled += head.lines;
        this.queue.shift();
      } else {
        this.queue[0] = {
          ...head,
          lines: head.lines - remainingAttack,
        };
        cancelled += remainingAttack;
        remainingAttack = 0;
      }
    }

    return {
      cancelled,
      overflowAttack: remainingAttack,
    };
  }

  /**
   * Pops garbage packets whose grace timer has expired.
   */
  public popReadyBatches(maxLines = Infinity): ReadyGarbageBatch[] {
    const batches: ReadyGarbageBatch[] = [];
    let remainingBudget = maxLines;

    while (remainingBudget > 0 && this.queue.length > 0) {
      const head = this.queue[0]!;
      if (head.remainingGraceTicks > 0) {
        break;
      }

      const take = Math.min(head.lines, remainingBudget);
      if (take === head.lines) {
        this.queue.shift();
      } else {
        this.queue[0] = {
          ...head,
          lines: head.lines - take,
        };
      }

      remainingBudget -= take;
      const holeColumn = this.nextHoleColumn();
      batches.push({
        lines: take,
        holeColumn,
      });
    }

    return batches;
  }

  private nextHoleColumn(): number {
    const col = this.prng.nextInt(BOARD_WIDTH);
    this.lastHoleColumn = col;
    return col;
  }

  public getTotalPendingLines(): number {
    let total = 0;
    for (const packet of this.queue) {
      total += packet.lines;
    }
    return total;
  }

  public getQueue(): readonly PendingGarbage[] {
    return this.queue;
  }

  public getSnapshot(): GarbageSnapshot {
    return {
      prngState: this.prng.getState(),
      queue: this.queue.map((packet) => ({ ...packet })),
      nextId: this.nextId,
      lastHoleColumn: this.lastHoleColumn,
    };
  }

  public restoreSnapshot(snapshot: GarbageSnapshot): void {
    this.prng.setState(snapshot.prngState);
    this.queue = snapshot.queue.map((packet) => ({ ...packet }));
    this.nextId = snapshot.nextId;
    this.lastHoleColumn = snapshot.lastHoleColumn;
  }
}
