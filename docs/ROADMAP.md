# Roadmap — six sessions to production grade

Traceability: every item cites its GDD section. Session 1 is done; each later
session ends with green CI, a pushed commit, and a runnable build.

## Session 1 — Foundation ✅ (this commit)

Goal: everything future sessions build on, production-grade from day one.

- Repo scaffold: Vite + TypeScript strict + Vitest + ESLint + Prettier + GitHub Actions CI (§18.1)
- Deterministic core: sfc32 stream RNG, fixed 30 Hz loop with catch-up cap, FNV snapshot hashing (§18.2)
- Tile-grid world model: terrain enum, 3 elevation tiers, typed arrays (§12.1)
- Full seeded Panel generation pipeline with validation + deterministic retry (§12.2)
- Five launch biomes as Zod-validated content, incl. scouting-report data (§12.3)
- Gray-box renderer: tilted ortho camera, instanced ink tiles + edge linework, accents, hover, pan/zoom (§16.1, §15.5 subset)
- HUD shell: seed/biome/hues/coverage readout, tick + fps, toast marginalia (§15.1 subset)
- 35 tests: RNG/noise/loop/hash determinism + 12 mapgen invariants; live browser determinism check

## Session 2 — Ink flow economy ✅

Goal: the factory. One substance, flowing.

- ✅ bitECS integration; entity model for drops and machines (§18.1)
- ✅ Channel laying by drag, 4 tiles/s drop travel, 3 drops/s capacity, Conduit upgrade (§7.2)
- ✅ Back-pressure: queueing, machine stalls, leak Puddles as lures (§7.2)
- ✅ Machines in the Toolbox: Kiln (Soot ~120/tile), Quarry (vein pools 300–900), Grinder (1 water + 1 pigment → 1 ink, 1 s), Vat (40/hue), Inkstone starter Vat + spring trickle (§7.1, §7.4)
- ✅ Splitters (even split), Filters (hue pass-through), Sluices (hero-toggleable), Dew Lures (§7.2)
- ✅ Seats "Sip & Shift": +2 Charge per same-hue drop (cap 6, 2/s), Shift 0.4 downstream, Harmony +15%, Perfect Cycle +30%/0.6 (§7.3)
- ✅ Drop-flow Web Worker + budget sim tick ≤ 4 ms (§18.2)
- ✅ Playwright smoke test; sim soak test (600 drops, hash stability)

## Session 2c — Game feel and mobile ✅

Goal: the same factory, but it moves, splashes and responds like a real game —
and plays on a phone. Presentation-only; the deterministic sim is untouched.

- ✅ FX layer (`src/render/fx.ts`): pooled splashes, sparkles, ripples, puffs,
  heal/erase poofs, floating brush marginalia, ambient ink motes + petals,
  screen shake, vignette flash — all driven by FlowSnapshot events
- ✅ Drop squash & stretch along travel direction + bob; machine idle
  animations (grinder activity spin, kiln ember + smoke, quarry bob, Vat
  wobble, Sluice glide, Seat charge pulse, stall shiver) and spawn pop
- ✅ Camera: eased zoom (wheel/pinch/buttons), leak shake kicks
- ✅ HUD juice: count-up stock chips with pop + "+N", shimmering ink gauge,
  affordability dimming, stamp-in tool selection, brush-tilt toasts
- ✅ Touch support: one finger = tool, two fingers = pinch + pan, long-press =
  rotate/cancel (+haptics), deferred tap actions, mobile action bar
  (pan/zoom/rotate/demo/surge/fullscreen), responsive phone layout,
  `touch-action`/`overscroll` guards, relative asset base
- ✅ Deploy: GitHub Pages workflow (`.github/workflows/deploy.yml`), Playwright
  touch/gesture + FX verification scripts (`scripts/*-check.mjs`)

## Session 3 — The Brush and the Bleed

Goal: first full combat loop on one Panel.

- Hero controller: WASD move, Stroke 3-hit chain, Tint, Mark (max 3, 5 s, +25%), Dash (Flying White), Interact patch/sluice/erase, Presence +15%, Heart 100 / Faint, Inkstone Integrity 20 (§8.1)
- Statuses and reactions: Soaked/Rooted/Scorched/Silted/Brittle + Mire/Steam/Overgrowth/Melt/Prune (§10.1)
- Appetite flow fields (Dijkstra per appetite, 4 Hz recompute in worker), value − 0.5×path cost, hysteresis (§11.1)
- Blots faction complete: Drip, Smudge, Pool, elite Spill (§11.2)
- Surge Director MVP: surge decks, Forecast (next 2), Approach Patterns, Threat budget (§11.3)
- Call Early, Omens (subset), Panel win/lose, Critic's Review stub (§13.2)
- The Calligrapher + starter deck wired as data (§8.2, §9.5)

## Session 4 — The Deck

Goal: cards drive towers and the hand cycles.

- Deck state machine: 5-hand, 7 s draws, Study refill, Rewash 4 s, Fold, Smudge, Redaction (§9.1)
- Glyph costs paid by hue from Vat stock; glyph ledger (destroy = lost card, Erase = refund) (§9.1)
- 15-glyph roster with fixed targeting personalities (§10.3)
- 8 core radicals + 4 Tinctures, sockets (§9.3)
- Dip (5) and Technique (shared 20) cards; Innate Machine cards + Toolbox integration (§9.2)
- Breath: Crowded/Open, 3-tile radius (§7.6)
- Card Press: 10 surplus → 1 draw (§7.5)
- Deck pruning UI + Re-ink branches stub (§9.4)

## Session 5 — The Scroll

Goal: a full run, start to Hakushi.

- Scroll route map: 5 Panels + nodes; scouting reports per node (§13.1)
- Node types: Siege/Harvest/Elite Panels, Teahouse, Workshop, Hermit events (§13.1, §13.7)
- Rewards: 1-of-3 drafts, Gold Leaf, Seals (~15 at first), hero Boons (§13.2, §13.6)
- Erasers + Thirst factions complete with counter-tags (§10.2, §11.2)
- Surge Director full: adaptive counter-weighting, Pressure ladder rules 1–10 (§11.3, §13.4)
- Bosses: Mother Pool, Drought Dragon, Tide Serpent, Great Eraser, Magistrate, Hakushi (§11.4)
- Biome rules: Mirror Marsh tides, Frost Plain freeze, The Blank painting (§12.3)
- Saves: versioned JSON at every node (§18.2); solver-bot map validation replaces flood-fill (§12.2 step 8)
- Critic's Review full scoring (Harmony/Breath/Thrift/Integrity) and Gallery archive stub (§13.2, §13.3)

## Session 6 — Production polish and release

- Wet-canvas visual layer: half-res ping-pong, diffusion-advection, brush-stroke ribbons, flying white (§16.2) — visual only, never gameplay authority
- Ink shading: 5-band toon ramp, wet-edge rim, inverted-hull outlines, 12 fps line boil (§16.2)
- Pentatonic factory audio: notes per drop, reaction chords, broken-chain dissonance, adaptive layers (§16.3)
- Onboarding: scripted Panel 1, one system per Surge, brush marginalia (§15.4)
- Accessibility: shape/pattern language, high-contrast mode, Scribe Mode, rebinding (§15.5)
- Performance: quality tiers, ≤300 draw calls, mobile check (§16.2 budgets)
- Replay-hash CI across Chromium/Firefox/WebKit; nightly headless bot smoke (§18.2)
- Release: itch.io/preview deploy of the free web demo (Panels 1–2), tag v0.1.0, changelog, known-issues doc (§17)

## Ground rules every session

1. Pillar Test before scope: a feature must touch ≥2 of the four genres and use the Wheel, or it is cut (§18.4).
2. No inflated stats: difficulty from counts/patterns/tags, never multipliers (§3).
3. Every session: green CI, tests for new systems, deterministic re-verified, pushed to `main`.
