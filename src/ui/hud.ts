/**
 * HUD (Session 2 art pass): washi-paper UI shell matching the key art —
 * scroll wave banner (top-left), element banners (top-center), Five-Phases
 * wheel (top-right), brush menu scroll (left), hand of five element cards
 * (bottom-center), hearts + ink gauge (bottom-left), telemetry (bottom-right).
 * Gameplay wiring for banners/wheel/hand lands in Sessions 3-4.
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

const CARD_DEFS: ReadonlyArray<{ key: string; name: string; cost: number; icon: string }> = [
  { key: 'water', name: 'Wave', cost: 2, icon: '/assets/ui/icons/elem-0.png' },
  { key: 'wood', name: 'Bamboo', cost: 2, icon: '/assets/ui/icons/elem-1.png' },
  { key: 'fire', name: 'Ember', cost: 3, icon: '/assets/ui/icons/elem-2.png' },
  { key: 'earth', name: 'Boulder', cost: 2, icon: '/assets/ui/icons/elem-3.png' },
  { key: 'ink', name: 'Vortex', cost: 2, icon: '/assets/ui/icons/elem-4.png' },
];

const MENU_ICONS = ['Brush', 'Pagoda', 'Swirl', 'Fan', 'Seal'];

export function createHud(root: HTMLElement): Hud {
  const wrap = document.createElement('div');
  wrap.className = 'hud';
  wrap.innerHTML = `
    <div class="hud-wave" id="hud-wave">
      <div class="hud-wave-pips" id="hud-wave-pips"></div>
      <div class="hud-wave-label" id="hud-wave-label">Wave 1 / 8</div>
    </div>

    <div class="hud-elements" id="hud-elements"></div>

    <button class="hud-wheel" id="hud-wheel" title="Five Phases wheel (Session 4)">
      <img src="/assets/ui/ui-wheel.png" alt="Five Phases wheel" draggable="false" />
    </button>

    <div class="hud-menu">
      ${MENU_ICONS.map((name, i) => `
        <button class="hud-menu-btn" title="${name}" data-i="${i}">
          <img src="/assets/ui/icons/menu-${i}.png" alt="${name}" draggable="false" />
        </button>`).join('')}
    </div>

    <div class="hud-lives">
      <div class="hud-hearts" id="hud-hearts">
        ${'<img src="/assets/ui/ui-heart.png" alt="life" draggable="false" />'.repeat(5)}
      </div>
      <div class="hud-inkbar">
        <img class="hud-inkbar-brush" src="/assets/ui/icons/menu-0.png" alt="" draggable="false" />
        <div class="hud-inkbar-track"><i id="hud-inkbar-fill" style="width:68%"></i></div>
      </div>
    </div>

    <div class="hud-hand" id="hud-hand">
      ${CARD_DEFS.map(
        (c, i) => `
        <button class="hud-card" data-card="${i}" title="${c.name} — cost ${c.cost}">
          <img class="hud-card-art" src="/assets/ui/card-${c.key}.png" alt="${c.name}" draggable="false" />
          <span class="hud-card-name">${c.name}</span>
          <span class="hud-card-pips">${'<i></i>'.repeat(c.cost)}</span>
        </button>`,
      ).join('')}
    </div>

    <div class="hud-panel hud-debug" id="hud-debug">
      <div class="hud-line" id="hud-seed">seed —</div>
      <div class="hud-line" id="hud-biome">biome —</div>
      <div class="hud-line hud-dim" id="hud-terrain">terrain —</div>
      <div class="hud-line hud-dim" id="hud-hover"></div>
      <div class="hud-line hud-dim" id="hud-telemetry">tick 0 · fps —</div>
    </div>

    <div class="hud-toast" id="hud-toast"></div>
  `;
  root.appendChild(wrap);

  const el = (id: string): HTMLElement => {
    const node = wrap.querySelector(`#${id}`);
    if (!node) throw new Error(`HUD missing #${id}`);
    return node as HTMLElement;
  };
  const wavePips = el('hud-wave-pips');
  const waveLabel = el('hud-wave-label');
  const elementsEl = el('hud-elements');
  const heartsEl = el('hud-hearts');
  const seedEl = el('hud-seed');
  const biomeEl = el('hud-biome');
  const terrainEl = el('hud-terrain');
  const hoverEl = el('hud-hover');
  const telemetryEl = el('hud-telemetry');
  const toastEl = el('hud-toast');

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let currentMap: GeneratedMap | null = null;

  // menu + card + wheel interactions (Session 4 wires real actions)
  wrap.querySelectorAll('.hud-menu-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      hud.toast(`${MENU_ICONS[Number((btn as HTMLElement).dataset.i)]} tool — playable in Session 3.`);
    });
  });
  wrap.querySelectorAll('.hud-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = CARD_DEFS[Number((btn as HTMLElement).dataset.card)];
      hud.toast(`${c.name} (${c.cost} ink) — the deck cycles in Session 4.`);
    });
  });
  el('hud-wheel').addEventListener('click', () => {
    hud.toast('Five Phases wheel — production cycle UI arrives in Session 4.');
  });

  const hud: Hud = {
    setMap(map) {
      currentMap = map;
      seedEl.textContent = `seed ${map.meta.seed} · attempt ${map.meta.attempt} · ${map.hash.slice(0, 8)}`;
      biomeEl.textContent = `${map.meta.biomeName} · wells ${map.meta.wells.length} · springs ${map.meta.springs.length} · veins ${map.meta.veins.length}`;
      const c = map.meta.coverage;
      terrainEl.textContent = `rock ${(c.rock * 100).toFixed(1)}% · groves ${(c.grove * 100).toFixed(1)}% · mist ${(c.mist * 100).toFixed(1)}% · reeds ${(c.reed * 100).toFixed(1)}%`;

      // wave scroll: 8 pips, the first two spent
      wavePips.innerHTML =
        Array.from({ length: 8 }, (_, i) => `<i class="${i < 2 ? 'spent' : i === 2 ? 'now' : ''}"></i>`).join('');
      waveLabel.textContent = 'Surge 3 / 9 · Calm';

      // element banners: first two hues of the Panel
      const hues = map.meta.hues.slice(0, 2);
      elementsEl.innerHTML = hues
        .map(
          (h) => `
        <div class="hud-elem-banner">
          <img src="/assets/ui/icons/elem-${h}.png" alt="" draggable="false" />
          <div class="hud-elem-info">
            <b>${ELEMENT_NAMES[h as ElementHue]}</b>
            <span class="hud-elem-pips">${'<i class="full"></i>'.repeat(2)}${'<i></i>'.repeat(1)}</span>
          </div>
          <em style="background:${hueCss(h as ElementHue)}"></em>
        </div>`,
        )
        .join('');
      hud.toast(`Panel generated — ${map.meta.biomeName} (${map.world.width}×${map.world.height})`);
    },
    frame(info) {
      telemetryEl.textContent = `tick ${info.tick} · fps ${info.fps > 0 ? Math.round(info.fps) : '—'}`;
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

  // hearts can dim later (integrity); keep a helper reference
  void heartsEl;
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
