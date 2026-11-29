/**
 * Ink palette (GDD §16.1): warm washi paper, the five tones of ink, and the
 * five element hues. Readability is a design constraint — terrain stays
 * lighter than structures; enemies (Session 3) will be the darkest thing on
 * screen.
 */

import { ElementHue, Terrain, type World } from '../sim/world';

export const COLORS = {
  paperLight: 0xf5eedd,
  paperMid: 0xefe7d1,
  paperDeep: 0xe8ddc3,
  inkEdge: 0x2b2620,
  /** Rivers read as ink channels (GDD §7): the glossy black walkways of the key art. */
  channel: 0x25222a,
  channelShore: 0x4a4450,
  spring: 0xa9c2d4,
  rock: 0xd9cfb9,
  grove: 0xe0dfc1,
  reed: 0xeae6c8,
  mist: 0xf6f3e8,
  well: 0x2e2838,
  wellRim: 0x1c1826,
  veinBase: 0xe8ddc3,
} as const;

/** Element hues (GDD §6): sumi black, malachite, cinnabar, ochre, pearl. */
export const HUE_COLORS: ReadonlyArray<number> = [
  0x23232b, // Water — black sumi
  0x397a58, // Wood — malachite green
  0xbf3f2c, // Fire — cinnabar vermilion
  0xa9713c, // Earth — ochre
  0xcfc7b2, // Metal — shell white, pearl-gold
];

const TIER_MUL = [1.0, 0.975, 0.95];

/** Per-tile value jitter so the paper reads hand-made, not tiled. */
function tileJitter(x: number, y: number): number {
  const h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
  return 1 + ((h % 13) - 6) / 320;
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
      hex = mixHex(COLORS.rock, COLORS.paperMid, 0.25 + 0.1 * (2 - tier) / 2);
      break;
    case Terrain.Grove:
      hex = mixHex(COLORS.grove, COLORS.paperLight, 0.3);
      break;
    case Terrain.Spring:
      hex = mixHex(COLORS.spring, COLORS.paperLight, 0.35);
      break;
    case Terrain.River:
      // wet-paper channel bed; the ink ribbon drawn on top carries the color
      hex = mixHex(0xd9d2bf, COLORS.paperMid, 0.35 + 0.1 * (1 - tier / 2));
      break;
    case Terrain.Reed:
      hex = mixHex(COLORS.reed, COLORS.paperLight, 0.2);
      break;
    case Terrain.Mist:
      hex = COLORS.mist;
      break;
    case Terrain.Well:
      hex = COLORS.well;
      break;
    case Terrain.Inkstone:
      hex = 0x1d1a22;
      break;
    case Terrain.Vein: {
      const hue = world.veinHue[i];
      const hueHex = hue < HUE_COLORS.length ? HUE_COLORS[hue] : COLORS.rock;
      hex = mixHex(hueHex, COLORS.veinBase, 0.55);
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
