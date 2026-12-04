/**
 * Deterministic 32-bit Mulberry32 PRNG.
 * Zero dependency on Math.random() or environment clocks.
 */
export class Mulberry32 {
  private state: number;

  public constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Returns a deterministic float in [0, 1). */
  public next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a deterministic integer in [0, maxExclusive). */
  public nextInt(maxExclusive: number): number {
    if (maxExclusive <= 0) {
      throw new RangeError(`maxExclusive must be > 0, got ${maxExclusive}`);
    }
    return Math.floor(this.next() * maxExclusive);
  }

  public getState(): number {
    return this.state >>> 0;
  }

  public setState(state: number): void {
    this.state = state >>> 0;
  }

  public clone(): Mulberry32 {
    const copy = new Mulberry32(0);
    copy.setState(this.state);
    return copy;
  }
}
