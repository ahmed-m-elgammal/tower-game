/**
 * Global tunables for Sumi Warden.
 *
 * GDD §18.2: all stats are data-driven; nothing gameplay-critical is hard-coded
 * deep inside systems. Central constants live here; per-biome content lives in
 * src/content/biomes.json; per-card / per-glyph stats arrive in Session 4.
 */

/** Fixed simulation step. The renderer interpolates between ticks (GDD §18.1). */
export const SIM_HZ = 30;
export const SIM_STEP_MS = 1000 / SIM_HZ;

/** Max sim ticks executed in a single frame before the backlog is dropped. */
export const MAX_CATCH_UP_STEPS = 5;

/** Default seed so the demo page is reproducible. `?seed=` overrides it. */
export const DEFAULT_SEED = 20261129;
