import { createGame } from './app';
import './style.css';

const container = document.getElementById('app');
if (!container) throw new Error('missing #app container');

// Console/diagnostics hook (also used by automated smoke tests).
declare global {
  interface Window {
    __sumi?: {
      seed(): number;
      tickCount(): number;
      mapHash(): string;
      regenerate(s: number): void;
      actors(): unknown;
      pathInfo(): unknown;
      /** Session 2 flow-economy telemetry (drops, machines, stock, hash). */
      flow(): unknown;
      /** Scripted starter works near the Inkstone (demo + smoke test). */
      buildDemo(): void;
      /** Debug: tear a channel to demo leaks/puddles. */
      damageRandomChannel(): void;
      /** Debug/test: patch the first leak puddle. */
      patchFirstPuddle(): void;
    };
  }
}

createGame(container).then((game) => {
  window.__sumi = {
    seed: () => game.debug.seed,
    tickCount: () => game.debug.tickCount,
    mapHash: () => game.debug.mapHash,
    regenerate: (s: number) => game.regenerate(s),
    actors: () => game.debug.actors,
    pathInfo: () => game.debug.pathInfo,
    flow: () => game.debug.flow,
    buildDemo: () => game.debug.buildDemo(),
    damageRandomChannel: () => game.debug.damageRandomChannel(),
    patchFirstPuddle: () => game.debug.patchFirstPuddle(),
  };
});
