/**
 * Seeded Panel generation (GDD §12.2 pipeline) with solver-style validation.
 *
 * Pipeline:
 *   1. Height field (fBm + ridges) -> 3 terrace tiers by quantiles
 *   2. Rivers via flow accumulation
 *   3. Inkstone: center-left on a flat tile
 *   4. Wells: 2-4 on opposite/side edges, >=36 tiles from Inkstone, spaced
 *   5. Springs: 2-3, one guaranteed within 14 tiles of the Inkstone
 *   6. Pigments: 3-4 hues; richest vein near a Well (greed-versus-risk);
 *      one vein within 20 tiles of the Inkstone
 *   7. Obstacles + Mist tuned into the coverage band
 *   8. Validation: connectivity flood-fill (stand-in for the Session 5
 *      solver bot); invalid maps retry deterministically with attempt offset.
 */

import { createRng } from './rng';
import { createNoise2d, fbm, ridged } from './noise';
import { hashScalars } from './hash';
import { ElementHue, Terrain, World, type Vec2 } from './world';
import { hueFromName, type Biome } from '../content/schema';

export interface VeinInfo {
  hue: ElementHue;
  /** Total pigment units in this vein (300–900, GDD §7.1). */
  amount: number;
  tiles: number;
  center: Vec2;
}

export interface GroveInfo {
  tiles: number;
  center: Vec2;
}

export interface MapMeta {
  seed: number;
  attempt: number;
  biomeId: string;
  biomeName: string;
  hues: ElementHue[];
  inkstone: Vec2;
  wells: Vec2[];
  springs: Vec2[];
  veins: VeinInfo[];
  groves: GroveInfo[];
  landmarks: Vec2[];
  coverage: { rock: number; mist: number; reed: number; grove: number; total: number };
}

export interface GeneratedMap {
  world: World;
  meta: MapMeta;
  /** Deterministic digest of terrain + metadata. */
  hash: string;
}

// GDD §12.2 constants
const WELL_MIN_DIST = 36;
const WELL_SPACING = 18;
const SPRING_NEAR_INKSTONE = 14;
const RICHEST_NEAR_WELL = 10;
const NEAREST_VEIN_DIST = 20;
const COVERAGE_MIN = 0.1;
const COVERAGE_MAX = 0.22;
const MAX_ATTEMPTS = 8;

const MOAT = 6; // min distance between the Inkstone and hazards (mist/rock)

class MapGenError extends Error {}

export function generateMap(opts: { seed: number; biome: Biome }): GeneratedMap {
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return generateOnce(opts.seed, opts.biome, attempt);
    } catch (err) {
      if (err instanceof MapGenError) lastError = err;
      else throw err;
    }
  }
  throw new Error(
    `mapgen: biome '${opts.biome.id}' failed ${MAX_ATTEMPTS} attempts: ${String(lastError)}`,
  );
}

function generateOnce(seed: number, biome: Biome, attempt: number): GeneratedMap {
  const rng = createRng(seed, `map:${attempt}`);
  const [W, H] = biome.grid;
  const world = new World(W, H);
  const protectedTile = new Uint8Array(W * H); // may not host hazards/resources

  // ---- 1. Height field and terrace tiers ---------------------------------
  const nBase = createNoise2d(rng);
  const nRidge = createNoise2d(rng);
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const base = fbm(nBase, x / 52, y / 52, 4);
      const crest = ridged(nRidge, x / 95, y / 95, 3);
      height[i] = base * 0.72 + crest * biome.mountain * 0.55;
    }
  }
  const sortedHeight = Float32Array.from(height).sort();
  const tier1 = quantile(sortedHeight, 0.42);
  const tier2 = quantile(sortedHeight, 0.8);
  for (let i = 0; i < W * H; i++) {
    world.elevation[i] = height[i] < tier1 ? 0 : height[i] < tier2 ? 1 : 2;
  }

  // ---- 2. Rivers: flow accumulation --------------------------------------
  const accum = new Float32Array(W * H).fill(1);
  const order: number[] = new Array(W * H);
  for (let i = 0; i < W * H; i++) order[i] = i;
  order.sort((a, b) => height[b] - height[a]);
  for (const i of order) {
    const x = i % W;
    const y = (i / W) | 0;
    let lowest = -1;
    let lowestH = height[i];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (height[j] < lowestH) {
          lowestH = height[j];
          lowest = j;
        }
      }
    }
    if (lowest >= 0) accum[lowest] += accum[i];
  }
  const riverThreshold = (W * H) / (260 * biome.rivers + 130);
  for (let i = 0; i < W * H; i++) {
    if (accum[i] >= riverThreshold) {
      world.terrain[i] = Terrain.River;
      world.elevation[i] = Math.min(world.elevation[i], 1);
    }
  }

  // ---- 3. Inkstone: center-left, flat 3x3 --------------------------------
  const ix = Math.round(W * 0.3);
  const iy = Math.round(H * 0.5);
  const site = findFlatBlock(world, ix, iy, 14);
  if (!site) throw new MapGenError('no flat inkstone site found');
  const ax = site.x;
  const ay = site.y;
  const inkTier = world.elevation[world.idx(ax, ay)];
  stampBlock(world, protectedTile, ax, ay, 2, Terrain.Paper, inkTier);
  world.terrain[world.idx(ax, ay)] = Terrain.Inkstone;

  // ---- 4. Wells ----------------------------------------------------------
  const wells: Vec2[] = [];
  const wellTarget = rng.int(biome.wells[0], biome.wells[1]);
  for (let tries = 0; tries < 800 && wells.length < wellTarget; tries++) {
    const side = rng.pick(['right', 'top', 'bottom'] as const);
    let x = 0;
    let y = 0;
    if (side === 'right') {
      x = W - 2 - rng.int(0, 2);
      y = rng.int(3, H - 4);
    } else if (side === 'top') {
      y = 1 + rng.int(0, 2);
      x = rng.int(Math.round(W * 0.35), W - 3);
    } else {
      y = H - 2 - rng.int(0, 2);
      x = rng.int(Math.round(W * 0.35), W - 3);
    }
    if (World.manhattan(x, y, ax, ay) < WELL_MIN_DIST) continue;
    if (wells.some((w) => World.manhattan(w.x, w.y, x, y) < WELL_SPACING)) continue;
    const i = world.idx(x, y);
    if (world.terrain[i] === Terrain.River || protectedTile[i]) continue;
    wells.push({ x, y });
    stampBlock(world, protectedTile, x, y, 1, Terrain.Paper, world.elevation[i]);
    world.terrain[i] = Terrain.Well;
  }
  if (wells.length < biome.wells[0]) {
    throw new MapGenError(`only ${wells.length} wells placed`);
  }

  // ---- 5. Springs ----------------------------------------------------------
  const springs: Vec2[] = [];
  let nearSpring: Vec2 | null = null;
  for (let tries = 0; tries < 600 && !nearSpring; tries++) {
    const x = ax + rng.int(-SPRING_NEAR_INKSTONE, SPRING_NEAR_INKSTONE);
    const y = ay + rng.int(-SPRING_NEAR_INKSTONE, SPRING_NEAR_INKSTONE);
    if (!world.inBounds(x, y)) continue;
    const d = World.manhattan(x, y, ax, ay);
    if (d > SPRING_NEAR_INKSTONE || d < 3) continue;
    if (!isPlacementTile(world, protectedTile, x, y)) continue;
    nearSpring = { x, y };
  }
  if (!nearSpring) throw new MapGenError('no near spring site');
  springs.push(nearSpring);
  const extraSprings = rng.int(1, 2);
  for (let tries = 0; tries < 600 && springs.length < 1 + extraSprings; tries++) {
    const x = rng.int(2, W - 3);
    const y = rng.int(2, H - 3);
    if (World.manhattan(x, y, ax, ay) < 6) continue;
    if (springs.some((s) => World.manhattan(s.x, s.y, x, y) < 12)) continue;
    if (!isPlacementTile(world, protectedTile, x, y)) continue;
    springs.push({ x, y });
  }
  for (const s of springs) {
    stampBlock(
      world,
      protectedTile,
      s.x,
      s.y,
      1,
      Terrain.Spring,
      world.elevation[world.idx(s.x, s.y)],
    );
  }

  // ---- 6. Pigments: veins and groves --------------------------------------
  const hues = rng.shuffled(biome.hues).map(hueFromName);
  const veins: VeinInfo[] = [];
  const amounts = hues.map(() => rng.int(300, 900)).sort((a, b) => b - a);

  // Anchor rules (GDD §12.2 step 6): [center, spread, enforces rule?]
  const veinAnchors: Array<{ cx: number; cy: number; spread: number; label: string }> = [];
  {
    const well = wells[0];
    veinAnchors.push({ cx: well.x, cy: well.y, spread: RICHEST_NEAR_WELL, label: 'near-well' });
    veinAnchors.push({ cx: ax, cy: ay, spread: NEAREST_VEIN_DIST, label: 'near-inkstone' });
    veinAnchors.push({
      cx: Math.round(W * 0.55),
      cy: Math.round(H * 0.5),
      spread: 26,
      label: 'free',
    });
    veinAnchors.push({
      cx: Math.round(W * 0.45),
      cy: Math.round(H * 0.35),
      spread: 26,
      label: 'free',
    });
  }

  for (let k = 0; k < hues.length; k++) {
    const anchor = veinAnchors[k % veinAnchors.length];
    const start = findVeinStart(rng, world, protectedTile, anchor);
    if (!start) throw new MapGenError(`vein ${k} (${anchor.label}) has no site`);
    // Honor the anchor rule strictly for the two GDD-mandated veins.
    const d = World.manhattan(start.x, start.y, anchor.cx, anchor.cy);
    if (anchor.label !== 'free' && d > anchor.spread) throw new MapGenError('vein anchor violated');
    const length = rng.int(6, 14);
    const tiles = carveVein(world, protectedTile, rng, start, hues[k], amounts[k], length);
    if (tiles === 0) throw new MapGenError(`vein ${k} empty`);
    veins.push({ hue: hues[k], amount: amounts[k], tiles, center: { x: start.x, y: start.y } });
  }
  // Post-validate the two GDD anchor rules against actual centers.
  const richest = veins.reduce((best, v) => (v.amount > best.amount ? v : best), veins[0]);
  const richWellDist = Math.min(
    ...wells.map((w) => World.manhattan(w.x, w.y, richest.center.x, richest.center.y)),
  );
  if (richWellDist > RICHEST_NEAR_WELL) throw new MapGenError('richest vein not near a well');
  const nearVeinDist = Math.min(
    ...veins.map((v) => World.manhattan(v.center.x, v.center.y, ax, ay)),
  );
  if (nearVeinDist > NEAREST_VEIN_DIST) throw new MapGenError('no vein near the inkstone');

  const groves: GroveInfo[] = [];
  if (biome.soot) {
    const patchCount = rng.int(2, 4);
    for (let g = 0; g < patchCount; g++) {
      const start = findScatterStart(rng, world, protectedTile, ax, ay, 6, 1e9);
      if (!start) continue;
      const length = rng.int(8, 16);
      const tiles = carveGrove(world, protectedTile, rng, start, length);
      if (tiles > 0) groves.push({ tiles, center: { x: start.x, y: start.y } });
    }
    if (groves.length === 0) throw new MapGenError('soot biome has no groves');
  }

  // ---- 7. Reeds, Mist, Rock (obstacles + mist band, GDD §12.2 step 7) -----
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = world.idx(x, y);
      if (world.terrain[i] !== Terrain.Paper || protectedTile[i]) continue;
      if (World.manhattan(x, y, ax, ay) < 4) continue;
      if (rng.chance(biome.reeds)) world.terrain[i] = Terrain.Reed;
    }
  }

  // Mist: noise threshold set by quantile -> exact target fraction.
  const nMist = createNoise2d(rng);
  const mistVals = new Float64Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      mistVals[world.idx(x, y)] = fbm(nMist, x / 18, y / 18, 3);
    }
  }
  const mistSorted = Float64Array.from(mistVals).sort();
  const mistCut = quantile(mistSorted, 1 - biome.mist);
  for (let i = 0; i < W * H; i++) {
    if (world.terrain[i] !== Terrain.Paper || protectedTile[i]) continue;
    const x = i % W;
    const y = (i / W) | 0;
    if (World.manhattan(x, y, ax, ay) < MOAT) continue;
    if (mistVals[i] > mistCut) world.terrain[i] = Terrain.Mist;
  }

  // Rock patches: random walks scaled by mountainousness.
  const rockTarget = Math.round((0.04 + biome.mountain * 0.06) * W * H);
  let guard = 0;
  while (countTerrain(world, Terrain.Rock) < rockTarget && guard++ < 3000) {
    const start = findScatterStart(rng, world, protectedTile, ax, ay, MOAT, 1e9);
    if (!start) throw new MapGenError('no rock site found');
    carveWalk(world, protectedTile, rng, start, rng.int(3, 8), (i) => {
      if (world.terrain[i] !== Terrain.Paper) return false;
      world.terrain[i] = Terrain.Rock;
      return true;
    });
  }

  // Adjust total coverage into the band. GDD §12.2: rocks, groves and Mist
  // together cover about 15%, so groves count toward the band.
  const inBand = (r: number, m: number, g: number): number => (r + m + g) / (W * H);
  guard = 0;
  while (guard++ < 4000) {
    const rock = countTerrain(world, Terrain.Rock);
    const mist = countTerrain(world, Terrain.Mist);
    const grove = countTerrain(world, Terrain.Grove);
    const total = inBand(rock, mist, grove);
    if (total >= COVERAGE_MIN && total <= COVERAGE_MAX) break;
    if (total < COVERAGE_MIN) {
      const start = findScatterStart(rng, world, protectedTile, ax, ay, MOAT, 1e9);
      if (!start) throw new MapGenError('coverage floor unreachable');
      carveWalk(world, protectedTile, rng, start, rng.int(3, 6), (i) => {
        if (world.terrain[i] !== Terrain.Paper) return false;
        world.terrain[i] = Terrain.Rock;
        return true;
      });
    } else {
      let excess = Math.ceil((total - COVERAGE_MAX) * W * H);
      for (let i = 0; i < W * H && excess > 0; i++) {
        if (world.terrain[i] === Terrain.Mist) {
          world.terrain[i] = Terrain.Paper;
          excess--;
        }
      }
    }
  }
  const rock = countTerrain(world, Terrain.Rock);
  const mist = countTerrain(world, Terrain.Mist);
  const reed = countTerrain(world, Terrain.Reed);
  const grove = countTerrain(world, Terrain.Grove);
  const totalCoverage = inBand(rock, mist, grove);
  if (totalCoverage < COVERAGE_MIN || totalCoverage > COVERAGE_MAX) {
    throw new MapGenError(`coverage ${totalCoverage.toFixed(3)} outside band`);
  }

  // ---- 8. Validation: connectivity flood-fill -----------------------------
  const reachable = floodFillFrom(world, ax, ay);
  const checks: Vec2[] = [
    ...wells,
    ...springs,
    ...veins.map((v) => v.center),
    ...groves.map((g) => g.center),
  ];
  for (const p of checks) {
    if (!reachable[world.idx(p.x, p.y)]) {
      throw new MapGenError(`site (${p.x},${p.y}) unreachable from inkstone`);
    }
  }
  let passable = 0;
  let reached = 0;
  for (let i = 0; i < W * H; i++) {
    if (world.isPassable(i)) {
      passable++;
      if (reachable[i]) reached++;
    }
  }
  if (reached / passable < 0.86) {
    throw new MapGenError(`map fragmented: only ${(reached / passable).toFixed(2)} reachable`);
  }

  // ---- Dressing: seal-stone landmarks (non-gameplay, GDD §12.2 step 9) ----
  const landmarks: Vec2[] = [];
  for (let tries = 0; tries < 400 && landmarks.length < 3; tries++) {
    const x = rng.int(1, W - 2);
    const y = rng.int(1, H - 2);
    const i = world.idx(x, y);
    if (world.terrain[i] !== Terrain.Rock) continue;
    const hasReachableNeighbor = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dy]) => {
      const nx = x + dx;
      const ny = y + dy;
      return world.inBounds(nx, ny) && reachable[world.idx(nx, ny)] === 1;
    });
    if (hasReachableNeighbor) landmarks.push({ x, y });
  }

  const meta: MapMeta = {
    seed,
    attempt,
    biomeId: biome.id,
    biomeName: biome.name,
    hues,
    inkstone: { x: ax, y: ay },
    wells,
    springs,
    veins,
    groves,
    landmarks,
    coverage: {
      rock: rock / (W * H),
      mist: mist / (W * H),
      reed: reed / (W * H),
      grove: grove / (W * H),
      total: totalCoverage,
    },
  };
  const hash = hashScalars([
    seed,
    attempt,
    W,
    H,
    ax,
    ay,
    wells.length,
    springs.length,
    veins.length,
    groves.length,
    rock,
    mist,
    reed,
    ...hashWorldArrays(world),
  ]);
  return { world, meta, hash };
}

// ---- helpers ---------------------------------------------------------------

function quantile(sorted: Float32Array | Float64Array, q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function stampBlock(
  world: World,
  protectedTile: Uint8Array,
  cx: number,
  cy: number,
  radius: number,
  terrain: Terrain,
  elevation: number,
): void {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (!world.inBounds(x, y)) continue;
      const i = world.idx(x, y);
      world.terrain[i] = terrain;
      world.elevation[i] = elevation;
      protectedTile[i] = 1;
    }
  }
}

/** Spiral search for a 3x3 block of equal elevation without water/rock. */
function findFlatBlock(world: World, cx: number, cy: number, maxRadius: number): Vec2 | null {
  for (let r = 0; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (flatSiteOk(world, x, y)) return { x, y };
      }
    }
  }
  return null;
}

function flatSiteOk(world: World, x: number, y: number): boolean {
  if (!world.inBounds(x, y) || x < 2 || y < 2 || x >= world.width - 2 || y >= world.height - 2) {
    return false;
  }
  const tiers = new Set<number>();
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const i = world.idx(x + dx, y + dy);
      const t = world.terrain[i];
      if (t === Terrain.River || t === Terrain.Rock) return false;
      tiers.add(world.elevation[i]);
    }
  }
  return tiers.size === 1;
}

function isPlacementTile(world: World, protectedTile: Uint8Array, x: number, y: number): boolean {
  if (!world.inBounds(x, y)) return false;
  const i = world.idx(x, y);
  if (protectedTile[i]) return false;
  const t = world.terrain[i];
  return t === Terrain.Paper || t === Terrain.Reed;
}

function findVeinStart(
  rng: ReturnType<typeof createRng>,
  world: World,
  protectedTile: Uint8Array,
  anchor: { cx: number; cy: number; spread: number },
): Vec2 | null {
  for (let tries = 0; tries < 900; tries++) {
    const dx = rng.int(-anchor.spread, anchor.spread);
    const dy = rng.int(-anchor.spread, anchor.spread);
    // Manhattan ball, not a square: keeps the GDD distance guarantees exact.
    if (Math.abs(dx) + Math.abs(dy) > anchor.spread) continue;
    const x = anchor.cx + dx;
    const y = anchor.cy + dy;
    if (!isPlacementTile(world, protectedTile, x, y)) continue;
    return { x, y };
  }
  return null;
}

function carveVein(
  world: World,
  protectedTile: Uint8Array,
  rng: ReturnType<typeof createRng>,
  start: Vec2,
  hue: ElementHue,
  amount: number,
  length: number,
): number {
  let placed = 0;
  let cx = start.x;
  let cy = start.y;
  for (let step = 0; step < length * 3 && placed < length; step++) {
    const i = world.idx(cx, cy);
    if (world.terrain[i] === Terrain.Paper && !protectedTile[i]) {
      world.terrain[i] = Terrain.Vein;
      world.veinHue[i] = hue;
      // Per-tile mirror of the vein pool; Session 2 moves to per-vein pools.
      world.veinAmount[i] = amount;
      protectedTile[i] = 1;
      placed++;
    }
    const dir = rng.pick([
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const);
    const nx = cx + dir[0];
    const ny = cy + dir[1];
    if (world.inBounds(nx, ny)) {
      cx = nx;
      cy = ny;
    }
  }
  return placed;
}

function carveGrove(
  world: World,
  protectedTile: Uint8Array,
  rng: ReturnType<typeof createRng>,
  start: Vec2,
  length: number,
): number {
  let placed = 0;
  let cx = start.x;
  let cy = start.y;
  for (let step = 0; step < length * 3 && placed < length; step++) {
    const i = world.idx(cx, cy);
    if (world.terrain[i] === Terrain.Paper && !protectedTile[i]) {
      world.terrain[i] = Terrain.Grove;
      world.groveAmount[i] = 120; // ~120 Soot per tile (GDD §7.1)
      protectedTile[i] = 1;
      placed++;
    }
    const dir = rng.pick([
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const);
    const nx = cx + dir[0];
    const ny = cy + dir[1];
    if (world.inBounds(nx, ny)) {
      cx = nx;
      cy = ny;
    }
  }
  return placed;
}

/** Generic random-walk carve; `paint` returns true if it modified the tile. */
function carveWalk(
  world: World,
  protectedTile: Uint8Array,
  rng: ReturnType<typeof createRng>,
  start: Vec2,
  length: number,
  paint: (i: number) => boolean,
): number {
  let placed = 0;
  let cx = start.x;
  let cy = start.y;
  for (let step = 0; step < length * 3 && placed < length; step++) {
    const i = world.idx(cx, cy);
    if (!protectedTile[i] && paint(i)) placed++;
    const dir = rng.pick([
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const);
    const nx = cx + dir[0];
    const ny = cy + dir[1];
    if (world.inBounds(nx, ny)) {
      cx = nx;
      cy = ny;
    }
  }
  return placed;
}

function findScatterStart(
  rng: ReturnType<typeof createRng>,
  world: World,
  protectedTile: Uint8Array,
  ax: number,
  ay: number,
  minDist: number,
  maxDist: number,
): Vec2 | null {
  for (let tries = 0; tries < 300; tries++) {
    const x = rng.int(1, world.width - 2);
    const y = rng.int(1, world.height - 2);
    const i = world.idx(x, y);
    if (protectedTile[i] || world.terrain[i] !== Terrain.Paper) continue;
    const d = World.manhattan(x, y, ax, ay);
    if (d < minDist || d > maxDist) continue;
    return { x, y };
  }
  return null;
}

function countTerrain(world: World, t: Terrain): number {
  let n = 0;
  for (let i = 0; i < world.tiles; i++) if (world.terrain[i] === t) n++;
  return n;
}

/** BFS over passable tiles; returns a Uint8Array visitation mask. */
function floodFillFrom(world: World, sx: number, sy: number): Uint8Array {
  const seen = new Uint8Array(world.tiles);
  const queue = new Int32Array(world.tiles);
  let head = 0;
  let tail = 0;
  const start = world.idx(sx, sy);
  seen[start] = 1;
  queue[tail++] = start;
  while (head < tail) {
    const i = queue[head++];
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
        queue[tail++] = j;
      }
    }
  }
  return seen;
}

/** Digest contribution from the world's typed arrays (compact 4-element fold). */
function hashWorldArrays(world: World): [number, number, number, number] {
  let t = 0;
  let e = 0;
  let v = 0;
  let g = 0;
  for (let i = 0; i < world.tiles; i++) {
    t = (Math.imul(t, 31) + world.terrain[i]) | 0;
    e = (Math.imul(e, 31) + world.elevation[i]) | 0;
    v = (Math.imul(v, 31) + world.veinHue[i]) | 0;
    g = (Math.imul(g, 31) + world.groveAmount[i]) | 0;
  }
  return [t, e, v, g];
}
