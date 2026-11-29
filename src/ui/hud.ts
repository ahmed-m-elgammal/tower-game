/**
 * HUD (Session 2): washi-paper UI shell matching the key art, now with the
 * working factory controls — the Toolbox (channel + machines + utility
 * tools with Black-ink costs), the Vat stock chips, flow telemetry and the
 * hover inspector. The wave banner, element banners, Five-Phases wheel and
 * hand of cards remain presentation shells for Sessions 3-4.
 */

import type { GeneratedMap } from '../sim/mapgen';
import { ELEMENT_NAMES, ElementHue } from '../sim/world';
import { hueCss } from '../render/palette';
import { FLOW } from '../content';
import type { ToolName } from '../render/input';

export interface Hud {
  setMap(map: GeneratedMap): void;
  frame(info: { tick: number; fps: number }): void;
  setHover(text: string): void;
  setStock(stock: number[]): void;
  setTelemetry(info: { drops: number; waiting: number; stalls: number; tickMs: number; mode: string }): void;
  /** Highlight the active toolbox row (TOOLBOX key). */
  setToolKey(key: string): void;
  setHue(hue: number): void;
  toast(message: string): void;
  toggle(): void;
  dispose(): void;
}

export interface HudCallbacks {
  /** A toolbox row was clicked (its TOOLBOX key, e.g. '1'..'0','Q','P'). */
  onSelectToolKey(key: string): void;
  onCycleHue(): void;
}

interface ToolboxEntry {
  tool: ToolName;
  key: string;
  label: string;
  cost: string;
}

const TOOLBOX: ToolboxEntry[] = [
  { tool: 'channel', key: '1', label: 'Channel', cost: `${FLOW.channel.costPerTile}/tile` },
  { tool: 'machine', key: '2', label: 'Kiln', cost: `${FLOW.machines.kiln.cost}` },
  { tool: 'machine', key: '3', label: 'Quarry', cost: `${FLOW.machines.quarry.cost}` },
  { tool: 'machine', key: '4', label: 'Grinder', cost: `${FLOW.machines.grinder.cost}` },
  { tool: 'machine', key: '5', label: 'Vat', cost: `${FLOW.machines.vat.cost}` },
  { tool: 'toggle', key: '6', label: 'Sluice', cost: `${FLOW.machines.sluice.cost}` },
  { tool: 'machine', key: '7', label: 'Splitter', cost: `${FLOW.machines.splitter.cost}` },
  { tool: 'machine', key: '8', label: 'Filter', cost: `${FLOW.machines.filter.cost}` },
  { tool: 'machine', key: '9', label: 'Seat', cost: `${FLOW.machines.seat.cost}` },
  { tool: 'erase', key: '0', label: 'Erase', cost: '½ back' },
  { tool: 'conduit', key: 'Q', label: 'Conduit', cost: `${FLOW.channel.conduitUpgradeCost}` },
  { tool: 'patch', key: 'P', label: 'Patch', cost: `${FLOW.inkstone.patchCost}` },
];

/** The machine kind each toolbox row places (toggle/erase/etc. are actions). */
const TOOLBOX_KINDS: Partial<Record<ToolName, string>> = {
  channel: 'channel',
};

// Machine kind names by toolbox row (matches app-side mapping).
const ROW_KIND: Record<string, string> = {
  '2': 'Kiln',
  '3': 'Quarry',
  '4': 'Grinder',
  '5': 'Vat',
  '6': 'Sluice',
  '7': 'Splitter',
  '8': 'Filter',
  '9': 'Seat',
};

const HUE_NAMES = ['Water', 'Wood', 'Fire', 'Earth', 'Metal'];

export function createHud(root: HTMLElement, cb: HudCallbacks): Hud {
  const wrap = document.createElement('div');
  wrap.className = 'hud';
  wrap.innerHTML = `
    <div class="hud-wave" id="hud-wave">
      <div class="hud-wave-pips" id="hud-wave-pips"></div>
      <div class="hud-wave-label" id="hud-wave-label">Ink flows — session 2</div>
    </div>

    <div class="hud-elements" id="hud-elements"></div>

    <button class="hud-wheel" id="hud-wheel" title="Five Phases wheel (Session 4)">
      <img src="/assets/ui/ui-wheel.png" alt="Five Phases wheel" draggable="false" />
    </button>

    <div class="hud-toolbox" id="hud-toolbox">
      <div class="hud-toolbox-title">Toolbox <span>paid in Black ink</span></div>
      <div class="hud-toolbox-grid" id="hud-toolbox-grid">
        ${TOOLBOX.map(
          (t) => `
          <button class="hud-tool" data-tool="${t.tool}" data-key="${t.key}"
                  title="${t.label} — ${t.cost} Black (${t.key})">
            <b>${t.label}</b><i>${t.cost}</i><u>${t.key}</u>
          </button>`,
        ).join('')}
      </div>
      <button class="hud-hue" id="hud-hue" title="Cycle hue (C) — Filter pass-hue / Seat sip-hue">
        <em id="hud-hue-swatch"></em>
        <span id="hud-hue-name">Water</span>
        <u>C</u>
      </button>
    </div>

    <div class="hud-stock" id="hud-stock">
      <div class="hud-stock-title">Vat stock</div>
      <div class="hud-stock-chips" id="hud-stock-chips"></div>
    </div>

    <div class="hud-lives">
      <div class="hud-hearts">
        ${'<img src="/assets/ui/ui-heart.png" alt="life" draggable="false" />'.repeat(5)}
      </div>
      <div class="hud-inkbar">
        <img class="hud-inkbar-brush" src="/assets/ui/icons/menu-0.png" alt="" draggable="false" />
        <div class="hud-inkbar-track"><i id="hud-inkbar-fill" style="width:100%"></i></div>
      </div>
    </div>

    <div class="hud-panel hud-debug" id="hud-debug">
      <div class="hud-line" id="hud-seed">seed —</div>
      <div class="hud-line" id="hud-biome">biome —</div>
      <div class="hud-line hud-dim" id="hud-terrain">terrain —</div>
      <div class="hud-line hud-dim" id="hud-hover"></div>
      <div class="hud-line hud-dim" id="hud-telemetry">tick 0 · fps —</div>
    </div>

    <div class="hud-help" id="hud-help">
      drag channel · right-click rotate/cancel · B demo build · E demo surge · K damage (debug) · C hue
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
  const seedEl = el('hud-seed');
  const biomeEl = el('hud-biome');
  const terrainEl = el('hud-terrain');
  const hoverEl = el('hud-hover');
  const telemetryEl = el('hud-telemetry');
  const toastEl = el('hud-toast');
  const stockChips = el('hud-stock-chips');
  const hueSwatch = el('hud-hue-swatch');
  const hueName = el('hud-hue-name');
  const inkFill = el('hud-inkbar-fill');

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let currentMap: GeneratedMap | null = null;
  let activeKey = '1';
  let lastStock: number[] = [0, 0, 0, 0, 0];
  let lastTelemetry: { drops: number; waiting: number; stalls: number; tickMs: number; mode: string } = {
    drops: 0,
    waiting: 0,
    stalls: 0,
    tickMs: 0,
    mode: 'inline',
  };

  // toolbox wiring
  wrap.querySelectorAll<HTMLButtonElement>('.hud-tool').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.key) cb.onSelectToolKey(btn.dataset.key);
    });
  });
  el('hud-hue').addEventListener('click', () => cb.onCycleHue());
  el('hud-wheel').addEventListener('click', () => {
    hud.toast('Five Phases wheel — production cycle UI arrives in Session 4.');
  });

  function renderStock(): void {
    stockChips.innerHTML = lastStock
      .map(
        (v, h) => `
        <div class="hud-chip" title="${HUE_NAMES[h]} ink">
          <em style="background:${hueCss(h as ElementHue)}"></em>
          <b>${v}</b>
        </div>`,
      )
      .join('');
    const black = lastStock[0];
    inkFill.style.width = `${Math.min(100, (black / (FLOW.machines.vat.capacityPerHue * 2)) * 100)}%`;
  }

  function renderToolActive(): void {
    wrap.querySelectorAll<HTMLButtonElement>('.hud-tool').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.key === activeKey);
    });
  }

  const hud: Hud = {
    setMap(map) {
      currentMap = map;
      seedEl.textContent = `seed ${map.meta.seed} · attempt ${map.meta.attempt} · ${map.hash.slice(0, 8)}`;
      biomeEl.textContent = `${map.meta.biomeName} · wells ${map.meta.wells.length} · springs ${map.meta.springs.length} · veins ${map.meta.veins.length}`;
      const c = map.meta.coverage;
      terrainEl.textContent = `rock ${(c.rock * 100).toFixed(1)}% · groves ${(c.grove * 100).toFixed(1)}% · mist ${(c.mist * 100).toFixed(1)}% · reeds ${(c.reed * 100).toFixed(1)}%`;

      wavePips.innerHTML =
        Array.from({ length: 8 }, (_, i) => `<i class="${i < 2 ? 'spent' : i === 2 ? 'now' : ''}"></i>`).join('');
      waveLabel.textContent = 'Ink flows — one substance';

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
      const t = `tick ${info.tick} · fps ${info.fps > 0 ? Math.round(info.fps) : '—'}`;
      telemetryEl.innerHTML = `${t} · drops ${lastTelemetry.drops} · queued ${lastTelemetry.waiting} · stalls ${lastTelemetry.stalls}<br>${lastTelemetry.tickMs.toFixed(2)} ms/tick · ${lastTelemetry.mode}`;
    },
    setHover(text) {
      hoverEl.textContent = text;
    },
    setStock(stock) {
      lastStock = stock;
      renderStock();
    },
    setTelemetry(info) {
      lastTelemetry = info;
    },
    setToolKey(key) {
      activeKey = key;
      renderToolActive();
    },
    setHue(hue) {
      hueSwatch.style.background = hueCss(hue as ElementHue);
      hueName.textContent = HUE_NAMES[hue] ?? '—';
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

  renderStock();
  void seedEl;
  void biomeEl;
  void terrainEl;
  void elementsEl;
  void waveLabel;
  void wavePips;
  void currentMap;
  void ROW_KIND;
  void TOOLBOX_KINDS;
  return hud;
}
