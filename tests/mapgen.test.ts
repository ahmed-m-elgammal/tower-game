import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/sim/mapgen';
import { BIOMES, getBiome } from '../src/content';
import { ElementHue, Terrain, World } from '../src/sim/world';

const SEEDS = [11, 3407, 9001];
const BIOME_IDS = ['bamboo-hollow', 'pine-cliffs', 'mirror-marsh', 'frost-plain', 'the-blank'];

describe('mapgen (GDD §12.2 pipeline invariants)', () => {
  it('every launch biome generates across multiple seeds', () => {
    for (const id of BIOME_IDS) {
      for (const seed of SEEDS) {
        const map = generateMap({ seed, biome: getBiome(id) });
        expect(map.world.width).toBeGreaterThan(0);
        expect(map.meta.hues.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('is fully reproducible per (seed, biome)', () => {
    for (const id of BIOME_IDS) {
      const a = generateMap({ seed: 777, biome: getBiome(id) });
      const b = generateMap({ seed: 777, biome: getBiome(id) });
      expect(a.hash).toBe(b.hash);
      expect(a.meta).toEqual(b.meta);
      expect(Array.from(a.world.terrain)).toEqual(Array.from(b.world.terrain));
    }
  });

  it('has exactly one Inkstone, center-left, on a flat pad', () => {
    const map = generateMap({ seed: 42, biome: getBiome('pine-cliffs') });
    const { world, meta } = map;
    let count = 0;
    for (let i = 0; i < world.tiles; i++) {
      if (world.terrain[i] === Terrain.Inkstone) count++;
    }
    expect(count).toBe(1);
    expect(meta.inkstone.x).toBeLessThan(world.width * 0.45);
  });

  it('places 2-4 Wells, each >=36 tiles from the Inkstone and spaced apart', () => {
    const map = generateMap({ seed: 2026, biome: getBiome('the-blank') });
    const { world, meta } = map;
    expect(meta.wells.length).toBeGreaterThanOrEqual(2);
    expect(meta.wells.length).toBeLessThanOrEqual(4);
    for (const w of meta.wells) {
      expect(world.terrain[world.idx(w.x, w.y)]).toBe(Terrain.Well);
      expect(World.manhattan(w.x, w.y, meta.inkstone.x, meta.inkstone.y)).toBeGreaterThanOrEqual(
        36,
      );
      for (const other of meta.wells) {
        if (other === w) continue;
        expect(World.manhattan(w.x, w.y, other.x, other.y)).toBeGreaterThanOrEqual(18);
      }
    }
  });

  it('has 2-3 Springs with one within 14 tiles of the Inkstone', () => {
    const map = generateMap({ seed: 555, biome: getBiome('bamboo-hollow') });
    const { meta } = map;
    expect(meta.springs.length).toBeGreaterThanOrEqual(2);
    expect(meta.springs.length).toBeLessThanOrEqual(3);
    const nearest = Math.min(
      ...meta.springs.map((s) => World.manhattan(s.x, s.y, meta.inkstone.x, meta.inkstone.y)),
    );
    expect(nearest).toBeLessThanOrEqual(14);
  });

  it('offers exactly the biome hue set with one vein per hue (300-900 units)', () => {
    const biome = getBiome('mirror-marsh');
    const map = generateMap({ seed: 8123, biome });
    const { world, meta } = map;
    expect(meta.hues.length).toBe(biome.hues.length);
    expect(new Set(meta.hues).size).toBe(meta.hues.length);
    expect(meta.veins.length).toBe(meta.hues.length);
    for (const vein of meta.veins) {
      expect(meta.hues).toContain(vein.hue);
      expect(vein.amount).toBeGreaterThanOrEqual(300);
      expect(vein.amount).toBeLessThanOrEqual(900);
      expect(world.terrain[world.idx(vein.center.x, vein.center.y)]).toBe(Terrain.Vein);
    }
    // Every hue in the report is actually present on the map.
    for (const hue of meta.hues) {
      const found = Array.from(world.veinHue).some((h) => h === hue);
      expect(found).toBe(true);
    }
  });

  it('puts the richest vein near a Well and one vein near the Inkstone', () => {
    const map = generateMap({ seed: 31415, biome: getBiome('pine-cliffs') });
    const { meta } = map;
    const richest = meta.veins.reduce(
      (best, v) => (v.amount > best.amount ? v : best),
      meta.veins[0],
    );
    const richDist = Math.min(
      ...meta.wells.map((w) => World.manhattan(w.x, w.y, richest.center.x, richest.center.y)),
    );
    expect(richDist).toBeLessThanOrEqual(10);
    const nearInk = Math.min(
      ...meta.veins.map((v) =>
        World.manhattan(v.center.x, v.center.y, meta.inkstone.x, meta.inkstone.y),
      ),
    );
    expect(nearInk).toBeLessThanOrEqual(20);
  });

  it('keeps obstacle+mist coverage in the band (~15% ±)', () => {
    for (const id of BIOME_IDS) {
      const map = generateMap({ seed: 60, biome: getBiome(id) });
      expect(map.meta.coverage.total).toBeGreaterThanOrEqual(0.1);
      expect(map.meta.coverage.total).toBeLessThanOrEqual(0.22);
    }
  });

  it('all wells, springs and vein centers are reachable from the Inkstone', () => {
    for (const id of BIOME_IDS) {
      const map = generateMap({ seed: 1000 + SEEDS[0], biome: getBiome(id) });
      const { world, meta } = map;
      const seen = floodFrom(world, meta.inkstone.x, meta.inkstone.y);
      for (const p of [...meta.wells, ...meta.springs, ...meta.veins.map((v) => v.center)]) {
        expect(seen[world.idx(p.x, p.y)]).toBe(1);
      }
    }
  });

  it('soot biomes carry groves; non-soot biomes do not', () => {
    const hollow = generateMap({ seed: 71, biome: getBiome('bamboo-hollow') });
    expect(hollow.meta.groves.length).toBeGreaterThan(0);
    const marsh = generateMap({ seed: 71, biome: getBiome('mirror-marsh') });
    expect(marsh.meta.groves.length).toBe(0);
  });

  it('Water hue exists in every biome (springs feed the Wheel)', () => {
    for (const biome of BIOMES) {
      const map = generateMap({ seed: 909, biome });
      expect(map.meta.hues).toContain(ElementHue.Water);
    }
  });

  it('rejects unknown biome ids', () => {
    expect(() => getBiome('nope')).toThrow();
  });
});

/** Independent BFS (does not reuse mapgen internals on purpose). */
function floodFrom(world: World, sx: number, sy: number): Uint8Array {
  const seen = new Uint8Array(world.tiles);
  const queue: number[] = [world.idx(sx, sy)];
  seen[queue[0]] = 1;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const x = i % world.width;
    const y = (i / world.width) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (!world.inBounds(nx, ny)) continue;
        const j = world.idx(nx, ny);
        if (seen[j] || !world.isPassable(j)) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  return seen;
}
