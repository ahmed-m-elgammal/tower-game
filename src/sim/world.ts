/**
 * The Paper: tile grid and world state (GDD §12.1).
 *
 * A Panel is a 96×54 tile grid (72×40 to 128×72 by biome) with three
 * elevation tiers. State lives in typed arrays so the sim stays allocation-
 * free per tick and is trivially hashable for replay determinism.
 */

export enum Terrain {
  Paper = 0,
  Rock = 1,
  /** Pine Grove — burns in a Kiln for Soot (~120 units per tile, GDD §7.1). */
  Grove = 2,
  /** Pigment Vein — mined by a Quarry (300–900 units per vein, GDD §7.1). */
  Vein = 3,
  /** Infinite Water source (GDD §7.1). */
  Spring = 4,
  /** Needs Aqueduct spans to cross (GDD §7.7). */
  River = 5,
  /** Slows enemies and construction (GDD §7.7). */
  Reed = 6,
  /** Hides tiles until revealed (GDD §7.7). */
  Mist = 7,
  /** Enemy spawn (GDD §12.2). */
  Well = 8,
  /** Player heart: Integrity 20; also the starter Vat (GDD §7.4, §8.1). */
  Inkstone = 9,
}

/** The Five Phases (GDD §6). Order is the generation cycle. */
export enum ElementHue {
  Water = 0,
  Wood = 1,
  Fire = 2,
  Earth = 3,
  Metal = 4,
}

export const ELEMENT_NAMES: ReadonlyArray<string> = ['Water', 'Wood', 'Fire', 'Earth', 'Metal'];

export interface Vec2 {
  x: number;
  y: number;
}

export class World {
  readonly width: number;
  readonly height: number;
  readonly tiles: number;

  /** Terrain enum per tile. */
  readonly terrain: Uint8Array;
  /** Elevation tier 0..2 (GDD §7.7: three tiers). */
  readonly elevation: Uint8Array;
  /** ElementHue for Vein tiles; 255 elsewhere. */
  readonly veinHue: Uint8Array;
  /** Remaining pigment units per Vein tile (S2 manages per-vein pools). */
  readonly veinAmount: Uint16Array;
  /** Remaining Soot units per Grove tile (~120, GDD §7.1). */
  readonly groveAmount: Uint16Array;

  constructor(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error('World: invalid dimensions');
    this.width = width;
    this.height = height;
    this.tiles = width * height;
    this.terrain = new Uint8Array(this.tiles);
    this.elevation = new Uint8Array(this.tiles);
    this.veinHue = new Uint8Array(this.tiles).fill(255);
    this.veinAmount = new Uint16Array(this.tiles);
    this.groveAmount = new Uint16Array(this.tiles);
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Manhattan distance on the grid (GDD §12.2 distances). */
  static manhattan(ax: number, ay: number, bx: number, by: number): number {
    return Math.abs(ax - bx) + Math.abs(ay - by);
  }

  /**
   * Passability for connectivity validation (GDD §12.2 step 8).
   * Rivers are treated as passable because Aqueduct spans can cross them;
   * Rock is not passable. Session 2 adds construction rules on top.
   */
  isPassable(i: number): boolean {
    return this.terrain[i] !== Terrain.Rock;
  }
}
