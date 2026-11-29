/**
 * Ink palette (GDD §16.1): warm washi paper, the five tones of ink, and the
 * five element hues. Readability is a design constraint — terrain stays
 * lighter than structures; enemies (Session 3) will be the darkest thing on
 * screen.
 */

import { ElementHue, Terrain, type World } from '../sim/world';

export const COLORS = {
  paperLight: 0xf7f1e1,
  paperMid: 0xefe7d2,
  paperDeep: 0xe7dcc2,
  inkEdge: 0x2b2620,
  inkstone: 0x15151a,
  well: 0x2a2140,
  wellRim: 0x181227,
  spring: 0x537aa8,
  river: 0x7b8fa1,
  rock: 0xb3a894,
  grove: 0x4a6242,
  reed: 0x97a06b,
  mist: 0xe9e7dd,
} as const;

/** Element hues (GDD §6): sumi black, malachite, cinnabar, ochre, pearl. */
export const HUE_COLORS: ReadonlyArray<number> = [
  0x23232b, // Water — black sumi
  0x397a58, // Wood — malachite green
  0xbf3f2c, // Fire — cinnabar vermilion
  0xa9713c, // Earth — ochre
  0xcfc7b2, // Metal — shell white, pearl-gold
];

const TIER_MUL = [1.0, 0.95, 0.9];

/** Per-tile value jitter so the paper reads hand-made, not tiled. */
function tileJitter(x: number, y: number): number {
  const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
  return 1 + ((h % 13) - 6) / 160;
}

function mixHex(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Resolve the base color for a tile. */
export function terrainColor(world: World, i: number): number {
  const tier = world.elevation[i];
  let hex: number;
  switch (world.terrain[i]) {
    case Terrain.Rock:
      hex = COLORS.rock;
      break;
    case Terrain.Grove:
      hex = COLORS.grove;
      break;
    case Terrain.Spring:
      hex = COLORS.spring;
      break;
    case Terrain.River:
      hex = mixHex(COLORS.river, COLORS.paperMid, 0.15 + 0.1 * (1 - tier / 2));
      break;
    case Terrain.Reed:
      hex = COLORS.reed;
      break;
    case Terrain.Mist:
      hex = COLORS.mist;
      break;
    case Terrain.Well:
      hex = COLORS.well;
      break;
    case Terrain.Inkstone:
      hex = COLORS.inkstone;
      break;
    case Terrain.Vein: {
      const hue = world.veinHue[i];
      const hueHex = hue < HUE_COLORS.length ? HUE_COLORS[hue] : COLORS.rock;
      hex = mixHex(hueHex, COLORS.rock, 0.45);
      break;
    }
    default:
      hex = tier === 0 ? COLORS.paperLight : tier === 1 ? COLORS.paperMid : COLORS.paperDeep;
      break;
  }
  return hex;
}

/** Final display color (terrain + elevation shading + jitter). */
export function tileDisplayColor(world: World, i: number): number {
  const tier = world.elevation[i];
  const base = terrainColor(world, i);
  const x = i % world.width;
  const y = (i / world.width) | 0;
  const shaded = shade(base, TIER_MUL[tier] * tileJitter(x, y));
  return shaded;
}

function shade(hex: number, mul: number): number {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * mul));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * mul));
  const b = Math.min(255, Math.round((hex & 255) * mul));
  return (r << 16) | (g << 8) | b;
}

/** CSS color for HUD chips. */
export function hueCss(hue: ElementHue): string {
  return `#${HUE_COLORS[hue].toString(16).padStart(6, '0')}`;
}
