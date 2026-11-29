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
  };
});
