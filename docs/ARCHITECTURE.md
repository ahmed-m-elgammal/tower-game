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

## Flow economy (Session 2, GDD §7)

`src/sim/flow.ts` runs the whole factory on bitECS (`src/sim/ecs.ts`):
components `Drop`, `Machine`, `Puddle` in SoA typed arrays, iterated in dense
creation order (independent of eid recycling). Channel state lives in per-tile
typed arrays (`chan`, `chanDir`, `lastAdmit`, `machAt`, `waitingCount`).

- **Movement**: drops advance `prog` through their tile at 4 tiles/s
  (×1.25 entering a lower tier); the overshoot carries into the next tile so
  no motion is lost. On arrival the tile's exit is resolved (machine-aware:
  filters divert, splitters round-robin, sluices block) and entry is
  attempted; a rejected entry marks the drop waiting (`st=1`) — the
  back-pressure queue producers stall against.
- **Capacity**: plain channel tiles admit one drop per 1/3 s (1/6 s with the
  Conduit upgrade, tier 2), enforced by a per-tile `lastAdmit` timestamp.
- **Machines intercept on entry**: Vats absorb ink (40 per hue) and pass
  everything else; Grinders buffer water + one pigment and grind every 1 s;
  Seats sip their own hue (+2 Charge, cap 6, 2/s gate) and accumulate Shift;
  Kilns/Quarries drain claimed grove/vein pools. Producer timers count
  integer ticks (f32-exact — no float drift).
- **Substances** (`src/sim/substances.ts`): raw Water, five inks, five
  pigments; `PIGMENT_TO_INK` encodes the palette pairing (Cinnabar→Fire,
  Malachite→Wood, ...).
- **Seat bonuses** (`recomputeSeats`, on structure edits): deterministic
  downstream walk over channel dirs/splitters finds seat chains; ≥3 in
  generation order → Harmony (fireMul 1.15); a closed ring of five in order →
  Perfect Cycle (fireMul 1.3, shift 0.6).
- **Commands** (`lay/place/erase/conduit/toggle/rotate/patch/damage` + the
  dev-only `grant`) are validated and applied synchronously from the message
  queue — replays are seed + command log; `hash()` folds channels, machine
  scalars, drop bit-patterns, puddles and stock totals with FNV-1a.
- **Worker**: `src/worker/sim.worker.ts` owns a FlowSim + FixedStepLoop
  (setInterval pump) and posts a snapshot per tick; `chan`/`chanDir` ship only
  when `structureRev` changed. `src/worker/client.ts` falls back to an inline
  FlowSim with the same tick order (identical hashes) when workers fail.
- **Presentation** (`src/render/flowView.ts`): ribbons per adjacent channel
  pair (Chaikin strips shared with the river renderer), direction chevrons,
  conduit gold rings, instanced drops with a paper rim (squash & stretch from
  frame-to-frame velocity), low-poly machine accents (kiln ember, spinning
  grinder/quarry crystals, vat fill, sluice bar, seat charge glow), growing
  puddles, and channel/machine build ghosts.
- **FX layer** (`src/render/fx.ts`, presentation-only): preallocated pools of
  sprite particles, ground ripples and canvas-text marginalia. `app.ts` maps
  FlowSnapshot events (`Leaked`, `Sipped`, `Built`, `Patched`, `Rejected`,
  `Ground`, ...) to FX calls; `flowView.ts` spawns kiln smoke. Screen shake
  decays exponentially and offsets the camera after `rig.update()`.
- **Input** (`src/render/input.ts`): one pointer pipeline for mouse + touch —
  single pointer drives the active tool (touch taps act on release so a
  long-press can rotate/cancel), two pointers pinch-zoom + pan the Paper,
  right-click stays the desktop secondary action.
- **Camera** (`src/render/camera.ts`): zoom writes a smoothed target;
  `update(dtMs)` eases toward it (frame-rate independent), pan clamped to the
  Panel.

Session 2 budget: the 600-drop soak averages well under the 4 ms/tick ceiling
(tests/soak.test.ts).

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

## Session 2 decisions & trade-offs

- **Substance enum, not hue enum**: raw water, five inks and five pigments are
  distinct substances; Vats pass water/pigments through ("take what they
  want") which keeps the GDD's mixed-line rule honest.
- **1 drop = 1 unit**: a grove tile yields ~120 Soot drops, a vein 300-900 —
  consistent with GDD §7.1 numbers and §7.7's 1.4-1.8x supply band.
- **Inkstone trickle interpreted literally**: the starter Vat tops up 1 Black
  per 6 s (soft-lock protection); it respects the 40-per-hue cap.
- **Uphill channels are rejected** until the Pump card exists (Session 4);
  downhill +25% applies to the tile being entered.
- **Tail-aim rule**: a drag's last tile aims along the last step only when it
  had no direction — closing a drag can complete a ring without erasing flow.
- **Machines keep the tile's existing channel direction** on placement; the
  Rotate tool is the explicit re-aim. Terminal Vats are line ends
  (pass-through drops queue there instead of bouncing).
- **Splitter even-split** = deterministic round-robin over connected outputs
  (fixed E/S/W/N order, entry side excluded); the cursor advances only on
  successful sends.
- **Perfect Cycle simplification**: detected as a closed downstream seat chain
  of five in generation order (loops through splitters count via their
  primary output). Harmony runs need three consecutive generation-ordered
  seats.
- **Producer timers count integer ticks** (30 Hz), exact in f32 — float
  accumulation drift was producing off-by-one-tick emissions.
- **Dismantle refunds half** the Black cost; Vat contents are lost when
  destroyed (GDD §7.4). The dev-only `grant` command exists for the demo and
  smoke tests; production play never tops up ink (Scroll rewards, Session 5).
- **Snapshot discipline**: snapshots carry drop positions, machine views,
  puddles, stock and events every tick; the large channel arrays ship only
  when `structureRev` changes. The renderer rebuilds static geometry on that
  revision.
- **bitECS + dense lists**: components live in bitECS SoA arrays, but systems
  iterate order-stable dense id lists so determinism never depends on eid
  recycling internals.
