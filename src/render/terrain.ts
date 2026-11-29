/**
 * Paper scene ("the board must read" pass): the ground is ONE painted canvas
 * (groundPaint.ts) mounted as a single textured plane — watercolor washes,
 * brush details, road beds, ponds and a sumi frame. No more per-tile color
 * jitter. Structures, props, ribbons and FX render as sprites/meshes above
 * it (dressing.ts, flowView.ts).
 *
 * The sim's elevation tiers are still used for gameplay (flow direction,
 * placement rules); visually the Paper is flat, with shading baked into the
 * paint. `tileToWorld` keeps the same signature — y is just flat now.
 */

import * as THREE from 'three';
import type { GeneratedMap } from '../sim/mapgen';
import { World } from '../sim/world';
import { paintGround } from './groundPaint';
import type { AssetTextures } from './assets';

export interface MapScene {
  group: THREE.Group;
  hover: THREE.LineSegments;
  /** World position of a tile's center. */
  tileToWorld(x: number, y: number): THREE.Vector3;
  dispose(): void;
}

export function buildMapScene(map: GeneratedMap, _tex: AssetTextures): MapScene {
  const { world } = map;
  const W = world.width;
  const H = world.height;
  const group = new THREE.Group();

  // --- painted ground plane ----------------------------------------------------
  const paint = paintGround(world, map.meta, map.meta.seed);
  const tex = new THREE.CanvasTexture(paint.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const gw = (W + paint.margin * 2);
  const gh = (H + paint.margin * 2);
  const groundGeo = new THREE.PlaneGeometry(gw, gh);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.y = -0.02;
  ground.renderOrder = 0;
  group.add(ground);

  // --- hover outline -----------------------------------------------------------
  const hoverGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.06, 1.06).rotateX(-Math.PI / 2));
  const hover = new THREE.LineSegments(hoverGeo, new THREE.LineBasicMaterial({ color: 0x1b1b1f }));
  hover.visible = false;
  hover.position.y = 0.05;
  group.add(hover);

  return {
    group,
    hover,
    tileToWorld(x, y) {
      const i = world.idx(Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y)));
      void i;
      return new THREE.Vector3(x - W / 2 + 0.5, 0, y - H / 2 + 0.5);
    },
    dispose() {
      tex.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      hoverGeo.dispose();
      (hover.material as THREE.Material).dispose();
    },
  };
}

/** Convert a world point back to tile coordinates (hover picking). */
export function worldToTile(world: World, wx: number, wz: number): { x: number; y: number } | null {
  const x = Math.floor(wx + world.width / 2);
  const y = Math.floor(wz + world.height / 2);
  if (!world.inBounds(x, y)) return null;
  return { x, y };
}
