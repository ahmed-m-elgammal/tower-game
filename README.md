# Sumi Warden — 墨守

_A tower-defense roguelike where the factory is the battlefield, the deck is the toolbox, and you are the brush._

You are a wandering calligrapher-warrior who paints a defense onto a scroll. Ink flows through channels you lay, feeds the glyph-towers seated along them, and pays for the cards in your hand — while you fight in the middle of it all. The enemy is the Bleed: wet, hungry ink that hunts anything damp, which means it hunts your factory.

![CI](https://github.com/ahmed-m-elgammal/tower-game/actions/workflows/ci.yml/badge.svg)

Full design: [`docs/GDD.md`](docs/GDD.md) · Architecture: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Plan: [`docs/ROADMAP.md`](docs/ROADMAP.md)

## Status — Session 1 of 6 complete

| Session | Scope                                                                                          | State      |
| ------- | ---------------------------------------------------------------------------------------------- | ---------- |
| **1**   | **Foundation: deterministic sim core, procedural Panel generation, ink gray-box renderer, CI** | ✅ shipped |
| 2       | Ink flow economy: channels, drops, back-pressure, machines, Sip & Shift seats                  | planned    |
| 3       | Hero kit, statuses & reactions, Blots faction, Surge Director, one playable Panel              | planned    |
| 4       | The deck: hand cycle, glyph/radical/dip/technique cards, Card Press, Breath                    | planned    |
| 5       | Run structure: Scroll, node types, rewards, Seals, Critic's Review, bosses                     | planned    |
| 6       | Production polish: wet-canvas shader, pentatonic audio, onboarding, packaging                  | planned    |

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

Controls (gray-box): drag / WASD pan · wheel zoom · `R` new seed · `H` toggle HUD.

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
