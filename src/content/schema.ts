/**
 * Typed content schemas (GDD §18.1: typed JSON schemas with Zod).
 * Biomes now; glyphs/cards/seals join in Sessions 4–5.
 */

import { z } from 'zod';
import { ElementHue } from '../sim/world';

const hueNameSchema = z.enum(['water', 'wood', 'fire', 'earth', 'metal']);

export const HUE_BY_NAME: Readonly<Record<string, ElementHue>> = {
  water: ElementHue.Water,
  wood: ElementHue.Wood,
  fire: ElementHue.Fire,
  earth: ElementHue.Earth,
  metal: ElementHue.Metal,
};

export function hueFromName(name: string): ElementHue {
  const hue = HUE_BY_NAME[name];
  if (hue === undefined) throw new Error(`Unknown hue name: ${name}`);
  return hue;
}

export const biomeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Difficulty tier 1–5 (GDD §12.4). */
  tier: z.number().int().min(1).max(5),
  /** Tile grid [width, height], GDD §12.1 range 72×40 .. 128×72. */
  grid: z.tuple([z.number().int().min(72).max(128), z.number().int().min(40).max(72)]),
  /** Pigment hues offered by this biome — 3 or 4 of the 5 (GDD §7.1). */
  hues: z.array(hueNameSchema).min(3).max(4),
  /** Whether Pine Groves (Soot) are present. */
  soot: z.boolean(),
  /** Fraction of paper tiles turned to Reeds. */
  reeds: z.number().min(0).max(0.2),
  /** Target Mist fraction (GDD §12.2 step 7: obstacles+mist ≈ 15%). */
  mist: z.number().min(0).max(0.15),
  /** River density multiplier (Mirror Marsh floods, Frost Plain freezes). */
  rivers: z.number().min(0).max(1.5),
  /** Mountain ridge strength 0–1. */
  mountain: z.number().min(0).max(1),
  /** [min, max] Well count (GDD §12.2 step 4: 2–4 Wells). */
  wells: z.tuple([z.number().int().min(2).max(4), z.number().int().min(2).max(4)]),
  /** Factions that spawn here (GDD §11.2). */
  factions: z.array(z.string()).min(1),
  /** One-line scouting-report flavor shown on the Scroll later. */
  blurb: z.string().min(1),
});

export type Biome = z.infer<typeof biomeSchema>;

export const biomesFileSchema = z.object({
  biomes: z.array(biomeSchema).min(1),
});

// ---------------------------------------------------------------------------
// Machine / flow tuning (Session 2, GDD §7.1–§7.4, §18.2 data-driven mandate)
// ---------------------------------------------------------------------------

const positive = z.number().positive();
const nonNeg = z.number().nonnegative();

export const machineKindNameSchema = z.enum([
  'kiln',
  'quarry',
  'grinder',
  'vat',
  'sluice',
  'splitter',
  'filter',
  'dewLure',
  'seat',
]);

export const flowTuningSchema = z.object({
  drop: z.object({ speed: positive, maxDrops: z.number().int().positive() }),
  channel: z.object({
    costPerTile: nonNeg,
    capacityPerSecond: positive,
    conduitCapacityPerSecond: positive,
    conduitUpgradeCost: nonNeg,
    downhillSpeedMul: positive,
    reedCostMul: positive,
  }),
  machines: z.object({
    kiln: z.object({ cost: nonNeg, emitInterval: positive, tileYield: positive, claimRadius: positive }),
    quarry: z.object({ cost: nonNeg, emitInterval: positive }),
    grinder: z.object({ cost: nonNeg, grindTime: positive, bufferCap: positive }),
    vat: z.object({ cost: nonNeg, capacityPerHue: positive }),
    sluice: z.object({ cost: nonNeg }),
    splitter: z.object({ cost: nonNeg }),
    filter: z.object({ cost: nonNeg }),
    dewLure: z.object({ cost: nonNeg, puddleRadius: positive, lureStrength: positive }),
    seat: z.object({
      cost: nonNeg,
      sipCharge: positive,
      chargeCap: positive,
      sipInterval: positive,
      shiftPerSip: positive,
      harmonyFireMul: positive,
      cycleFireMul: positive,
      cycleShiftPerSip: positive,
      cycleChainLength: positive,
    }),
  }),
  springs: z.object({ emitInterval: positive }),
  inkstone: z.object({
    trickleInterval: positive,
    patchCost: nonNeg,
    dismantleRefund: z.number().min(0).max(1),
  }),
  puddle: z.object({ growthPerSecond: nonNeg, maxRadius: positive, lureStrength: positive }),
});

export type FlowTuning = z.infer<typeof flowTuningSchema>;

export const flowFileSchema = z.object(flowTuningSchema.shape);
