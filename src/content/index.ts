/**
 * Content registry. Parsing happens at import time: a malformed JSON file
 * fails fast at boot / CI instead of leaking bad data into the sim.
 */

import rawBiomes from './biomes.json';
import rawFlow from './machines.json';
import {
  biomesFileSchema,
  flowFileSchema,
  hueFromName,
  type Biome,
  type FlowTuning,
} from './schema';
import { ElementHue } from '../sim/world';

const biomesFile = biomesFileSchema.parse(rawBiomes);
const flowTuning: FlowTuning = flowFileSchema.parse(rawFlow);

export const BIOMES: ReadonlyArray<Biome> = biomesFile.biomes;

/** Machine/flow tuning table (Session 2) — parsed at import, fail-fast. */
export const FLOW: FlowTuning = flowTuning;

export function getBiome(id?: string): Biome {
  if (id) {
    const found = BIOMES.find((b) => b.id === id);
    if (!found) throw new Error(`Unknown biome id: ${id}`);
    return found;
  }
  return BIOMES[0];
}

/** Resolve a biome's hue names into ElementHue values. */
export function biomeHues(biome: Biome): ElementHue[] {
  return biome.hues.map(hueFromName);
}
