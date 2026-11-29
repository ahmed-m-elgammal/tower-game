import { describe, expect, it } from 'vitest';
import { createRng } from '../src/sim/rng';

describe('createRng (sfc32 stream determinism)', () => {
  it('same seed + stream yields identical sequences', () => {
    const a = createRng(42, 'map:0');
    const b = createRng(42, 'map:0');
    const seqA = Array.from({ length: 1000 }, () => a.float());
    const seqB = Array.from({ length: 1000 }, () => b.float());
    expect(seqA).toEqual(seqB);
  });

  it('different seeds diverge', () => {
    const a = createRng(1, 'combat');
    const b = createRng(2, 'combat');
    const seqA = Array.from({ length: 100 }, () => a.float());
    const seqB = Array.from({ length: 100 }, () => b.float());
    expect(seqA).not.toEqual(seqB);
  });

  it('different streams on the same seed diverge', () => {
    const a = createRng(7, 'director');
    const b = createRng(7, 'rewards');
    const seqA = Array.from({ length: 100 }, () => a.float());
    const seqB = Array.from({ length: 100 }, () => b.float());
    expect(seqA).not.toEqual(seqB);
  });

  it('float stays in [0, 1)', () => {
    const rng = createRng(99, 'probe');
    for (let i = 0; i < 10000; i++) {
      const f = rng.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
  });

  it('int is inclusive and in range', () => {
    const rng = createRng(5, 'probe');
    for (let i = 0; i < 2000; i++) {
      const n = rng.int(3, 9);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(9);
      expect(Number.isInteger(n)).toBe(true);
    }
  });

  it('shuffled preserves elements and does not mutate input', () => {
    const rng = createRng(11, 'probe');
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = rng.shuffled(input);
    expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(out.slice().sort((a, b) => a - b)).toEqual(input);
  });

  it('rejects non-integer seeds', () => {
    expect(() => createRng(1.5, 'x')).toThrow();
  });
});
