/**
 * HUD shell (GDD §15.1 layout, gray-box scope): identity + scouting report
 * top-left, sim telemetry top-right, controls bottom-left, marginalia toast.
 * The full Forecast strip / Wheel / Hand arrive in Sessions 3-4.
 */

import type { GeneratedMap } from '../sim/mapgen';
import { ELEMENT_NAMES, ElementHue } from '../sim/world';
import { hueCss } from '../render/palette';

export interface Hud {
  setMap(map: GeneratedMap): void;
  frame(info: { tick: number; fps: number }): void;
  setHover(tile: { x: number; y: number } | null): void;
  toast(message: string): void;
  toggle(): void;
  dispose(): void;
}

export function createHud(root: HTMLElement): Hud {
  const wrap = document.createElement('div');
  wrap.className = 'hud';
  wrap.innerHTML = `
    <div class="hud-panel hud-tl">
      <div class="hud-brand">SUMI WARDEN <span class="hud-kanji">墨守</span></div>
      <div class="hud-session">Session 1 / 6 — Gray-box Foundation</div>
      <div class="hud-line" id="hud-seed">seed —</div>
      <div class="hud-line" id="hud-biome">biome —</div>
      <div class="hud-line" id="hud-hues"></div>
      <div class="hud-line hud-dim" id="hud-terrain">terrain —</div>
      <div class="hud-line hud-dim" id="hud-hover"></div>
    </div>
    <div class="hud-panel hud-tr">
      <div class="hud-line" id="hud-tick">tick 0</div>
      <div class="hud-line" id="hud-fps">fps —</div>
    </div>
    <div class="hud-panel hud-bl">
      <div class="hud-line">drag / WASD pan · wheel zoom · R new seed · H hud</div>
    </div>
    <div class="hud-toast" id="hud-toast"></div>
  `;
  root.appendChild(wrap);

  const el = (id: string): HTMLElement => {
    const node = wrap.querySelector(`#${id}`);
    if (!node) throw new Error(`HUD missing #${id}`);
    return node as HTMLElement;
  };
  const seedEl = el('hud-seed');
  const biomeEl = el('hud-biome');
  const huesEl = el('hud-hues');
  const terrainEl = el('hud-terrain');
  const hoverEl = el('hud-hover');
  const tickEl = el('hud-tick');
  const fpsEl = el('hud-fps');
  const toastEl = el('hud-toast');

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let currentMap: GeneratedMap | null = null;

  const hud: Hud = {
    setMap(map) {
      currentMap = map;
      seedEl.textContent = `seed ${map.meta.seed} · attempt ${map.meta.attempt} · ${map.hash.slice(0, 8)}`;
      biomeEl.textContent = `${map.meta.biomeName} · wells ${map.meta.wells.length} · springs ${map.meta.springs.length} · veins ${map.meta.veins.length}`;
      huesEl.innerHTML = map.meta.hues
        .map(
          (h) =>
            `<span class="hud-chip"><i style="background:${hueCss(h)}"></i>${ELEMENT_NAMES[h as ElementHue]}</span>`,
        )
        .join('');
      const c = map.meta.coverage;
      terrainEl.textContent = `rock ${(c.rock * 100).toFixed(1)}% · groves ${(c.grove * 100).toFixed(1)}% · mist ${(c.mist * 100).toFixed(1)}% · reeds ${(c.reed * 100).toFixed(1)}%`;
      hud.toast(`Panel generated — ${map.meta.biomeName} (${map.world.width}×${map.world.height})`);
    },
    frame(info) {
      tickEl.textContent = `tick ${info.tick}`;
      fpsEl.textContent = info.fps > 0 ? `fps ${Math.round(info.fps)}` : 'fps —';
    },
    setHover(tile) {
      if (!tile || !currentMap) {
        hoverEl.textContent = '';
        return;
      }
      const { world } = currentMap;
      const i = world.idx(tile.x, tile.y);
      const terrainName = ELEMENT_TERRAIN_NAMES[world.terrain[i]] ?? 'paper';
      hoverEl.textContent = `(${tile.x},${tile.y}) ${terrainName} · tier ${world.elevation[i]}`;
    },
    toast(message) {
      toastEl.textContent = message;
      toastEl.classList.add('show');
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove('show'), 5000);
    },
    toggle() {
      wrap.classList.toggle('hud-hidden');
    },
    dispose() {
      if (toastTimer) clearTimeout(toastTimer);
      wrap.remove();
    },
  };
  return hud;
}

const ELEMENT_TERRAIN_NAMES: ReadonlyArray<string> = [
  'paper',
  'rock',
  'grove',
  'vein',
  'spring',
  'river',
  'reeds',
  'mist',
  'well',
  'inkstone',
];
