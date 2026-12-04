import { ALL_PIECES } from './constants.js';
import { Mulberry32 } from './prng.js';
import type { PieceType } from './types.js';

export interface SevenBagSnapshot {
  readonly prngState: number;
  readonly currentBag: readonly PieceType[];
  readonly nextBag: readonly PieceType[];
}

/**
 * Guideline 7-Bag randomizer driven by a seeded Mulberry32 PRNG.
 */
export class SevenBag {
  private readonly prng: Mulberry32;
  private currentBag: PieceType[];
  private nextBag: PieceType[];

  public constructor(prng: Mulberry32) {
    this.prng = prng;
    this.currentBag = this.generateBag();
    this.nextBag = this.generateBag();
  }

  private generateBag(): PieceType[] {
    const bag: PieceType[] = [...ALL_PIECES];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = this.prng.nextInt(i + 1);
      const tmp = bag[i]!;
      bag[i] = bag[j]!;
      bag[j] = tmp;
    }
    return bag;
  }

  public next(): PieceType {
    const piece = this.currentBag.shift();
    if (piece !== undefined) {
      if (this.currentBag.length === 0) {
        this.currentBag = this.nextBag;
        this.nextBag = this.generateBag();
      }
      return piece;
    }
    this.currentBag = this.nextBag;
    this.nextBag = this.generateBag();
    return this.next();
  }

  /**
   * Non-destructively peeks up to `count` upcoming pieces without mutating PRNG state.
   */
  public peek(count: number): PieceType[] {
    if (count <= 0) {
      return [];
    }
    const result: PieceType[] = [];
    for (const p of this.currentBag) {
      if (result.length >= count) break;
      result.push(p);
    }
    for (const p of this.nextBag) {
      if (result.length >= count) break;
      result.push(p);
    }
    if (result.length < count) {
      const tempPrng = this.prng.clone();
      while (result.length < count) {
        const extraBag: PieceType[] = [...ALL_PIECES];
        for (let i = extraBag.length - 1; i > 0; i--) {
          const j = tempPrng.nextInt(i + 1);
          const tmp = extraBag[i]!;
          extraBag[i] = extraBag[j]!;
          extraBag[j] = tmp;
        }
        for (const p of extraBag) {
          if (result.length >= count) break;
          result.push(p);
        }
      }
    }
    return result;
  }

  public getSnapshot(): SevenBagSnapshot {
    return {
      prngState: this.prng.getState(),
      currentBag: [...this.currentBag],
      nextBag: [...this.nextBag],
    };
  }

  public restoreSnapshot(snapshot: SevenBagSnapshot): void {
    this.prng.setState(snapshot.prngState);
    this.currentBag = [...snapshot.currentBag];
    this.nextBag = [...snapshot.nextBag];
  }
}
