/**
 * Game bootstrap (Session 2 art pass).
 *
 * Sim (fixed 30 Hz, deterministic) -> presentation (three.js, tilted ortho).
 * Session 2 dresses the Paper with the sumi-e asset set: washi tiles, ink
 * channels, element towers, props, the wandering painter and a demo surge.
 * The flow graph, hero control and deck plug into the same seams in later
 * sessions (GDD §18.2 architecture).
 */

import * as THREE from 'three';
import { DEFAULT_SEED, MAX_CATCH_UP_STEPS, SIM_HZ } from './config';
import { getBiome } from './content';
import { generateMap, type GeneratedMap } from './sim/mapgen';
import { FixedStepLoop } from './sim/loop';
import { createCameraRig, type CameraRig } from './render/camera';
import { attachControls } from './render/input';
import { buildMapScene, type MapScene } from './render/terrain';
import { buildDressing, riverPath, type Dressing } from './render/dressing';
import { buildActors, type Actors } from './render/actors';
import { loadAssets, type AssetTextures } from './render/assets';
import { createHud, type Hud } from './ui/hud';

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
  const hud: Hud = createHud(container);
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
  let detachControls: (() => void) | null = null;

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
    mapScene = buildMapScene(map, tex);
    scene.add(mapScene.group);
    dressing = buildDressing(map, tex);
    scene.add(dressing.group);

    const w = map.world.width;
    const h = map.world.height;
    rig.setBounds(-w / 2 + 6, w / 2 - 6, -h / 2 + 6, h / 2 - 6);
    rig.zoom = 0.95;
    const spawn = mapScene.tileToWorld(map.meta.inkstone.x, map.meta.inkstone.y);
    rig.target.set(spawn.x, 0, spawn.z);
    rig.update();

    const w2 = map.world.width;
    const h2 = map.world.height;
    const marchPath = riverPath(map.world, map.meta.inkstone).map((p) => ({
      x: p.x - w2 / 2 + 0.5,
      y: p.y - h2 / 2 + 0.5,
    }));
    actors = buildActors(tex, { x: spawn.x, y: spawn.z }, marchPath);
    scene.add(actors.group);

    if (detachControls) detachControls();
    detachControls = attachControls(renderer.domElement, rig, map.world, {
      onHover(tile) {
        if (mapScene && tile) {
          const p = mapScene.tileToWorld(tile.x, tile.y);
          mapScene.hover.position.set(p.x, p.y + 0.03, p.z);
          mapScene.hover.visible = true;
        } else if (mapScene) {
          mapScene.hover.visible = false;
        }
        hud.setHover(tile);
      },
      onRegenerate() {
        loadMap((Math.random() * 0x7fffffff) | 0, biomeId);
      },
      onToggleHud() {
        hud.toggle();
      },
    });

    hud.setMap(map);
  }

  // --- demo surge toggle (presentation only) ---------------------------------
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key.toLowerCase() === 'e') {
      if (actors) {
        const next = !actors.group.visible || !actors.group.children.some((c) => c.visible);
        actors.toggleDemo(next);
        hud.toast(next ? 'The Bleed stirs — demo surge marching.' : 'Demo surge dismissed.');
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // --- deterministic loop ----------------------------------------------------
  let tick = 0;
  const loop = new FixedStepLoop({
    stepHz: SIM_HZ,
    maxCatchUpSteps: MAX_CATCH_UP_STEPS,
    onTick() {
      tick++;
      // Session 3+: flow graph, appetite fields, deck systems subscribe here.
    },
  });

  // --- frame loop ------------------------------------------------------------
  let raf = 0;
  let last = performance.now();
  let fpsEma = 0;

  const frame = (now: number): void => {
    // rAF timestamps can precede the registration moment on the first frame;
    // clamp to >= 0 while keeping the 200 ms slow-frame cap.
    const dtMs = Math.min(200, Math.max(0, now - last));
    last = now;
    loop.advance(dtMs);
    if (dtMs > 0) {
      const instant = 1000 / dtMs;
      fpsEma = fpsEma === 0 ? instant : fpsEma * 0.9 + instant * 0.1;
    }
    actors?.update(dtMs);
    rig.update();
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
  hud.toast('Session 2 — ink & paper art pass. R new seed · E demo surge · H hud.');
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      detachControls?.();
      mapScene?.dispose();
      dressing?.dispose();
      actors?.dispose();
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
      };
    },
  };
}
