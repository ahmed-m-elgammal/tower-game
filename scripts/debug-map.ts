import { generateMap } from '../src/sim/mapgen';
import { getBiome } from '../src/content';
import { Terrain } from '../src/sim/world';

const biomeId = process.argv[2] ?? 'bamboo-hollow';
const seed = Number(process.argv[3] ?? 20261129);
const biome = getBiome(biomeId);
const map = generateMap({ seed, biome });
const { world, meta } = map;
const counts: Record<string, number> = {};
for (let i = 0; i < world.tiles; i++) {
  const name = Terrain[world.terrain[i]];
  counts[name] = (counts[name] ?? 0) + 1;
}
console.log('attempt:', meta.attempt);
console.log('coverage meta:', JSON.stringify(meta.coverage));
for (const [k, v] of Object.entries(counts)) {
  console.log(k.padEnd(9), String(v).padStart(6), `${((100 * v) / world.tiles).toFixed(1)}%`);
}
