# Sumi Warden — 墨守

_A tower-defense roguelike where the factory is the battlefield, the deck is the toolbox, and you are the brush._

You are a wandering calligrapher-warrior who paints a defense onto a scroll. Ink flows through channels you lay, feeds the glyph-towers seated along them, and pays for the cards in your hand — while you fight in the middle of it all. The enemy is the Bleed: wet, hungry ink that hunts anything damp, which means it hunts your factory.

![CI](https://github.com/ahmed-m-elgammal/tower-game/actions/workflows/ci.yml/badge.svg)

Full design: [`docs/GDD.md`](docs/GDD.md) · Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Plan: [`docs/ROADMAP.md`](docs/ROADMAP.md)

## Status — Session 2 of 6 complete (art pass)

| Session | Scope                                                                                          | State      |
| ------- | ---------------------------------------------------------------------------------------------- | ---------- |
| 1       | Foundation: deterministic sim core, procedural Panel generation, ink gray-box renderer, CI     | ✅ shipped |
| **2**   | **Art pass: full sumi-e asset set, washi paper tiles, ink-channel ribbons, painted HUD, demo surge** | ✅ shipped |
| 3       | Ink flow economy: channels, drops, back-pressure, machines, Sip & Shift seats                  | planned    |
| 4       | Hero kit, statuses & reactions, Blots faction, Surge Director, one playable Panel              | planned    |
| 5       | The deck: hand cycle, glyph/radical/dip/technique cards, Card Press, Breath                    | planned    |
| 6       | Run structure, wet-canvas shader, pentatonic audio, onboarding, packaging                      | planned    |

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
```

Controls: drag / WASD pan · wheel zoom · `R` new seed · `E` demo surge · `H` toggle HUD.

## Stack (GDD §18.1)

- **TypeScript (strict) + Vite + Vitest** — tooling
- **three.js** — tilted orthographic renderer, instanced ink tiles (WebGL2)
- **Custom deterministic sim** — fixed 30 Hz loop, typed arrays, seeded sfc32 streams
- **Zod** — typed JSON content (biomes now; cards/seals later)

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
  content/            # Zod-validated JSON (biomes)
  render/             # three.js presentation layer
  ui/                 # DOM HUD
  app.ts              # bootstrap: sim -> snapshot -> render bridge
tests/                # vitest: determinism, mapgen invariants
docs/                 # GDD, architecture, roadmap
```

## Determinism contract

- One integer seed per run; every system draws from its own named stream
  (`map:<attempt>` today; `director`, `rewards`, `combat` next).
- Simulation advances in fixed 30 Hz ticks; rendering interpolates.
- Same seed ⇒ byte-identical maps and sim state, verified by unit tests and
  re-verified live in the browser (`window.__sumi.mapHash()`).
