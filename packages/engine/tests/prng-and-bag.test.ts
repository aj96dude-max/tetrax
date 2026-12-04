import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_PIECES, Mulberry32, SevenBag } from '../src/index.js';

describe('Mulberry32 PRNG', () => {
  it('produces identical deterministic sequences for the same seed', () => {
    const a = new Mulberry32(0x12345678);
    const b = new Mulberry32(0x12345678);
    const c = new Mulberry32(0x87654321);

    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    const seqC = Array.from({ length: 50 }, () => c.next());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('throws on invalid nextInt bounds and keeps integers within [0, max)', () => {
    const prng = new Mulberry32(42);
    expect(() => prng.nextInt(0)).toThrow(RangeError);
    for (let i = 0; i < 200; i++) {
      const val = prng.nextInt(7);
      expect(Number.isInteger(val)).toBe(true);
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(7);
    }
  });
});

describe('SevenBag Randomizer', () => {
  it('emits every tetromino exactly once per 7-piece bag across 700 pieces', () => {
    const bag = new SevenBag(new Mulberry32(999111));
    const expectedSet = new Set(ALL_PIECES);

    for (let bagIndex = 0; bagIndex < 100; bagIndex++) {
      const chunk = Array.from({ length: 7 }, () => bag.next());
      expect(chunk).toHaveLength(7);
      expect(new Set(chunk)).toEqual(expectedSet);
    }
  });

  it('peeks upcoming pieces without mutating PRNG state or sequence', () => {
    const bag = new SevenBag(new Mulberry32(2026));
    const peeked12 = bag.peek(12);
    const actual12 = Array.from({ length: 12 }, () => bag.next());
    expect(peeked12).toEqual(actual12);
  });
});

describe('Pure Engine Isolation Guard', () => {
  it('contains zero forbidden browser, DOM, React, Math.random, or any references in src/', () => {
    const srcDir = join(import.meta.dirname, '..', 'src');
    const files = readdirSync(srcDir).filter((f: string) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);

    const forbiddenPatterns: readonly RegExp[] = [
      /\bMath\.random\b/,
      /\bwindow\b/,
      /\bdocument\b/,
      /\brequestAnimationFrame\b/,
      /['"]react['"]/,
      /:\s*any\b/,
      /\bas\s+any\b/,
      /\bnode:/,
    ];

    for (const file of files) {
      const raw = readFileSync(join(srcDir, file), 'utf8');
      const content = raw
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const pattern of forbiddenPatterns) {
        expect(content, `Forbidden pattern ${pattern} in ${file}`).not.toMatch(pattern);
      }
    }
  });
});
