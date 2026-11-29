/**
 * Game bootstrap (Session 2): the flow economy runs for real.
 *
 * Sim (fixed 30 Hz, deterministic, bitECS) lives in a Web Worker when
 * available (inline fallback with identical hashes); presentation reads
 * snapshots and interpolates drops. The player paints channels, seats
 * machines, and watches one substance — ink — flow through the factory.
 */

import * as THREE from 'three';
import { DEFAULT_SEED, MAX_CATCH_UP_STEPS, SIM_HZ } from './config';
import { getBiome } from './content';
import { FLOW } from './content';
import { generateMap, type GeneratedMap } from './sim/mapgen';
import { FixedStepLoop } from './sim/loop';
import { MachineKind } from './sim/ecs';
import { Terrain } from './sim/world';
import { EvCode } from './sim/flow';
import type { Command, FlowSnapshot, Tile } from './sim/flow';
import { createCameraRig, type CameraRig } from './render/camera';
import { attachControls, type Controls, type ToolName } from './render/input';
import { buildMapScene, type MapScene } from './render/terrain';
import { buildDressing, riverPath, type Dressing } from './render/dressing';
import { buildActors, type Actors } from './render/actors';
import { createFlowView, substanceColor, type FlowView } from './render/flowView';
import { createFx, type FxLayer } from './render/fx';
import { HUE_COLORS } from './render/palette';
import { loadAssets, type AssetTextures } from './render/assets';
import { createHud, type Hud, type MobileAction } from './ui/hud';
import { createSimClient, type SimClient } from './worker/client';

export interface GameOptions {
  seed?: number;
  biomeId?: string;
}

export interface GameHandle {
  dispose(): void;
  regenerate(seed?: number, biomeId?: string): void;
  /** Debug/diagnostics hook. */
  readonly debug: {
    get seed(): number;
    get tickCount(): number;
    get mapHash(): string;
    get actors(): unknown;
    get pathInfo(): unknown;
    get flow(): unknown;
    buildDemo(): void;
    damageRandomChannel(): void;
    patchFirstPuddle(): void;
  };
}

function showLoading(container: HTMLElement): HTMLElement {
  const el = document.createElement('div');
  el.className = 'loading-veil';
  el.innerHTML = `
    <div class="loading-card">
      <div class="loading-title">SUMI WARDEN <span>墨守</span></div>
      <div class="loading-sub">grinding the ink · preparing the Paper</div>
      <div class="loading-bar"><i id="load-fill"></i></div>
      <div class="loading-pct" id="load-pct">0%</div>
    </div>`;
  container.appendChild(el);
  return el;
}

const MACHINE_BY_KEY: Record<string, { name: keyof typeof MachineKind }> = {
  '2': { name: 'Kiln' },
  '3': { name: 'Quarry' },
  '4': { name: 'Grinder' },
  '5': { name: 'Vat' },
  '7': { name: 'Splitter' },
  '8': { name: 'Filter' },
  '9': { name: 'Seat' },
};

export async function createGame(container: HTMLElement, opts: GameOptions = {}): Promise<GameHandle> {
  const urlSeed = Number(new URLSearchParams(window.location.search).get('seed'));
  let seed =
    opts.seed ?? (Number.isFinite(urlSeed) && urlSeed > 0 ? Math.floor(urlSeed) : DEFAULT_SEED);
  let biomeId: string | undefined =
    opts.biomeId ?? new URLSearchParams(window.location.search).get('biome') ?? undefined;

  // --- renderer ------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  // software renderers (headless CI screenshots) get a lighter load
  const gpu = renderer.getContext().getExtension('WEBGL_debug_renderer_info');
  const gpuName = gpu ? renderer.getContext().getParameter(gpu.UNMASKED_RENDERER_WEBGL) : '';
  const isSoftware = typeof gpuName === 'string' && /swiftshader|software|llvmpipe/i.test(gpuName);
  renderer.setPixelRatio(isSoftware ? 1 : Math.min(window.devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.className = 'game-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xefe6cf);
  scene.add(new THREE.HemisphereLight(0xfff6e0, 0x6b6255, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 0.8);
  sun.position.set(20, 30, 10);
  scene.add(sun);

  const rig: CameraRig = createCameraRig(1);
  const hud: Hud = createHud(container, {
    onSelectToolKey: (key) => selectToolKey(key),
    onCycleHue: () => cycleHue(),
    onMobileAction: (action) => mobileAction(action),
  });
  const isCoarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  hud.setTouch(isCoarse);
  const fx: FxLayer = createFx(container);
  scene.add(fx.group);
  const veil = showLoading(container);

  // --- assets ----------------------------------------------------------------
  const tex: AssetTextures = await loadAssets((done, total) => {
    const pct = Math.round((done / total) * 100);
    const fill = veil.querySelector<HTMLElement>('#load-fill');
    const pctEl = veil.querySelector<HTMLElement>('#load-pct');
    if (fill) fill.style.width = `${pct}%`;
    if (pctEl) pctEl.textContent = `${pct}%`;
  });
  veil.remove();

  let map: GeneratedMap | null = null;
  let mapScene: MapScene | null = null;
  let dressing: Dressing | null = null;
  let actors: Actors | null = null;
  let flowView: FlowView | null = null;
  let client: SimClient | null = null;
  let controls: Controls | null = null;
  let simMode = 'worker';

  // --- selection state ---------------------------------------------------------
  let toolKey = '1'; // toolbox row (channel by default)
  let tool: ToolName = 'channel';
  let machineKind: keyof typeof MachineKind | null = null;
  let hue = 0;
  /** Toolbox row to restore when the mobile Pan button is toggled off. */
  let savedToolKey = '1';

  const lastSnapshot = (): FlowSnapshot | null => client?.latest ?? null;

  function selectToolKey(key: string): void {
    toolKey = key;
    if (key === 'pan') {
      tool = 'pan';
      machineKind = null;
    } else if (key === '1') {
      tool = 'channel';
      machineKind = null;
    } else if (key === '0') {
      tool = 'erase';
      machineKind = null;
    } else if (key === 'Q') {
      tool = 'conduit';
      machineKind = null;
    } else if (key === 'P') {
      tool = 'patch';
      machineKind = null;
    } else if (key === '6') {
      tool = 'machine';
      machineKind = 'Sluice';
    } else if (MACHINE_BY_KEY[key]) {
      tool = 'machine';
      machineKind = MACHINE_BY_KEY[key].name;
    } else {
      tool = 'pan';
      machineKind = null;
    }
    hud.setToolKey(key);
    controls?.setTool(tool);
    const label = key === '1' ? 'Channel' : MACHINE_BY_KEY[key]?.name ?? key;
    hud.toast(
      tool === 'pan'
        ? 'Pan mode — drag the Paper to move. Tap Pan again to return to the brush.'
        : tool === 'channel'
          ? 'Channel tool — drag to paint a channel (1 Black per tile).'
          : `${label} selected — tap the Paper to place.`,
    );
  }

  function cycleHue(): void {
    hue = (hue + 1) % 5;
    hud.setHue(hue);
    hud.toast(`Hue: Water Wood Fire Earth Metal`.split(' ')[hue] + ' — filters pass it, Seats sip it.');
  }

  // --- mobile action bar -------------------------------------------------------
  function toggleFullscreen(): void {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function toggleSurge(): void {
    if (!actors) return;
    const next = !actors.group.visible || !actors.group.children.some((c) => c.visible);
    actors.toggleDemo(next);
    hud.toast(next ? 'The Bleed stirs — demo surge marching.' : 'Demo surge dismissed.');
  }

  function mobileAction(action: MobileAction): void {
    if (action === 'pan') {
      if (tool !== 'pan') {
        savedToolKey = toolKey;
        selectToolKey('pan');
        hud.setPanMode(true);
      } else {
        selectToolKey(savedToolKey);
        hud.setPanMode(false);
      }
    } else if (action === 'zoomIn') {
      rig.zoomBy(1.3);
    } else if (action === 'zoomOut') {
      rig.zoomBy(1 / 1.3);
    } else if (action === 'cancel') {
      selectToolKey(tool === 'pan' ? savedToolKey : '1');
      hud.setPanMode(false);
    } else if (action === 'demo') {
      buildDemo();
    } else if (action === 'surge') {
      toggleSurge();
    } else if (action === 'fullscreen') {
      toggleFullscreen();
    }
  }

  // --- ghost helpers -----------------------------------------------------------
  function buildable(t: number): boolean {
    if (!map) return false;
    const terr = map.world.terrain[t];
    return (
      terr === Terrain.Paper ||
      terr === Terrain.Grove ||
      terr === Terrain.Vein ||
      terr === Terrain.Spring ||
      terr === Terrain.Reed ||
      terr === Terrain.Inkstone
    );
  }

  function pathCost(path: Tile[]): number {
    if (!map) return Infinity;
    let cost = 0;
    for (const { x, y } of path) {
      const t = map.world.idx(x, y);
      if (map.world.terrain[t] === Terrain.Reed) cost += Math.ceil(FLOW.channel.costPerTile * FLOW.channel.reedCostMul);
      else cost += FLOW.channel.costPerTile;
    }
    return cost;
  }

  function tileOccupied(tile: Tile): boolean {
    const snap = lastSnapshot();
    if (!snap) return false;
    const idx = map!.world.idx(tile.x, tile.y);
    return snap.machines.some((m) => m.tile === idx);
  }

  function puddleAt(tile: Tile): boolean {
    const snap = lastSnapshot();
    if (!snap) return false;
    const idx = map!.world.idx(tile.x, tile.y);
    return snap.puddles.some((p) => p.tile === idx);
  }

  function machineCost(): number {
    if (!machineKind) return 0;
    const key = machineKind.toLowerCase() as keyof typeof FLOW.machines;
    return (FLOW.machines[key] as { cost: number } | undefined)?.cost ?? 0;
  }

  function machineGhostValid(tile: Tile): boolean {
    if (!map) return false;
    const t = map.world.idx(tile.x, tile.y);
    if (!buildable(t)) return false;
    if (tileOccupied(tile) || puddleAt(tile)) return false;
    if (machineKind === 'Kiln' && map.world.terrain[t] !== Terrain.Grove) return false;
    if (machineKind === 'Quarry' && map.world.terrain[t] !== Terrain.Vein) return false;
    const cost = (machineKind ? FLOW.machines[machineKind.toLowerCase() as keyof typeof FLOW.machines]?.cost : 0) ?? 0;
    const stock = lastSnapshot()?.stock[0] ?? 0;
    return stock >= cost;
  }

  function send(cmd: Command): void {
    client?.send(cmd);
  }

  // --- demo build (B): the starter works near the Inkstone -------------------
  function findTile(
    pred: (t: number) => boolean,
    near: { x: number; y: number },
  ): Tile | null {
    if (!map) return null;
    const w = map.world;
    let best: Tile | null = null;
    let bestD = Infinity;
    for (let y = 0; y < w.height; y++) {
      for (let x = 0; x < w.width; x++) {
        const t = w.idx(x, y);
        if (!pred(t)) continue;
        const d = Math.abs(x - near.x) + Math.abs(y - near.y);
        if (d < bestD) {
          bestD = d;
          best = { x, y };
        }
      }
    }
    return best;
  }

  /** BFS flood over buildable tiles using flat-or-downhill edges only. */
  function floodReachable(from: Tile): Set<number> {
    if (!map) return new Set();
    const w = map.world;
    const seen = new Set<number>([w.idx(from.x, from.y)]);
    const queue: number[] = [w.idx(from.x, from.y)];
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      const cx = cur % w.width;
      const cy = (cur / w.width) | 0;
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (!w.inBounds(nx, ny)) continue;
        const ni = w.idx(nx, ny);
        if (seen.has(ni)) continue;
        if (!buildable(ni)) continue;
        // Channels cannot climb without the Session-4 Pump card.
        if (w.elevation[ni] > w.elevation[cur]) continue;
        seen.add(ni);
        queue.push(ni);
      }
    }
    return seen;
  }

  function pathWithin(from: Tile, to: Tile, allowed: Set<number>): Tile[] | null {
    if (!map) return null;
    const w = map.world;
    const prev = new Int32Array(w.tiles).fill(-2);
    const start = w.idx(from.x, from.y);
    const goal = w.idx(to.x, to.y);
    if (!allowed.has(start) || !allowed.has(goal)) return null;
    const queue: number[] = [start];
    prev[start] = -1;
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur === goal) break;
      const cx = cur % w.width;
      const cy = (cur / w.width) | 0;
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (!w.inBounds(nx, ny)) continue;
        const ni = w.idx(nx, ny);
        if (prev[ni] !== -2) continue;
        if (!allowed.has(ni)) continue;
        if (w.elevation[ni] > w.elevation[cur]) continue;
        prev[ni] = cur;
        queue.push(ni);
      }
    }
    if (prev[goal] === -2) return null;
    const path: Tile[] = [];
    let cur = goal;
    while (cur !== -1) {
      path.push({ x: cur % w.width, y: (cur / w.width) | 0 });
      cur = prev[cur];
    }
    path.reverse();
    return path;
  }

  function buildDemo(): void {
    if (!map) return;
    const ink = map.meta.inkstone;
    const spring = findTile((t) => map!.world.terrain[t] === Terrain.Spring, ink);
    const grove = findTile((t) => map!.world.terrain[t] === Terrain.Grove, ink);
    if (!spring || !grove) {
      hud.toast('Demo needs a spring and a grove — none on this Panel.');
      return;
    }
    // Everything the demo builds must sit downhill-or-flat of both sources,
    // because channels cannot climb without the Session-4 Pump card.
    const springReach = floodReachable(spring);
    const groveReach = floodReachable(grove);
    const both = new Set<number>();
    for (const t of springReach) if (groveReach.has(t)) both.add(t);
    if (both.size < 8) {
      hud.toast('Demo could not find flat ground shared by spring and grove — try R.');
      return;
    }

    const isFreePaper = (t: number): boolean => {
      const tile = { x: t % map!.world.width, y: (t / map!.world.width) | 0 };
      return map!.world.terrain[t] === Terrain.Paper && !tileOccupied(tile) && !puddleAt(tile);
    };
    let grinderSpot: Tile | null = null;
    let grinderIdx = -1;
    let bestD = Infinity;
    for (const t of both) {
      if (!isFreePaper(t)) continue;
      const d = Math.abs((t % map!.world.width) - ink.x) + Math.abs(((t / map!.world.width) | 0) - ink.y);
      if (d < bestD) {
        bestD = d;
        grinderIdx = t;
      }
    }
    if (grinderIdx < 0) {
      hud.toast('Demo could not find room for the grinder — try R.');
      return;
    }
    grinderSpot = { x: grinderIdx % map!.world.width, y: (grinderIdx / map!.world.width) | 0 };

    const waterPath = pathWithin(spring, grinderSpot, both);
    const sootPath = pathWithin(grove, grinderSpot, both);
    // A Vat downhill of the grinder gives the ink somewhere to pool.
    let vatSpot: Tile | null = null;
    let inkPath: Tile[] | null = null;
    const grinderFlood = floodReachable(grinderSpot);
    let vatIdx = -1;
    let vatD = Infinity;
    for (const t of grinderFlood) {
      if (t === grinderIdx || !isFreePaper(t)) continue;
      const d = Math.abs((t % map!.world.width) - grinderSpot.x) + Math.abs(((t / map!.world.width) | 0) - grinderSpot.y);
      if (d < vatD) {
        vatD = d;
        vatIdx = t;
      }
    }
    if (vatIdx >= 0) {
      vatSpot = { x: vatIdx % map!.world.width, y: (vatIdx / map!.world.width) | 0 };
      inkPath = pathWithin(grinderSpot, vatSpot, grinderFlood);
    }

    // Demo budget: the tour is not a tutorial run — the Inkstone tops up so
    // every placement lands regardless of the starter stock.
    send({ type: 'grant', amount: 400 });
    send({ type: 'lay', path: waterPath! });
    send({ type: 'lay', path: sootPath! });
    send({ type: 'place', kind: 'Grinder', tile: grinderSpot, hue });
    send({ type: 'place', kind: 'Kiln', tile: grove });
    if (vatSpot && inkPath) {
      send({ type: 'lay', path: inkPath });
      send({ type: 'place', kind: 'Vat', tile: vatSpot });
    }
    hud.toast('Demo works: spring → grinder, kiln feeding Soot. Watch the Black ink gather.');
  }

  function damageRandomChannel(): void {
    const snap = lastSnapshot();
    const chan = client?.channels;
    if (!snap || !map || !chan) return;
    const candidates: number[] = [];
    for (let i = 0; i < chan.length; i++) if (chan[i] > 0) candidates.push(i);
    if (candidates.length === 0) {
      hud.toast('No channels to damage — paint some first (key 1).');
      return;
    }
    const pick = candidates[(Math.random() * candidates.length) | 0];
    send({ type: 'damage', tile: { x: pick % map.world.width, y: (pick / map.world.width) | 0 } });
    hud.toast('The Bleed tears a channel — ink leaks into a Puddle. Patch it with P (1 Black).');
  }

  function loadMap(newSeed: number, newBiomeId?: string): void {
    const biome = getBiome(newBiomeId);
    map = generateMap({ seed: newSeed, biome });
    biomeId = biome.id;

    if (mapScene) {
      scene.remove(mapScene.group);
      mapScene.dispose();
    }
    if (dressing) {
      scene.remove(dressing.group);
      dressing.dispose();
    }
    if (actors) {
      scene.remove(actors.group);
      actors.dispose();
    }
    if (flowView) {
      scene.remove(flowView.group);
      flowView.dispose();
    }
    client?.dispose();
    flowView = createFlowView(map.world, (x, y) => mapScene!.tileToWorld(x, y), fx);
    scene.add(flowView.group);
    mapScene = buildMapScene(map, tex);
    scene.add(mapScene.group);
    dressing = buildDressing(map, tex);
    scene.add(dressing.group);

    client = createSimClient(map.world, newSeed, () => {
      simMode = 'inline';
      hud.toast('Worker unavailable — inline sim (identical hashes).');
    });
    simMode = 'worker';

    const w = map.world.width;
    const h = map.world.height;
    rig.setBounds(-w / 2 + 6, w / 2 - 6, -h / 2 + 6, h / 2 - 6);
    rig.zoom = 1.3;
    const spawn = mapScene.tileToWorld(map.meta.inkstone.x, map.meta.inkstone.y);
    rig.target.set(spawn.x, 0, spawn.z);
    rig.update();

    const marchPath = riverPath(map.world, map.meta.inkstone).map((p) => ({
      x: p.x - w / 2 + 0.5,
      y: p.y - h / 2 + 0.5,
    }));
    actors = buildActors(tex, { x: spawn.x, y: spawn.z }, marchPath);
    scene.add(actors.group);

    if (controls) controls.dispose();
    controls = attachControls(renderer.domElement, rig, map.world, {
      onHover(tile) {
        if (mapScene && tile) {
          const p = mapScene.tileToWorld(tile.x, tile.y);
          mapScene.hover.position.set(p.x, p.y + 0.03, p.z);
          mapScene.hover.visible = true;
        } else if (mapScene) {
          mapScene.hover.visible = false;
        }
        // Idle hover previews: channel extension, or the machine ghost cell.
        if (tool === 'channel' && dragPath.length === 0 && tile && controls?.tool === 'channel') {
          dragPath = [tile];
          updateChannelGhost();
          dragPath = [];
        } else if (tool === 'machine' && tile) {
          flowView?.setGhost({
            kind: 'machine',
            tiles: [tile],
            valid: machineGhostValid(tile),
            cost: machineCost(),
          });
        } else if (flowView && tool !== 'channel') {
          flowView.setGhost({ kind: 'none', tiles: [], valid: true, cost: 0 });
        }
        hud.setHover(inspect(tile));
      },
      onRegenerate() {
        loadMap((Math.random() * 0x7fffffff) | 0, biomeId);
      },
      onToggleHud() {
        hud.toggle();
      },
      onChannelStart(path) {
        dragPath = path;
        updateChannelGhost();
      },
      onChannelMove(path) {
        dragPath = path;
        updateChannelGhost();
      },
      onChannelCommit(path) {
        send({ type: 'lay', path });
        dragPath = [];
        updateChannelGhost();
      },
      onChannelCancel() {
        dragPath = [];
        flowView?.setGhost({ kind: 'none', tiles: [], valid: true, cost: 0 });
      },
      onTileAction(tile) {
        if (tool === 'machine' && machineKind) {
          send({ type: 'place', kind: machineKind, tile, hue });
        } else if (tool === 'erase') {
          send({ type: 'erase', tile });
        } else if (tool === 'toggle') {
          send({ type: 'toggle', tile });
        } else if (tool === 'conduit') {
          send({ type: 'conduit', tile });
        } else if (tool === 'patch') {
          send({ type: 'patch', tile });
        } else if (tool === 'rotate') {
          send({ type: 'rotate', tile });
        }
      },
      onTileSecondary(tile) {
        if (tile) send({ type: 'rotate', tile });
        else selectToolKey('1');
      },
    });

    hud.setMap(map);
    hud.setHue(hue);
    selectToolKey(toolKey);
  }

  // --- channel drag ghost ------------------------------------------------------
  let dragPath: Tile[] = [];

  function updateChannelGhost(): void {
    if (!map) return;
    const path = dragPath.length >= 1 ? dragPath : [];
    if (path.length === 0) {
      flowView?.setGhost({ kind: 'none', tiles: [], valid: true, cost: 0 });
      return;
    }
    const allBuildable = path.every((t) => buildable(map!.world.idx(t.x, t.y)));
    const uphill = path.some((t, i) => {
      if (i === 0) return false;
      const prev = map!.world.idx(path[i - 1].x, path[i - 1].y);
      const cur = map!.world.idx(t.x, t.y);
      return map!.world.elevation[cur] > map!.world.elevation[prev];
    });
    const cost = pathCost(path);
    const stock = lastSnapshot()?.stock[0] ?? 0;
    const valid = allBuildable && !uphill && stock >= cost;
    flowView?.setGhost({ kind: 'channel', tiles: path, valid, cost });
  }

  function inspect(tile: Tile | null): string {
    if (!tile || !map) return '';
    const { world } = map;
    const i = world.idx(tile.x, tile.y);
    const names = [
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
    const snap = lastSnapshot();
    const mach = snap?.machines.find((m) => m.tile === i);
    let extra = '';
    if (mach) {
      const kindNames = [
        'Kiln',
        'Quarry',
        'Grinder',
        'Vat',
        'Splitter',
        'Filter',
        'Sluice',
        'Dew Lure',
        'Seat',
        'Inkstone Vat',
      ];
      extra = ` · ${kindNames[mach.kind] ?? '?'}`;
      if (mach.kind === MachineKind.Seat) {
        extra += ` charge ${mach.charge}/${mach.chargeCap}`;
        if (mach.harmony) extra += ' · Harmony +15%';
        if (mach.cycle) extra += ' · Perfect Cycle +30%';
      }
      if (mach.kind === MachineKind.Vat || mach.kind === MachineKind.InkstoneVat) {
        extra += ` fill ${(mach.fill * 100).toFixed(0)}%`;
      }
      if (mach.kind === MachineKind.Grinder) extra += ` water ${mach.waterBuf} pig ${mach.pigBuf}`;
      if (mach.stall === 1) extra += ' · STALLED';
    }
    return `(${tile.x},${tile.y}) ${names[world.terrain[i]]} · tier ${world.elevation[i]}${extra}`;
  }

  // --- debug keys (presentation only) ------------------------------------------
  const onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (k === 'e') {
      toggleSurge();
    } else if (k === 'b') {
      buildDemo();
    } else if (k === 'k') {
      damageRandomChannel();
    } else if (k === 'c') {
      cycleHue();
    } else if (k >= '1' && k <= '9') {
      selectToolKey(k);
    } else if (k === '0') {
      selectToolKey('0');
    } else if (k === 'q') {
      selectToolKey('Q');
    } else if (k === 'p') {
      selectToolKey('P');
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // --- deterministic loop ----------------------------------------------------
  let tick = 0;
  const loop = new FixedStepLoop({
    stepHz: SIM_HZ,
    maxCatchUpSteps: MAX_CATCH_UP_STEPS,
    onTick() {
      // The sim ticks inside the worker (or the inline fallback client);
      // the main thread only advances the interpolation clock.
      tick++;
    },
  });

  // --- frame loop ------------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  let fpsEma = 0;
  let lastBlackStock = -1;

  /** Tile index → world position for FX placement. */
  const tileWorldPos = (i: number): THREE.Vector3 | null =>
    map && mapScene ? mapScene.tileToWorld(i % map.world.width, (i / map.world.width) | 0) : null;

  const frame = (now: number): void => {
    const dtMs = Math.min(200, Math.max(0, now - last));
    last = now;
    loop.advance(dtMs);
    if (dtMs > 0) {
      const instant = 1000 / dtMs;
      fpsEma = fpsEma === 0 ? instant : fpsEma * 0.9 + instant * 0.1;
    }
    const alpha = loop.alpha;
    const snap = lastSnapshot();
    if (snap && flowView && client) {
      const xy = client.interpolatedXY(alpha);
      flowView.update(snap, alpha, xy, dtMs);
      hud.setStock(snap.stock);
      if (snap.stock[0] !== lastBlackStock) {
        lastBlackStock = snap.stock[0];
        hud.setAffordable(lastBlackStock);
      }
      hud.setTelemetry({
        drops: snap.dropCount,
        waiting: snap.waiting,
        stalls: snap.stalls,
        tickMs: snap.tickMs,
        mode: simMode,
      });

      // --- snapshot events → presentation FX (throttled where floods) ------
      let groundSplashes = 0;
      for (const ev of snap.events) {
        const p = tileWorldPos(ev.i);
        switch (ev.t) {
          case EvCode.Built:
            if (p) {
              fx.burst(p.x, p.z, 0x2b2620, 12);
              fx.puff(p.x, p.z, 0x4a453d, 0.8);
              fx.shake(0.05);
            }
            break;
          case EvCode.Channel:
            if (p) fx.dab(p.x, p.z, 0x232028);
            break;
          case EvCode.Conduit:
            if (p) {
              fx.sparkle(p.x, p.z, 0xd8b45a, 12);
              fx.ripple(p.x, p.z, 0xd8b45a, 0.85);
            }
            break;
          case EvCode.Erased:
            if (p) fx.poof(p.x, p.z);
            break;
          case EvCode.Toggled:
          case EvCode.Rotated:
            if (p) fx.puff(p.x, p.z, 0x6a645c, 0.5);
            break;
          case EvCode.Patched:
            if (p) {
              fx.heal(p.x, p.z);
              fx.flash('#d8b45a', 0.08);
            }
            break;
          case EvCode.Leaked:
            if (p) {
              fx.splash(p.x, p.z, 0x232028, 1.15);
              fx.shake(0.17);
              fx.flash('#a04030', 0.2);
            }
            break;
          case EvCode.Ash:
            if (p) fx.puff(p.x, p.z, 0x55504b, 0.95);
            break;
          case EvCode.VatLost:
            if (p) fx.splash(p.x, p.z, 0x232028, 0.7);
            break;
          case EvCode.Sipped:
            if (p) {
              const c = HUE_COLORS[ev.v] ?? 0xd8b45a;
              fx.sparkle(p.x, p.z, c, 10);
              fx.floatText(p.x, p.z, '+Charge', '#c9973a');
            }
            break;
          case EvCode.Ground:
            if (p && groundSplashes < 5) {
              groundSplashes++;
              fx.sparkle(p.x, p.z, substanceColor(ev.v), 6);
            }
            break;
          case EvCode.VatFull:
            if (p) fx.floatText(p.x, p.z, 'vat full', '#bf3f2c');
            break;
          case EvCode.Exhausted:
            if (p) fx.puff(p.x, p.z, 0x8a8378, 0.6);
            break;
          case EvCode.Rejected:
            fx.shake(0.07);
            fx.flash('#bf3f2c', 0.12);
            break;
          default:
            break;
        }
        if (ev.t === EvCode.Rejected) {
          const reasons = [
            '',
            'not enough Black ink',
            'terrain forbids it',
            'uphill — needs the Pump (Session 4)',
            'tiles must connect',
            'tile is occupied',
            'ink would spill into a puddle',
            'wrong spot for this machine',
            'wrong machine',
            'nothing there',
          ];
          hud.toast(`The brush refuses: ${reasons[ev.v] ?? 'no reason'}.`);
        }
      }
    }
    actors?.update(dtMs);
    dressing?.update(dtMs);
    rig.update(dtMs);
    fx.update(dtMs, rig.target);
    fx.applyShake(rig.camera);
    renderer.render(scene, rig.camera);
    hud.frame({ tick, fps: fpsEma });
    raf = requestAnimationFrame(frame);
  };

  // --- resize ------------------------------------------------------------------
  const resize = (): void => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w === 0 || h === 0) return;
    renderer.setSize(w, h, false);
    rig.setViewport(w, h);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  loadMap(seed, biomeId);
  hud.toast(
    isCoarse
      ? 'Paint channels (key 1 or the toolbox), seat machines, watch the ink flow. Two fingers pan and pinch-zoom.'
      : 'Paint channels (drag with key 1), seat machines, watch the ink flow. B builds a demo.',
  );
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      controls?.dispose();
      client?.dispose();
      mapScene?.dispose();
      dressing?.dispose();
      actors?.dispose();
      flowView?.dispose();
      fx.dispose();
      hud.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
    regenerate(newSeed, newBiomeId) {
      seed = newSeed ?? (Math.random() * 0x7fffffff) | 0;
      loadMap(seed, newBiomeId);
    },
    get debug() {
      return {
        get actors() {
          return actors
            ? {
                demoVisible: actors.group.visible,
                children: actors.group.children.length,
                walkers: actors.stats(),
              }
            : null;
        },
        get pathInfo() {
          return actors ? actors.pathInfo() : null;
        },
        get seed() {
          return seed;
        },
        get tickCount() {
          return tick;
        },
        get mapHash() {
          return map?.hash ?? '';
        },
        get flow() {
          const snap = lastSnapshot();
          return snap
            ? {
                drops: snap.dropCount,
                waiting: snap.waiting,
                stalls: snap.stalls,
                machines: snap.machines.length,
                puddles: snap.puddles.length,
                stock: snap.stock,
                tickMs: snap.tickMs,
                chanTiles: client?.channels
                  ? client.channels.reduce((a, v) => a + (v > 0 ? 1 : 0), 0)
                  : -1,
                hash: client?.inline?.hash() ?? null,
                mode: simMode,
              }
            : null;
        },
        buildDemo,
        damageRandomChannel,
        patchFirstPuddle() {
          const snap = lastSnapshot();
          if (!snap || !map) return;
          const puddle = snap.puddles.find((p) => p.kind === 0);
          if (!puddle) return;
          send({
            type: 'patch',
            tile: { x: puddle.tile % map.world.width, y: (puddle.tile / map.world.width) | 0 },
          });
        },
      };
    },
  };
}
