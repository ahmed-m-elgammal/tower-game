/**
 * Content registry. Parsing happens at import time: a malformed JSON file
 * fails fast at boot / CI instead of leaking bad data into the sim.
 */

import rawBiomes from './biomes.json';
import { biomesFileSchema, hueFromName, type Biome } from './schema';
import { ElementHue } from '../sim/world';

const biomesFile = biomesFileSchema.parse(rawBiomes);

export const BIOMES: ReadonlyArray<Biome> = biomesFile.biomes;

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
