import { createGame } from './app';
import './style.css';

const container = document.getElementById('app');
if (!container) throw new Error('missing #app container');

const game = createGame(container);

// Console/diagnostics hook (also used by automated smoke tests).
declare global {
  interface Window {
    __sumi?: {
      seed(): number;
      tickCount(): number;
      mapHash(): string;
      regenerate(s: number): void;
    };
  }
}
window.__sumi = {
  seed: () => game.debug.seed,
  tickCount: () => game.debug.tickCount,
  mapHash: () => game.debug.mapHash,
  regenerate: (s: number) => game.regenerate(s),
};
