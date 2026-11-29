/**
 * HUD (Session 2 + feel pass): washi-paper UI shell matching the key art,
 * now with the working factory controls — the Toolbox (channel + machines +
 * utility tools with Black-ink costs), the Vat stock chips (count-up +
 * pulse), flow telemetry and the hover inspector. Adds the mobile action
 * bar (pan/zoom/rotate/demo/fullscreen) for touch play. The wave banner,
 * element banners, Five-Phases wheel and hand of cards remain presentation
 * shells for Sessions 3-4.
 */

import type { GeneratedMap } from '../sim/mapgen';
import { ELEMENT_NAMES, ElementHue } from '../sim/world';
import { hueCss } from '../render/palette';
import { ASSET_BASE } from '../render/assets';
import { FLOW } from '../content';
import type { ToolName } from '../render/input';

export type MobileAction = 'pan' | 'zoomIn' | 'zoomOut' | 'cancel' | 'demo' | 'surge' | 'fullscreen';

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
  /** Coarse-pointer (touch) mode: shows the mobile bar, swaps the hint strip. */
  setTouch(on: boolean): void;
  /** Highlight the mobile Pan button while pan mode is forced. */
  setPanMode(on: boolean): void;
  /** Dim toolbox rows the current Black stock cannot pay for. */
  setAffordable(black: number): void;
  dispose(): void;
}

export interface HudCallbacks {
  /** A toolbox row was clicked (its TOOLBOX key, e.g. '1'..'0','Q','P'). */
  onSelectToolKey(key: string): void;
  onCycleHue(): void;
  /** A mobile-bar button was pressed. */
  onMobileAction(action: MobileAction): void;
}

interface ToolboxEntry {
  tool: ToolName;
  key: string;
  label: string;
  cost: string;
  /** Numeric cost in Black ink (0 = free / refund action). */
  n: number;
}

const TOOLBOX: ToolboxEntry[] = [
  { tool: 'channel', key: '1', label: 'Channel', cost: `${FLOW.channel.costPerTile}/tile`, n: FLOW.channel.costPerTile },
  { tool: 'machine', key: '2', label: 'Kiln', cost: `${FLOW.machines.kiln.cost}`, n: FLOW.machines.kiln.cost },
  { tool: 'machine', key: '3', label: 'Quarry', cost: `${FLOW.machines.quarry.cost}`, n: FLOW.machines.quarry.cost },
  { tool: 'machine', key: '4', label: 'Grinder', cost: `${FLOW.machines.grinder.cost}`, n: FLOW.machines.grinder.cost },
  { tool: 'machine', key: '5', label: 'Vat', cost: `${FLOW.machines.vat.cost}`, n: FLOW.machines.vat.cost },
  { tool: 'toggle', key: '6', label: 'Sluice', cost: `${FLOW.machines.sluice.cost}`, n: FLOW.machines.sluice.cost },
  { tool: 'machine', key: '7', label: 'Splitter', cost: `${FLOW.machines.splitter.cost}`, n: FLOW.machines.splitter.cost },
  { tool: 'machine', key: '8', label: 'Filter', cost: `${FLOW.machines.filter.cost}`, n: FLOW.machines.filter.cost },
  { tool: 'machine', key: '9', label: 'Seat', cost: `${FLOW.machines.seat.cost}`, n: FLOW.machines.seat.cost },
  { tool: 'erase', key: '0', label: 'Erase', cost: '½ back', n: 0 },
  { tool: 'conduit', key: 'Q', label: 'Conduit', cost: `${FLOW.channel.conduitUpgradeCost}`, n: FLOW.channel.conduitUpgradeCost },
  { tool: 'patch', key: 'P', label: 'Patch', cost: `${FLOW.inkstone.patchCost}`, n: FLOW.inkstone.patchCost },
];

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

const SVG_ICONS: Record<string, string> = {
  pan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M2 12h20"/><path d="M12 2l-2.6 2.6M12 2l2.6 2.6M12 22l-2.6-2.6M12 22l2.6-2.6M2 12l2.6-2.6M2 12l2.6 2.6M22 12l-2.6-2.6M22 12l-2.6 2.6"/></svg>',
  cancel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
  fullscreen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>',
};

export function createHud(root: HTMLElement, cb: HudCallbacks): Hud {
  const wrap = document.createElement('div');
  wrap.className = 'hud';
  wrap.innerHTML = `
    <div class="hud-wave" id="hud-wave">
      <div class="hud-wave-pips" id="hud-wave-pips"></div>
      <div class="hud-wave-label" id="hud-wave-label">Defend the Inkstone</div>
    </div>

    <div class="hud-elements" id="hud-elements"></div>

    <button class="hud-wheel" id="hud-wheel" title="Five Phases wheel (Session 4)">
      <img src="${ASSET_BASE}/ui/ui-wheel.png" alt="Five Phases wheel" draggable="false" />
    </button>

    <div class="hud-toolbox" id="hud-toolbox">
      <div class="hud-toolbox-title">Toolbox <span>paid in Black ink</span></div>
      <div class="hud-toolbox-grid" id="hud-toolbox-grid">
        ${TOOLBOX.map(
          (t) => `
          <button class="hud-tool" data-tool="${t.tool}" data-key="${t.key}" data-cost="${t.n}"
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
        ${`<img src="${ASSET_BASE}/ui/ui-heart.png" alt="life" draggable="false" />`.repeat(5)}
      </div>
      <div class="hud-inkbar">
        <img class="hud-inkbar-brush" src="${ASSET_BASE}/ui/icons/menu-0.png" alt="" draggable="false" />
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

    <div class="hud-mobile" id="hud-mobile">
      <button class="hud-mob" data-act="pan" title="Pan mode">${SVG_ICONS.pan}</button>
      <button class="hud-mob" data-act="zoomIn" title="Zoom in"><b>+</b></button>
      <button class="hud-mob" data-act="zoomOut" title="Zoom out"><b>−</b></button>
      <button class="hud-mob" data-act="cancel" title="Rotate / cancel tool">${SVG_ICONS.cancel}</button>
      <button class="hud-mob" data-act="demo" title="Build the demo works"><b>B</b></button>
      <button class="hud-mob" data-act="surge" title="Toggle the demo surge"><b>E</b></button>
      <button class="hud-mob" data-act="fullscreen" title="Fullscreen">${SVG_ICONS.fullscreen}</button>
    </div>

    <div class="hud-toast" id="hud-toast"></div>
  `;
  root.appendChild(wrap);

  const el = (id: string): HTMLElement => {
    const node = wrap.querySelector(`#${id}`);
    if (!node) throw new Error(`HUD missing #${id}`);
    return node as HTMLElement;
  };

  // Scroll-banner art (base-aware so sub-path deploys resolve it).
  const bannerUrl = `${ASSET_BASE}/ui/ui-scroll-banner.png`;
  const bannerCss = `url("${bannerUrl}") center / 100% 100% no-repeat`;
  /** Single-quoted url() so it survives inside a double-quoted HTML attribute. */
  const bannerTallCss = `url('${bannerUrl}') center / 100% 118% no-repeat`;
  el('hud-wave').style.background = bannerCss;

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

  // --- stock chips: build once, animate in place -------------------------------
  interface Chip {
    root: HTMLElement;
    value: HTMLElement;
    shown: number;
    target: number;
    popUntil: number;
  }
  const chips: Chip[] = HUE_NAMES.map((name, h) => {
    const rootEl = document.createElement('div');
    rootEl.className = 'hud-chip';
    rootEl.title = `${name} ink`;
    rootEl.innerHTML = `
      <em style="background:${hueCss(h as ElementHue)}"></em>
      <b>0</b>
    `;
    stockChips.appendChild(rootEl);
    return { root: rootEl, value: rootEl.querySelector('b') as HTMLElement, shown: 0, target: 0, popUntil: 0 };
  });

  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let lastFrameNow = performance.now();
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
  wrap.querySelectorAll<HTMLButtonElement>('.hud-mob').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = (btn.dataset.act ?? '') as MobileAction;
      if (act) cb.onMobileAction(act);
    });
  });

  function renderToolActive(): void {
    wrap.querySelectorAll<HTMLButtonElement>('.hud-tool').forEach((btn) => {
      const active = btn.dataset.key === activeKey;
      if (active && !btn.classList.contains('active')) {
        // retrigger the stamp animation on fresh selection
        btn.classList.remove('active');
        void btn.offsetWidth;
      }
      btn.classList.toggle('active', active);
    });
  }

  function renderAffordable(black: number): void {
    wrap.querySelectorAll<HTMLButtonElement>('.hud-tool').forEach((btn) => {
      const cost = Number(btn.dataset.cost ?? 0);
      btn.classList.toggle('cant-afford', cost > black);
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
      waveLabel.textContent = 'Defend the Inkstone — foes march the earth roads';

      const hues = map.meta.hues.slice(0, 2);
      elementsEl.innerHTML = hues
        .map(
          (h) => `
        <div class="hud-elem-banner" style="background:${bannerTallCss}">
          <img src="${ASSET_BASE}/ui/icons/elem-${h}.png" alt="" draggable="false" />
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

      // count-up stock chips + pop on gains
      const now = performance.now();
      const dt = Math.min(0.12, (now - lastFrameNow) / 1000);
      lastFrameNow = now;
      for (let h = 0; h < chips.length; h++) {
        const chip = chips[h];
        const target = Math.round(lastStock[h] ?? 0);
        if (target > chip.target) {
          chip.popUntil = now + 340;
          chip.root.classList.remove('pop');
          void chip.root.offsetWidth;
          chip.root.classList.add('pop');
          const gain = target - chip.target;
          if (gain >= 1) {
            const plus = document.createElement('span');
            plus.className = 'hud-plus';
            plus.textContent = `+${gain}`;
            chip.root.appendChild(plus);
            setTimeout(() => plus.remove(), 900);
          }
        }
        chip.target = target;
        if (chip.shown !== target) {
          const diff = target - chip.shown;
          const step = Math.abs(diff) < 0.6 ? diff : diff * Math.min(1, dt * 7);
          chip.shown = Math.abs(target - chip.shown) < 0.55 ? target : chip.shown + step;
          chip.value.textContent = String(Math.round(chip.shown));
        }
        chip.root.classList.toggle('popping', now < chip.popUntil);
      }

      // ink gauge mirrors the Black stock
      const blackPct = Math.min(
        100,
        ((lastStock[0] ?? 0) / (FLOW.machines.vat.capacityPerHue * 2)) * 100,
      );
      const pctText = `${blackPct.toFixed(1)}%`;
      if (inkFill.style.width !== pctText) inkFill.style.width = pctText;
    },
    setHover(text) {
      hoverEl.textContent = text;
    },
    setStock(stock) {
      lastStock = stock;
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
    setTouch(on) {
      wrap.classList.toggle('touch', on);
      const help = el('hud-help');
      help.textContent = on
        ? 'one finger = tool · two fingers = pan & pinch zoom · hold = rotate / cancel'
        : 'drag channel · right-click rotate/cancel · B demo build · E demo surge · K damage (debug) · C hue';
    },
    setPanMode(on) {
      const btn = wrap.querySelector<HTMLButtonElement>('.hud-mob[data-act="pan"]');
      if (btn) btn.classList.toggle('active', on);
    },
    setAffordable(black) {
      renderAffordable(black);
    },
    dispose() {
      if (toastTimer) clearTimeout(toastTimer);
      wrap.remove();
    },
  };

  void seedEl;
  void biomeEl;
  void terrainEl;
  void elementsEl;
  void waveLabel;
  void wavePips;
  void currentMap;
  void ROW_KIND;
  return hud;
}
