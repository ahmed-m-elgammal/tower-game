/**
 * groundPaint.ts — "the board must read" pass.
 *
 * Replaces the per-tile instanced color jitter (which read as a beige
 * checkerboard) with ONE CPU-painted ground canvas per map:
 *
 *   1. low-res terrain wash  (1 px per tile, upscaled with smoothing so
 *      biome patches blend like watercolor, not like a grid)
 *   2. elevation shading baked into the same wash
 *   3. full-res brush details (grass strokes, stone dabs, reeds, road
 *      speckle, pond rims, cliff hatching, paper fibers)
 *   4. a hand-wobbled sumi frame around the playable area + soft vignette
 *
 * Presentation-only: consumes the same World/Meta the sim already built.
 */

import { ElementHue, Terrain, type World } from '../sim/world';
import type { MapMeta } from '../sim/mapgen';

export interface GroundPaint {
  canvas: HTMLCanvasElement;
  /** Canvas pixels per world tile. */
  px: number;
  /** Plain-paper margin painted around the board, in tiles. */
  margin: number;
}

const TILE_PX = 26;
const MARGIN = 4;

/** Deterministic RNG (visual only). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise (bilinear over a hashed lattice, 2 octaves). */
function makeNoise(seed: number): (x: number, y: number) => number {
  const hash = (ix: number, iy: number): number => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (t: number): number => t * t * (3 - 2 * t);
  const octave = (x: number, y: number, freq: number): number => {
    const fx = x * freq;
    const fy = y * freq;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = smooth(fx - ix);
    const ty = smooth(fy - iy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  return (x, y) => octave(x, y, 0.09) * 0.62 + octave(x, y, 0.23) * 0.38;
}

// --- palette: warm washi ground; busier/darker reads as "blocked" -----------
const PAPER = [241, 234, 216];
const TONE = {
  paper: [241, 234, 216],
  tier1: [232, 224, 200],
  tier2: [222, 212, 186],
  grove: [226, 220, 182],
  groveDeep: [206, 200, 158],
  rock: [215, 206, 190],
  reed: [235, 229, 198],
  mist: [246, 243, 234],
  road: [223, 208, 168],
  roadEdge: [186, 168, 128],
  spring: [168, 194, 212],
  springRim: [126, 150, 168],
  well: [70, 62, 78],
  inkstone: [56, 50, 62],
  ink: [58, 53, 44],
} as const;

function mix(a: readonly number[], b: readonly number[], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function css(c: readonly number[], alpha = 1): string {
  const r = Math.round(c[0]);
  const g = Math.round(c[1]);
  const b = Math.round(c[2]);
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

export function paintGround(world: World, meta: MapMeta, seed: number): GroundPaint {
  const W = world.width;
  const H = world.height;
  const px = TILE_PX;
  const M = MARGIN;
  const cw = (W + M * 2) * px;
  const ch = (H + M * 2) * px;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const g = canvas.getContext('2d')!;
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const noise = makeNoise(seed);
  const tilePx = (x: number, y: number): [number, number] => [(x + M) * px, (y + M) * px];

  // ---- 1. paper base + large soft washes -----------------------------------
  g.fillStyle = css(PAPER);
  g.fillRect(0, 0, cw, ch);
  const blotches = Math.round((W * H) / 34);
  for (let i = 0; i < blotches; i++) {
    const bx = rng() * cw;
    const by = rng() * ch;
    const r = (0.18 + rng() * 0.5) * Math.max(cw, ch) * 0.18;
    const warm = rng();
    const tone = warm < 0.45 ? [248, 242, 228] : warm < 0.8 ? [232, 224, 202] : [224, 214, 188];
    const grad = g.createRadialGradient(bx, by, 0, bx, by, r);
    grad.addColorStop(0, css(tone, 0.10));
    grad.addColorStop(1, css(tone, 0));
    g.fillStyle = grad;
    g.fillRect(bx - r, by - r, r * 2, r * 2);
  }

  // ---- 2. low-res terrain wash (1px/tile, smoothed upscale) ----------------
  const low = document.createElement('canvas');
  low.width = W + M * 2;
  low.height = H + M * 2;
  const lg = low.getContext('2d')!;
  const img = lg.createImageData(W + M * 2, H + M * 2);
  const put = (gx: number, gy: number, c: [number, number, number]): void => {
    const o = (gy * (W + M * 2) + gx) * 4;
    img.data[o] = c[0];
    img.data[o + 1] = c[1];
    img.data[o + 2] = c[2];
    img.data[o + 3] = 255;
  };
  for (let y = -M; y < H + M; y++) {
    for (let x = -M; x < W + M; x++) {
      const gx = x + M;
      const gy = y + M;
      const n = noise(x, y);
      let c: [number, number, number];
      if (x < 0 || y < 0 || x >= W || y >= H) {
        // margin paper, gently deeper toward the frame
        c = mix(PAPER, TONE.tier1, 0.35 + n * 0.2);
      } else {
        const i = world.idx(x, y);
        const t = world.terrain[i];
        const tier = world.elevation[i];
        const vein = t === Terrain.Vein ? world.veinHue[i] : -1;
        c = baseWash(t, tier, n);
        if (vein >= 0) {
          const hue = HUE_GROUND[vein] ?? TONE.rock;
          c = mix(c, hue, 0.20);
        }
        if (t === Terrain.Grove) c = mix(c, TONE.groveDeep, Math.max(0, n - 0.35) * 0.9);
      }
      put(gx, gy, c);
    }
  }
  lg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(low, 0, 0, cw, ch);
  // second, slightly offset pass at lower alpha doubles the watercolor wobble
  g.globalAlpha = 0.35;
  g.drawImage(low, px * 0.35, px * 0.28, cw, ch);
  g.globalAlpha = 1;

  // ---- 3. full-res brush details --------------------------------------------
  // paper fibers (sparse, subtle)
  g.lineCap = 'round';
  const fibers = Math.round((W * H) / 6);
  for (let i = 0; i < fibers; i++) {
    const fx = rng() * cw;
    const fy = rng() * ch;
    const len = 6 + rng() * 16;
    const dark = rng() < 0.5;
    g.strokeStyle = dark ? 'rgba(120,105,80,0.05)' : 'rgba(255,252,240,0.07)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(fx, fy);
    g.quadraticCurveTo(fx + len / 2, fy + (rng() - 0.5) * 3, fx + len, fy + (rng() - 0.5) * 2);
    g.stroke();
  }

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = world.idx(x, y);
      const t = world.terrain[i];
      const [tx, ty] = tilePx(x, y);
      const cx = tx + px / 2;
      const cy = ty + px / 2;
      const n = noise(x, y);

      if (t === Terrain.Grove) {
        grassTufts(g, cx, cy, px, rng, 0.9);
        if (n > 0.72) {
          g.fillStyle = 'rgba(140,135,80,0.18)';
          dot(g, cx + (rng() - 0.5) * px * 0.6, cy + (rng() - 0.5) * px * 0.6, px * 0.10);
        }
      } else if (t === Terrain.Rock) {
        stoneDab(g, cx, cy, px, rng, n);
      } else if (t === Terrain.Reed) {
        reedStrokes(g, cx, cy, px, rng);
      } else if (t === Terrain.River) {
        roadDetail(g, world, x, y, tx, ty, px);
      } else if (t === Terrain.Spring) {
        pond(g, cx, cy, px);
      } else if (t === Terrain.Mist) {
        g.fillStyle = 'rgba(250,248,240,0.30)';
        dot(g, cx, cy, px * 0.62);
      }
    }
  }

  // tier-2 cliff hatching (short dark strokes on upper tile edge)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = world.idx(x, y);
      if (world.terrain[i] === Terrain.River) continue;
      if (world.elevation[i] < 2) continue;
      const above = y > 0 ? world.elevation[world.idx(x, y - 1)] : 0;
      if (above >= 2) continue; // hatch only the terrace lip
      const [tx, ty] = tilePx(x, y);
      g.strokeStyle = 'rgba(95,84,62,0.22)';
      g.lineWidth = 1.6;
      for (let k = 0; k < 3; k++) {
        const hx = tx + px * (0.12 + 0.3 * k) + (rng() - 0.5) * 4;
        g.beginPath();
        g.moveTo(hx, ty + px * 0.18);
        g.lineTo(hx + px * 0.16, ty + px * 0.30);
        g.stroke();
      }
    }
  }

  // ---- 4. platforms for well / inkstone --------------------------------------
  for (const w of meta.wells) {
    const [tx, ty] = tilePx(w.x, w.y);
    platform(g, tx + px / 2, ty + px / 2, px * 0.46, css(TONE.well, 0.92), css(TONE.well, 0.4));
  }
  {
    const [tx, ty] = tilePx(meta.inkstone.x, meta.inkstone.y);
    platform(g, tx + px / 2, ty + px / 2, px * 0.55, css(TONE.inkstone, 0.94), css(TONE.inkstone, 0.45));
  }

  // ---- 5. wobbled sumi frame + vignette --------------------------------------
  frame(g, cw, ch, M * px, seed);
  const vg = g.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.34, cw / 2, ch / 2, Math.max(cw, ch) * 0.62);
  vg.addColorStop(0, 'rgba(80,66,50,0)');
  vg.addColorStop(1, 'rgba(80,66,50,0.10)');
  g.fillStyle = vg;
  g.fillRect(0, 0, cw, ch);

  return { canvas, px, margin: M };
}

/** Low-res wash color for a tile (before smoothing). */
function baseWash(t: Terrain, tier: number, n: number): [number, number, number] {
  // elevation first
  let c =
    tier === 0
      ? mix(TONE.paper, TONE.tier1, n * 0.30)
      : tier === 1
        ? mix(TONE.tier1, TONE.tier2, n * 0.5)
        : mix(TONE.tier2, [212, 200, 172], n * 0.5);
  switch (t) {
    case Terrain.Grove:
      c = mix(TONE.grove, TONE.groveDeep, 0.25 + n * 0.5);
      break;
    case Terrain.Rock:
      c = mix(TONE.rock, [190, 180, 162], 0.3 + n * 0.4);
      break;
    case Terrain.Reed:
      c = mix(TONE.reed, [218, 208, 168], n * 0.5);
      break;
    case Terrain.Mist:
      c = mix(TONE.mist, TONE.paper, n * 0.4);
      break;
    case Terrain.River:
      // packed-earth road with a faintly darker center
      c = mix(TONE.road, TONE.roadEdge, 0.16 + n * 0.14);
      break;
    case Terrain.Spring:
      c = mix(TONE.spring, TONE.springRim, n * 0.35);
      break;
    case Terrain.Well:
      c = TONE.well as unknown as [number, number, number];
      break;
    case Terrain.Inkstone:
      c = TONE.inkstone as unknown as [number, number, number];
      break;
    default:
      break;
  }
  return c;
}

/** Vein ground tints keyed by ElementHue (kept faint — the tower carries the hue). */
const HUE_GROUND: Record<number, [number, number, number]> = {
  [ElementHue.Water]: [188, 196, 210],
  [ElementHue.Wood]: [196, 206, 176],
  [ElementHue.Fire]: [226, 190, 172],
  [ElementHue.Earth]: [222, 202, 168],
  [ElementHue.Metal]: [226, 222, 204],
};

function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
}

/** Short curved grass strokes around (cx, cy). */
function grassTufts(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  px: number,
  rng: () => number,
  density: number,
): void {
  const n = Math.round(2 + rng() * 3 * density);
  for (let i = 0; i < n; i++) {
    const ox = cx + (rng() - 0.5) * px * 0.9;
    const oy = cy + (rng() - 0.5) * px * 0.9;
    const len = px * (0.16 + rng() * 0.2);
    const lean = (rng() - 0.5) * len * 0.9;
    const tone = rng();
    g.strokeStyle =
      tone < 0.4
        ? 'rgba(150,146,88,0.34)'
        : tone < 0.75
          ? 'rgba(128,128,76,0.28)'
          : 'rgba(168,164,104,0.30)';
    g.lineWidth = 1 + rng() * 1.2;
    g.beginPath();
    g.moveTo(ox, oy);
    g.quadraticCurveTo(ox + lean * 0.5, oy - len * 0.7, ox + lean, oy - len);
    g.stroke();
  }
}

/** Irregular stone dab with a shaded underside. */
function stoneDab(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  px: number,
  rng: () => number,
  n: number,
): void {
  const count = n > 0.55 ? 2 : 1;
  for (let k = 0; k < count; k++) {
    const ox = cx + (rng() - 0.5) * px * 0.7;
    const oy = cy + (rng() - 0.5) * px * 0.7;
    const rx = px * (0.16 + rng() * 0.14);
    const ry = rx * (0.55 + rng() * 0.35);
    g.fillStyle = `rgba(${150 + rng() * 30 | 0},${142 + rng() * 26 | 0},${124 + rng() * 22 | 0},0.5)`;
    g.beginPath();
    g.ellipse(ox, oy, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(96,86,70,0.28)';
    g.lineWidth = 1.1;
    g.beginPath();
    g.ellipse(ox, oy + ry * 0.35, rx * 0.9, ry * 0.5, 0, 0, Math.PI);
    g.stroke();
  }
}

/** Thin vertical reed strokes. */
function reedStrokes(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  px: number,
  rng: () => number,
): void {
  for (let i = 0; i < 3 + Math.round(rng() * 2); i++) {
    const ox = cx + (rng() - 0.5) * px * 0.8;
    const h = px * (0.3 + rng() * 0.3);
    g.strokeStyle = 'rgba(146,138,84,0.30)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(ox, cy + px * 0.25);
    g.quadraticCurveTo(ox + (rng() - 0.5) * 3, cy + px * 0.25 - h * 0.6, ox + (rng() - 0.5) * 6, cy + px * 0.25 - h);
    g.stroke();
  }
}

/** Road speckle + darker rim where the road meets other ground. */
function roadDetail(
  g: CanvasRenderingContext2D,
  world: World,
  x: number,
  y: number,
  tx: number,
  ty: number,
  px: number,
): void {
  const DIRS = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  g.fillStyle = 'rgba(120,100,64,0.14)';
  for (let i = 0; i < 5; i++) {
    dot(
      g,
      tx + px * (0.15 + (i * 37 % 70) / 100),
      ty + px * (0.2 + (i * 53 % 60) / 100),
      1 + (i % 2),
    );
  }
  g.strokeStyle = 'rgba(122,104,70,0.34)';
  g.lineWidth = 2.4;
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    let open = nx < 0 || ny < 0 || nx >= world.width || ny >= world.height;
    if (!open && world.terrain[world.idx(nx, ny)] !== Terrain.River) open = true;
    if (!open) continue;
    g.beginPath();
    if (dx === 1) {
      g.moveTo(tx + px, ty + 1);
      g.lineTo(tx + px, ty + px - 1);
    } else if (dx === -1) {
      g.moveTo(tx, ty + 1);
      g.lineTo(tx, ty + px - 1);
    } else if (dy === 1) {
      g.moveTo(tx + 1, ty + px);
      g.lineTo(tx + px - 1, ty + px);
    } else {
      g.moveTo(tx + 1, ty);
      g.lineTo(tx + px - 1, ty);
    }
    g.stroke();
  }
}

/** Watercolor pond with rim + foam flecks. */
function pond(g: CanvasRenderingContext2D, cx: number, cy: number, px: number): void {
  const r = px * 0.42;
  const grad = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
  grad.addColorStop(0, css(TONE.springRim, 0.55));
  grad.addColorStop(0.55, css(TONE.spring, 0.75));
  grad.addColorStop(1, css(TONE.spring, 0.15));
  g.fillStyle = grad;
  dot(g, cx, cy, r);
  g.strokeStyle = 'rgba(96,118,134,0.5)';
  g.lineWidth = 1.6;
  g.beginPath();
  g.arc(cx, cy, r * 0.8, rngNone(), rngNone() + Math.PI * 1.4);
  g.stroke();
  g.fillStyle = 'rgba(240,246,250,0.5)';
  dot(g, cx - r * 0.3, cy - r * 0.25, 1.4);
  dot(g, cx + r * 0.2, cy + r * 0.1, 1.1);
}
function rngNone(): number {
  return Math.random() * Math.PI * 2;
}

/** Dark platform disc (well / inkstone bases read as built ground). */
function platform(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, edge: string): void {
  const grad = g.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
  grad.addColorStop(0, fill);
  grad.addColorStop(0.72, fill);
  grad.addColorStop(1, edge);
  g.fillStyle = grad;
  dot(g, cx, cy, r);
  g.strokeStyle = 'rgba(30,26,34,0.55)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
  g.stroke();
}

/** Wobbled double sumi frame around the playable area. */
function frame(g: CanvasRenderingContext2D, cw: number, ch: number, inset: number, seed: number): void {
  const rng = mulberry32(seed ^ 0x51ed270b);
  const wob = (): number => (rng() - 0.5) * 5;
  const line = (off: number, width: number, alpha: number): void => {
    g.strokeStyle = `rgba(58,53,44,${alpha})`;
    g.lineWidth = width;
    g.beginPath();
    const x0 = inset - off + wob();
    const y0 = inset - off + wob();
    const x1 = cw - inset + off + wob();
    const y1 = ch - inset + off + wob();
    const seg = 26;
    g.moveTo(x0, y0);
    for (let x = x0; x < x1; x += seg) g.lineTo(x, y0 + wob());
    g.lineTo(x1, y0);
    for (let y = y0; y < y1; y += seg) g.lineTo(x1 + wob(), y);
    g.lineTo(x1, y1);
    for (let x = x1; x > x0; x -= seg) g.lineTo(x, y1 + wob());
    g.lineTo(x0, y1);
    for (let y = y1; y > y0; y -= seg) g.lineTo(x0 + wob(), y);
    g.closePath();
    g.stroke();
  };
  line(0, 3.2, 0.8);
  line(9, 1.4, 0.42);
}
