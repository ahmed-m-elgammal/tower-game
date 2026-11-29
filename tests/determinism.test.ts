import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from '../src/sim/loop';
import { createRng } from '../src/sim/rng';
import { hashInt32Array } from '../src/sim/hash';

/**
 * End-to-end determinism probe: the loop + a scripted system driven purely by
 * seeded RNG streams must produce byte-identical state. This is the contract
 * that replays (seed + input log) and CI hash comparison rest on (GDD §18.2).
 */

interface ProbeResult {
  hash: string;
  tickCount: number;
  checksum: number;
}

function runProbe(seed: number, frames: number, dtMs: number): ProbeResult {
  const rng = createRng(seed, 'probe');
  const state = new Int32Array(64);
  let acc = 0;

  const loop = new FixedStepLoop({
    stepHz: 30,
    maxCatchUpSteps: 5,
    onTick: () => {
      acc = (acc + rng.int(0, 999)) | 0;
      const i = rng.int(0, 63);
      state[i] = (state[i] + acc) | 0;
      // A little cross-system coupling, the way real systems mutate shared state.
      state[(i + 1) % 64] += state[i] >>> 8;
    },
  });

  for (let f = 0; f < frames; f++) loop.advance(dtMs);
  return { hash: hashInt32Array(state), tickCount: loop.tickCount, checksum: acc };
}

describe('sim determinism (loop + rng + hash)', () => {
  it('same seed, same frame pattern -> identical hash', () => {
    const a = runProbe(1234, 600, 16.7);
    const b = runProbe(1234, 600, 16.7);
    expect(a.hash).toBe(b.hash);
    expect(a.tickCount).toBe(b.tickCount);
    expect(a.checksum).toBe(b.checksum);
  });

  it('different seed -> different hash', () => {
    const a = runProbe(1234, 600, 16.7);
    const b = runProbe(4321, 600, 16.7);
    expect(a.hash).not.toBe(b.hash);
  });

  it('frame batching does not change the result (16.7x600 vs 33.4x300)', () => {
    // Both accumulate 10,020 ms -> the same 300 ticks; the RNG sees the same
    // tick sequence either way.
    const a = runProbe(777, 600, 16.7);
    const b = runProbe(777, 300, 33.4);
    expect(a.tickCount).toBe(b.tickCount);
    expect(a.hash).toBe(b.hash);
  });

  it('advancing 10k ticks stays stable', () => {
    const a = runProbe(20261129, 10000, 1000 / 30);
    const b = runProbe(20261129, 10000, 1000 / 30);
    expect(a.hash).toBe(b.hash);
    expect(a.tickCount).toBe(10000);
  });
});
