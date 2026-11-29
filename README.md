# Sumi Warden — 墨守

_A tower-defense roguelike where the factory is the battlefield, the deck is the toolbox, and you are the brush._

You are a wandering calligrapher-warrior who paints a defense onto a scroll. Ink flows through channels you lay, feeds the glyph-towers seated along them, and pays for the cards in your hand — while you fight in the middle of it all. The enemy is the Bleed: wet, hungry ink that hunts anything damp, which means it hunts your factory.

![CI](https://github.com/ahmed-m-elgammal/tower-game/actions/workflows/ci.yml/badge.svg)

**Play the demo:** <https://ahmed-m-elgammal.github.io/tower-game/> — every push to `main` rebuilds and redeploys it (`.github/workflows/deploy.yml`).

Full design: [`docs/GDD.md`](docs/GDD.md) · Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Plan: [`docs/ROADMAP.md`](docs/ROADMAP.md)

## Status — Session 2 of 6 complete (+ game-feel & mobile pass)

| Session | Scope | State |
| ------- | ----- | ----- |
| 1       | Foundation: deterministic sim core, procedural Panel generation, ink gray-box renderer, CI | shipped |
| 2a      | Art pass: full sumi-e asset set, washi paper tiles, ink-channel ribbons, painted HUD, demo surge | shipped |
| 2b      | Ink flow economy: bitECS drops & machines, drag channels, back-pressure, Kiln/Quarry/Grinder/Vat, splitters/filters/sluices, Sip & Shift seats, flow worker, Playwright smoke | shipped |
| **2c**  | **Game feel & mobile: FX particle layer, drop squash & stretch, machine idle animations, camera shake + smoothed zoom, HUD juice (count-up stock chips, affordability dimming), touch controls (pinch/two-finger pan/long-press/mobile bar), GitHub Pages deploy** | shipped |
| 3       | Hero kit, statuses & reactions, Blots faction, Surge Director, one playable Panel | planned |
| 4       | The deck: hand cycle, glyph/radical/dip/technique cards, Card Press, Breath | planned |
| 5       | Run structure, wet-canvas shader, pentatonic audio, onboarding, packaging | planned |

### The feel pass (Session 2c, presentation-only)

Everything below reads sim events; the deterministic sim is untouched.

- **FX layer** (`src/render/fx.ts`): pooled ink splashes, sparkle bursts,
  expanding ripples, smoke puffs, erase/heal poofs, rising brush marginalia
  ("+Charge", "vat full"), ambient ink motes and drifting petals, screen
  shake and a vignette flash for leaks and refusals.
- **Drops** squash and stretch along their travel direction and bob on the
  Paper; machines idle-animate (grinder rolls with buffered work, kiln embers
  flicker + smoke, quarry crystals bob, Vat fills wobble, Sluice bars glide,
  Seats pulse with charge, stalled machines shiver red) and pop in with an
  ease-out-back stamp when placed.
- **Camera**: wheel/pinch zoom eases toward its target; leaks kick the camera.
- **HUD**: Vat-stock chips count up and pop on gains with "+N" marginalia, the
  ink gauge shimmers, unaffordable toolbox rows grey out, toasts land on a
  brush-stroke tilt.
- **Touch**: one finger uses the active tool, two fingers pinch-zoom and pan,
  long-press rotates/cancels (with haptics where supported), and a mobile bar
  (pan toggle, zoom, rotate/cancel, demo build, surge, fullscreen) appears on
  coarse-pointer devices. Layout adapts down to phones; `touch-action: none`
  and `overscroll-behavior: none` keep the Paper from fighting the browser.

### The asset set (Session 2)

Every sprite is generated in the sumi-e art direction of the key art, then
processed into game-ready form (see "Art pipeline" below):

- **World** — washi paper texture (per-tile UV patches), two parallax mountain
  layers, maple/sakura trees, torii, five-story pagoda, arched bridge, pine
  rocks, reeds, mist veils.
- **Towers on the map** — ink well (spawn points), water pavilion, bamboo
  watchtower, fire shrine, stone earth tower, gold armillary (each seated on
  its pigment vein), inkstone heart with brush (the player base).
- **The Bleed (demo)** — glossy ink blots, a burning blot, paper-white ghosts;
  they march the nearest ink channel with squash-and-stretch and leave drying
  ink trails (`E` toggles the surge).
- **The hero** — the wandering painter, striding and painting ink swirls.
- **Channels** — rivers render as continuous dark ink ribbons (Chaikin-smoothed
  strips with five-tone vertex shading), decorated with brush strokes and gold
  drops, exactly like the key art's walkways.
- **UI** — scroll wave banner, brush-tool scroll, element banners, Five-Phases
  wheel, five washi element cards (Water / Wood / Fire / Earth / Ink), hearts,
  ink gauge.

### The flow economy (Session 2)

One substance — ink — flows through the factory (GDD §7):

- **Channels** are painted by dragging (1 Black per tile, +25% downhill,
  uphill waits for the Session-4 Pump). Plain tiles admit 3 drops/s; the
  Conduit upgrade doubles that.
- **Substances**: raw water (springs), five pigments (Soot, Cinnabar,
  Malachite, Ochre, Gofun) and five inks — the only thing Vats, glyphs and
  cards accept. A **Grinder** pairs one water + one pigment into one ink drop
  (1 s). Mixed hues share a line: consumers take what they want, the rest passes.
- **Machines** (Toolbox, paid in Black): Kiln burns grove tiles (~120 Soot per
  tile, then the tile turns to ash), Quarry drains vein pools (300-900),
  Grinder, Vat (40 drops per hue), Splitter (even split), Filter (pass-hue
  straight, rest sideways), Sluice (open/closed), Dew Lure (deliberate puddle
  lure), and the **Glyph Seat**.
- **Back-pressure**: full line ends and closed Sluices queue drops; producers
  (kilns, quarries, grinders, seats) stall when their tile is blocked. Nothing
  spills unless something is damaged - damaged tiles leak into **Puddles**
  that act as lures until patched (1 Black).
- **Sip & Shift seats** (§7.3): a Seat sips its own hue (+2 Charge, cap 6,
  max 2 drops/s) and exhales 0.4 drops of the next hue in the generation
  cycle downstream. Three or more generation-ordered seats on one line gain
  **Harmony** (+15% fire rate); a closed ring of five in order is a **Perfect
  Cycle** (+30% and Shift 0.6).
- **The flow sim runs in a Web Worker** (inline fallback with identical
  hashes); snapshots drive the renderer with interpolated drops. Determinism
  is hash-checked, including a 600-drop soak well under the 4 ms/tick budget.

### Art pipeline

`scripts/gen_sumi_assets.sh` (prompts, batched) → `scripts/process_sumi_assets.py`
(border-connected white→alpha matting, trim, resize, icon-sheet slicing) →
`public/assets/**`. Raw generations stay out of the repo (`artgen/` is
git-ignored); the processed set is ~10 MB. Sprites render as camera-facing
billboards tuned for the tilted ortho view; software renderers (headless CI)
automatically drop pixel ratio.
## Quick start

```bash
npm install
npm run dev        # http://localhost:5173  (?seed=1234&biome=pine-cliffs)
npm test           # determinism + mapgen invariant suite
npm run typecheck  # strict TS, both configs
npm run lint       # eslint (typescript-eslint, strict)
npm run build      # production bundle to dist/
npm run preview    # serve the production build
npm run test:e2e   # Playwright smoke (boot, demo factory, damage/patch)
```

Controls (desktop): drag / WASD pan · wheel zoom · `1-9/0/Q/P` tools · `B` demo build · `E` demo surge · `K` damage (debug) · `C` hue · `R` new seed · `H` toggle HUD.

Controls (touch): one finger = active tool (drag paints channels) · two fingers = pan + pinch zoom · long-press = rotate machine / cancel tool · mobile bar = pan lock, zoom, demo, surge, fullscreen.

## Deployment

GitHub Pages deploys `dist/` on every push to `main` via
`.github/workflows/deploy.yml` (Pages source = GitHub Actions). The Vite build
uses `base: './'`, so the bundle also works from any static host or sub-path;
all asset/HUD references resolve through `import.meta.env.BASE_URL`.

## Stack (GDD §18.1)

- **TypeScript (strict) + Vite + Vitest + Playwright** — tooling
- **three.js** — tilted orthographic renderer, instanced ink tiles (WebGL2)
- **Custom deterministic sim on bitECS** — fixed 30 Hz loop, SoA typed arrays,
  seeded sfc32 streams, flow sim in a Web Worker
- **Zod** — typed JSON content (biomes + flow tuning now; cards/seals later)

The renderer is swappable; the sim is headless, deterministic and UI-free — nightly balance bots and replay-hash CI reuse it verbatim.

## Repo layout

```
src/
  config.ts           # tunables (tick rate, budgets, default seed)
  sim/                # deterministic headless simulation
    rng.ts            #   sfc32 seeded streams (splitmix32 seeding)
    noise.ts          #   seeded Perlin, fBm, ridged
    loop.ts           #   fixed-step accumulator (30 Hz, catch-up cap)
    hash.ts           #   FNV-1a snapshot digests (replay CI)
    world.ts          #   tile grid, terrain, element hues
    mapgen.ts         #   GDD §12.2 pipeline + validation + retry
    ecs.ts            #   bitECS components (Drop, Machine, Puddle)
    substances.ts     #   water / pigments / inks
    flow.ts           #   GDD §7 flow economy: channels, drops, machines, seats
  content/            # Zod-validated JSON (biomes + machines)
  render/             # three.js presentation layer (flowView.ts = factory view,
                      #   fx.ts = pooled particle/ripple/text/shake layer)
  ui/                 # DOM HUD (Toolbox, Vat stock, telemetry, mobile bar)
  worker/             # flow-sim Web Worker + snapshot client (inline fallback)
  app.ts              # bootstrap: sim -> snapshot -> render bridge + FX wiring
tests/                # vitest: determinism, mapgen, flow economy, soak
tests/e2e/            # Playwright smoke
docs/                 # GDD, architecture, roadmap
```

## Determinism contract

- One integer seed per run; every system draws from its own named stream
  (`map:<attempt>` today; `director`, `rewards`, `combat` next).
- Simulation advances in fixed 30 Hz ticks; rendering interpolates.
- Same seed ⇒ byte-identical maps and sim state, verified by unit tests and
  re-verified live in the browser (`window.__sumi.mapHash()`).
