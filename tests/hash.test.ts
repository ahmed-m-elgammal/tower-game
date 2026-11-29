import { describe, expect, it } from 'vitest';
import { fnv1a, hashBytes, hashInt32Array, hashScalars } from '../src/sim/hash';

describe('snapshot hashing', () => {
  it('fnv1a is stable', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 250, 0, 17]);
    expect(fnv1a(bytes)).toBe(fnv1a(bytes));
  });

  it('hashBytes is stable and input-sensitive', () => {
    const a = hashBytes(new Uint8Array([9, 9, 9]));
    expect(a).toBe(hashBytes(new Uint8Array([9, 9, 9])));
    expect(a).not.toBe(hashBytes(new Uint8Array([9, 9, 8])));
    expect(a).not.toBe(hashBytes(new Uint8Array([9, 9])));
  });

  it('hashInt32Array detects any changed word', () => {
    const base = new Int32Array([7, -13, 0, 2147483647]);
    const h0 = hashInt32Array(base);
    for (let i = 0; i < base.length; i++) {
      const copy = Int32Array.from(base);
      copy[i] = copy[i] + 1;
      expect(hashInt32Array(copy)).not.toBe(h0);
    }
  });

  it('hashScalars is stable and sensitive', () => {
    expect(hashScalars([1, 2, 3])).toBe(hashScalars([1, 2, 3]));
    expect(hashScalars([1, 2, 3])).not.toBe(hashScalars([1, 2, 4]));
    expect(hashScalars([1, 2, 3])).not.toBe(hashScalars([1, 3, 2]));
  });
});
