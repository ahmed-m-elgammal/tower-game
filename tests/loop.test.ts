import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from '../src/sim/loop';

describe('FixedStepLoop (30 Hz deterministic stepping)', () => {
  it('executes exact tick counts for exact dt', () => {
    let ticks = 0;
    const loop = new FixedStepLoop({ onTick: () => ticks++ });
    for (let i = 0; i < 10; i++) loop.advance(1000 / 30);
    expect(ticks).toBe(10);
    expect(loop.tickCount).toBe(10);
  });

  it('accumulates fractional dt without drift (16.7 ms frames)', () => {
    let ticks = 0;
    const loop = new FixedStepLoop({ onTick: () => ticks++ });
    for (let i = 0; i < 300; i++) loop.advance(16.7);
    // 300 * 16.7 = 5010 ms -> floor(5010 / 33.333…) = 150 steps.
    expect(ticks).toBe(150);
  });

  it('caps catch-up and drops backlog on slow frames', () => {
    let ticks = 0;
    const loop = new FixedStepLoop({ onTick: () => ticks++, maxCatchUpSteps: 5 });
    const executed = loop.advance(1000); // wants 30 ticks, capped at 5
    expect(executed).toBe(5);
    expect(ticks).toBe(5);
    // Backlog was dropped, not carried.
    expect(loop.advance(16)).toBe(0);
  });

  it('ignores negative and zero dt, still calls onRender', () => {
    const alphas: number[] = [];
    const loop = new FixedStepLoop({ onTick: () => {}, onRender: (a) => alphas.push(a) });
    expect(loop.advance(0)).toBe(0);
    expect(() => loop.advance(-5)).toThrow();
    expect(alphas.length).toBeGreaterThan(0);
    expect(loop.alpha).toBeGreaterThanOrEqual(0);
    expect(loop.alpha).toBeLessThan(1);
  });

  it('alpha is in [0,1) after stepping', () => {
    const loop = new FixedStepLoop({ onTick: () => {} });
    loop.advance(16);
    expect(loop.alpha).toBeGreaterThanOrEqual(0);
    expect(loop.alpha).toBeLessThan(1);
  });
});
