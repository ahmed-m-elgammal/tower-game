/**
 * Game bootstrap (Session 1 gray-box).
 *
 * Sim (fixed 30 Hz, deterministic) -> presentation (three.js, tilted ortho).
 * Session 1 wires the loop, map generation and the paper view; the flow
 * graph, hero, enemies and deck plug into the same onTick seam in later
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
  };
}

export function createGame(container: HTMLElement, opts: GameOptions = {}): GameHandle {
  const urlSeed = Number(new URLSearchParams(window.location.search).get('seed'));
  let seed =
    opts.seed ?? (Number.isFinite(urlSeed) && urlSeed > 0 ? Math.floor(urlSeed) : DEFAULT_SEED);
  let biomeId: string | undefined =
    opts.biomeId ?? new URLSearchParams(window.location.search).get('biome') ?? undefined;

  // --- renderer ------------------------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.domElement.className = 'game-canvas';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe8dfc8);
  scene.add(new THREE.HemisphereLight(0xfff6e0, 0x6b6255, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 0.8);
  sun.position.set(20, 30, 10);
  scene.add(sun);

  const rig: CameraRig = createCameraRig(1);
  const hud: Hud = createHud(container);

  let map: GeneratedMap | null = null;
  let mapScene: MapScene | null = null;
  let detachControls: (() => void) | null = null;

  function loadMap(newSeed: number, newBiomeId?: string): void {
    const biome = getBiome(newBiomeId);
    map = generateMap({ seed: newSeed, biome });
    biomeId = biome.id;

    if (mapScene) {
      scene.remove(mapScene.group);
      mapScene.dispose();
    }
    mapScene = buildMapScene(map);
    scene.add(mapScene.group);

    const w = map.world.width;
    const h = map.world.height;
    rig.setBounds(-w / 2 + 6, w / 2 - 6, -h / 2 + 6, h / 2 - 6);
    rig.zoom = 1.15;
    const spawn = mapScene.tileToWorld(map.meta.inkstone.x, map.meta.inkstone.y);
    rig.target.set(spawn.x, 0, spawn.z);
    rig.update();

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

  // --- deterministic loop ----------------------------------------------------
  let tick = 0;
  const loop = new FixedStepLoop({
    stepHz: SIM_HZ,
    maxCatchUpSteps: MAX_CATCH_UP_STEPS,
    onTick() {
      tick++;
      // Session 2+: flow graph, appetite fields, deck systems subscribe here.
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
  hud.toast('Session 1 — deterministic sim core + procedural Panels. Press R for a new seed.');
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      detachControls?.();
      mapScene?.dispose();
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
