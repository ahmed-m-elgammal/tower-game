import { describe, expect, it } from 'vitest';
import { createNoise2d, fbm, ridged } from '../src/sim/noise';
import { createRng } from '../src/sim/rng';

describe('seeded noise', () => {
  it('is deterministic for the same rng stream state', () => {
    const a = createNoise2d(createRng(123, 'noise'));
    const b = createNoise2d(createRng(123, 'noise'));
    for (let i = 0; i < 200; i++) {
      const x = i * 0.137;
      expect(a(x, x * 0.71)).toBe(b(x, x * 0.71));
    }
  });

  it('stays bounded', () => {
    const n = createNoise2d(createRng(1, 'noise'));
    for (let i = 0; i < 5000; i++) {
      const v = n(i * 0.091, (i % 97) * 0.173);
      expect(Math.abs(v)).toBeLessThanOrEqual(1.1);
    }
  });

  it('fbm and ridged stay bounded', () => {
    const n = createNoise2d(createRng(2, 'noise'));
    for (let i = 0; i < 2000; i++) {
      expect(Math.abs(fbm(n, i * 0.05, i * 0.031, 4))).toBeLessThanOrEqual(1.01);
      const r = ridged(n, i * 0.05, i * 0.031, 3);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1.01);
    }
  });
});
