/**
 * Asset loading (Session 2 art pass).
 *
 * All sprites live in /public/assets, generated with the sumi-e art pipeline
 * (AI generation -> white->alpha background removal -> trim -> resize; see
 * scripts/process_sumi_assets.py). Sprites render as camera-facing billboards
 * which matches the tilted orthographic view and keeps the hand-painted look.
 */

import * as THREE from 'three';

/** Logical name -> path under /assets. */
export const ASSETS = {
  paperTex: 'paper/paper-tex.png',
  mtnFar: 'env/mtn-far.png',
  mtnNear: 'env/mtn-near.png',
  maple: 'env/prop-maple.png',
  sakura: 'env/prop-sakura.png',
  pine: 'env/prop-pine.png',
  lantern: 'env/prop-lantern.png',
  banner: 'env/prop-banner.png',
  torii: 'env/prop-torii.png',
  pagoda: 'env/prop-pagoda.png',
  bridge: 'env/prop-bridge.png',
  rock: 'env/prop-rock.png',
  reeds: 'env/prop-reeds.png',
  towerWell: 'towers/tower-well.png',
  towerWater: 'towers/tower-water.png',
  towerBamboo: 'towers/tower-bamboo.png',
  towerFire: 'towers/tower-fire.png',
  towerEarth: 'towers/tower-earth.png',
  towerGold: 'towers/tower-gold.png',
  towerInk: 'towers/tower-ink.png',
  blot: 'enemies/enemy-blot.png',
  blotFire: 'enemies/enemy-blot-fire.png',
  ghost: 'enemies/enemy-ghost.png',
  hero: 'hero/hero-painter.png',
  swirl: 'fx/fx-swirl.png',
  pathInk: 'path/path-ink.png',
} as const;

/**
 * Public-asset root, honoring Vite's deploy base so builds hosted under a
 * sub-path (GitHub Pages /tower-game/) resolve textures and HUD art.
 */
const RAW_BASE: string = import.meta.env.BASE_URL ?? '/';
export const ASSET_BASE = `${RAW_BASE.endsWith('/') ? RAW_BASE : `${RAW_BASE}/`}assets`;

export type AssetName = keyof typeof ASSETS;
export type AssetTextures = Record<AssetName, THREE.Texture>;

/** Load every asset; resolves once all textures are ready. */
export async function loadAssets(onProgress?: (done: number, total: number) => void): Promise<AssetTextures> {
  const entries = Object.entries(ASSETS) as [AssetName, string][];
  const loader = new THREE.TextureLoader();
  const out = {} as AssetTextures;
  let done = 0;

  await Promise.all(
    entries.map(async ([name, path]) => {
      const tex = await loader.loadAsync(`${ASSET_BASE}/${path}`);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      done++;
      onProgress?.(done, entries.length);
      out[name] = tex;
    }),
  );
  return out;
}

export interface SpriteOptions {
  /** World-space height (width follows texture aspect). */
  height?: number;
  /** World-space width override (for stretched strokes). */
  width?: number;
  opacity?: number;
  rotation?: number;
  /** Render order for transparent sorting (default 10). */
  order?: number;
  tint?: number;
}

/** Create a billboard sprite with sumi-appropriate transparency settings. */
export function makeSprite(tex: THREE.Texture, opts: SpriteOptions = {}): THREE.Sprite {
  const aspect = tex.image ? tex.image.width / tex.image.height : 1;
  const h = opts.height ?? 1;
  const w = opts.width ?? h * aspect;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: opts.opacity ?? 1,
    rotation: opts.rotation ?? 0,
    color: opts.tint ?? 0xffffff,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(w, h, 1);
  sprite.renderOrder = opts.order ?? 10;
  return sprite;
}

/** Procedural textures that don't need AI art (gold path dots, mist veils). */
export function makeGlowTexture(inner: string, outer: string): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, outer);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
