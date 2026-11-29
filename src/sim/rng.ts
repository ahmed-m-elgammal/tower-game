/**
 * Deterministic RNG: sfc32 seeded through splitmix32 stream hashing.
 *
 * GDD §18.2 — determinism contract:
 *   Every system draws from its own named stream (`map`, `director`,
 *   `rewards`, `combat`, ...) derived from one integer seed. Two runs with
 *   the same seed produce byte-identical simulations; replays are a seed
 *   plus an input log.
 */

export interface Rng {
  /** Stream name this instance was seeded with. */
  readonly stream: string;
  /** Uniform float in [0, 1). */
  float(): number;
  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Uniform float in [min, max). */
  range(min: number, max: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** Uniform pick from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Fisher–Yates copy; input is not mutated. */
  shuffled<T>(items: readonly T[]): T[];
}

/** splitmix32 — used to derive independent 32-bit seeds from (seed, stream). */
function splitmix32(state: number): () => number {
  let a = state >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t = t ^ (t >>> 15);
    t = Math.imul(t, 0x735a2d97);
    t = (t ^ (t >>> 15)) >>> 0;
    return t;
  };
}

/** FNV-1a over a stream name, mixed with the run seed. */
function hashSeed(seed: number, stream: string): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < stream.length; i++) {
    h = Math.imul(h ^ stream.charCodeAt(i), 0x01000193) >>> 0;
  }
  // Length finalization so differently-sized names can't collide trivially.
  h = Math.imul(h ^ stream.length, 0x01000193) >>> 0;
  return h >>> 0;
}

/**
 * Create a deterministic RNG for `seed` on the named `stream`.
 * Same (seed, stream) pair always yields the identical sequence.
 */
export function createRng(seed: number, stream = 'main'): Rng {
  if (!Number.isInteger(seed)) {
    throw new Error(`createRng: seed must be an integer, got ${seed}`);
  }
  const next32 = splitmix32(hashSeed(seed, stream));
  // sfc32 state
  let a = next32();
  let b = next32();
  let c = next32();
  let d = next32();

  /** One sfc32 step; returns a uniform uint32. */
  const step = (): number => {
    const t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const r = (t + d) | 0;
    c = (c + r) | 0;
    return r >>> 0;
  };

  // Warm up so weak initial states never leak into gameplay.
  for (let i = 0; i < 12; i++) step();

  const float = (): number => step() / 4294967296;

  const rng: Rng = {
    stream,
    float,
    int(min, max) {
      if (max < min) throw new Error(`rng.int: max ${max} < min ${min}`);
      return min + Math.floor(float() * (max - min + 1));
    },
    range(min, max) {
      return min + float() * (max - min);
    },
    chance(p) {
      return float() < p;
    },
    pick(items) {
      if (items.length === 0) throw new Error('rng.pick: empty array');
      return items[Math.floor(float() * items.length)];
    },
    shuffled(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(float() * (i + 1));
        const tmp = out[i];
        out[i] = out[j];
        out[j] = tmp;
      }
      return out;
    },
  };
  return rng;
}
