/**
 * Snapshot hashing (GDD §18.2 — replays are a seed plus an input log; CI
 * compares replay hashes). FNV-1a 32-bit, computed twice with different
 * offsets to form a 16-hex-digit digest.
 */

export function fnv1a(bytes: Uint8Array, offset = 0x811c9dc5): string {
  let h = offset >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h = h ^ bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Hash of a Uint8Array region. */
export function hashBytes(bytes: Uint8Array): string {
  return fnv1a(bytes, 0x811c9dc5) + fnv1a(bytes, 0x1b873593);
}

/** Hash of an Int32Array (used by determinism probes). */
export function hashInt32Array(arr: Int32Array): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  return hashBytes(bytes);
}

/** Mix a few scalar values into an existing digest string. */
export function hashScalars(values: ReadonlyArray<number>): string {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < values.length; i++) {
    view.setInt32(i * 4, values[i] | 0, true);
  }
  return hashBytes(bytes);
}
