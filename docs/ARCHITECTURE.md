# Architecture

## Layers (GDD §18.2)

```
┌────────────────────────────────────────────────────────────┐
│  Sim (headless, deterministic, 30 Hz fixed step)           │
│  typed arrays · seeded sfc32 streams · zero DOM            │
└──────────────┬─────────────────────────────────────────────┘
               │ state snapshots (typed arrays + meta)
┌──────────────▼─────────────────────────────────────────────┐
│  Presentation (three.js)                                   │
│  tilted ortho camera · instanced tiles · accents           │
└──────────────┬─────────────────────────────────────────────┘
               │ event bus (HUD updates, toasts)
┌──────────────▼─────────────────────────────────────────────┐
│  UI (DOM overlay)        Audio (Session 6, Tone.js)        │
└────────────────────────────────────────────────────────────┘
```

The sim never reads the DOM or wall clocks: `FixedStepLoop.advance(dtMs)` is fed
by rAF in the client, or by a script in tests / nightly bots. Presentation
interpolates between ticks with the loop's alpha. This is what makes replays
(seed + input log), replay-hash CI, and headless balance bots possible.

## Determinism contract

| Rule                                          | Implementation                                                                                                                                             |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One seed per run, streams per system          | `createRng(seed, stream)` — splitmix32 derives stream state, sfc32 generates. Streams: `map:<attempt>` (Session 1); `director`, `rewards`, `combat` follow |
| Integer tile coordinates                      | `World.idx(x, y)`, Manhattan distances                                                                                                                     |
| No float-dependent branching across platforms | sim logic uses integer math, thresholds and typed arrays; floats only seed noise for _content generation_ which is hash-checked per platform in CI         |
| Snapshot hashing                              | FNV-1a ×2 (`hash.ts`) over typed arrays + meta scalars                                                                                                     |
| Reproducibility gates                         | `tests/mapgen.test.ts` (hash equality), `tests/determinism.test.ts` (loop+rng probe), live browser check via `window.__sumi.mapHash()`                     |

Float caveat: `hashScalars` folds int32s only; world array hashes fold with
`Math.imul` (int32 ops). fBm/Perlin floats participate in _comparisons_
(quantile thresholds) — identical IEEE doubles across JS engines, so map hashes
are stable cross-browser.

## Panel generation (GDD §12.2)

`src/sim/mapgen.ts` runs the seeded pipeline:

1. **Height field** — fBm + ridged multifractal; tiers via quantile thresholds
   (guaranteed tier mix, biome `mountain` weights ridge influence).
2. **Rivers** — flow accumulation over height-sorted tiles; threshold scales
   with map area and biome `rivers`.
3. **Inkstone** — spiral search for a flat 3×3 at ~30%/50% of the grid; 5×5
   pad is flattened, cleared and protected.
4. **Wells** — 2–4 on right/top/bottom edges, Manhattan ≥ 36 from Inkstone,
   ≥ 18 apart.
5. **Springs** — one guaranteed within Manhattan 14, 1–2 more spaced.
6. **Pigments** — biome hue table (3–4 of 5); vein random-walk clusters,
   amounts 300–900; richest vein anchors near a Well (greed-versus-risk), one
   vein anchors within 20 of the Inkstone; Soot groves if `biome.soot`.
7. **Obstacles** — reeds by fraction, mist by noise quantile (exact target
   fraction), rock patches by mountainousness; total rock+mist+grove coverage
   adjusted into the 10–22% band (~15% nominal, GDD step 7).
8. **Validation** — flood-fill from the Inkstone (Rock impassable; Rivers
   passable as future Aqueduct spans); all wells/springs/vein/grove sites must
   be reachable; reachable-fraction ≥ 86%. Failures retry deterministically
   with stream `map:<attempt+1>` (max 8 attempts).

A generated map exposes `meta` (scouting report data for the future Scroll) and
a `hash` digest. Session 5 replaces the flood-fill with a solver bot that
attempts a minimal viable defense within a budget band.

## Content pipeline

`src/content/biomes.json` + Zod schema, parsed at import (fail-fast). Session 4
adds `glyphs.json`, `cards.json`; Session 5 adds `seals.json`, `heroes.json` —
all through the same pattern. Hot reload via Vite is free.

## Rendering notes (gray-box scope)

- One `InstancedMesh` for terrain tiles (per-instance color = terrain ×
  elevation shade × hash jitter) and one for the dark edge underlay that gives
  the hand-inked grid line.
- 3D accents: Inkstone slab + seal rim, Well rings, Spring discs, Vein stones
  (element hue), Grove discs, landmark seal-stones.
- Orthographic camera tilted 35°, pan/zoom clamped to the Panel.
- Session 6 replaces the color pass with the NPR pipeline: 5-band toon ramp,
  wet-edge rim, inverted-hull outlines with line boil, half-res wet-canvas
  ping-pong (visual only — GDD §16.2 point 3).

## Testing strategy

| Layer       | Test                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------ |
| RNG streams | determinism, stream separation, range contracts                                            |
| Noise       | determinism, bounds                                                                        |
| Loop        | tick counts, fractional-dt accumulation, catch-up cap, alpha                               |
| Hash        | stability, sensitivity                                                                     |
| Mapgen      | 12 invariants across all 5 biomes × multiple seeds, incl. independent BFS re-validation    |
| Determinism | end-to-end loop+rng probe: frame-batching invariance, seed sensitivity, 10k-tick stability |

Session 2 adds Playwright smoke tests (dev server boot, HUD presence) and
headless sim soak tests (long runs, hash stability).

## Session 1 decisions & trade-offs

- **Rivers passable in validation**: Aqueduct spans exist in the GDD (§7.7), so
  connectivity treats rivers as crossable. Construction rules will enforce the
  real cost in Session 2.
- **Per-tile vein amounts mirror the vein pool**: Session 2 moves to per-vein
  pools managed by Quarries.
- **Mist as a terrain enum value**: simplest correct model now; the wet-canvas
  layer will render it, and reveal logic may split it into an overlay mask.
- **noUncheckedIndexedAccess off**: revisit after Session 3 (entity-heavy code)
  — strict mode, noUnused*, noImplicitOverride are all on.
- **bitECS deferred to Session 2**: entities (drops, enemies) arrive with the
  flow graph; typed arrays already power the tile grid.
