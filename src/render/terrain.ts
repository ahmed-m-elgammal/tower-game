/**
 * Gray-box map scene (Session 1): instanced ink tiles with a sumi edge
 * underlay (hand-drawn linework), plus 3D accents for Inkstone, Wells,
 * Springs, Veins, Groves and landmarks. The full wet-canvas / NPR shader
 * pipeline arrives in Session 6 (GDD §16.2).
 */

import * as THREE from 'three';
import type { GeneratedMap } from '../sim/mapgen';
import { Terrain, World } from '../sim/world';
import { COLORS, HUE_COLORS, tileDisplayColor } from './palette';

const ELEVATION_STEP = 0.12;

export interface MapScene {
  group: THREE.Group;
  hover: THREE.LineSegments;
  /** World position of a tile's center. */
  tileToWorld(x: number, y: number): THREE.Vector3;
  dispose(): void;
}

export function buildMapScene(map: GeneratedMap): MapScene {
  const { world, meta } = map;
  const W = world.width;
  const H = world.height;
  const group = new THREE.Group();

  const tileY = (i: number): number => world.elevation[i] * ELEVATION_STEP;

  // --- terrain tiles -------------------------------------------------------
  const tileGeo = new THREE.PlaneGeometry(1, 1);
  tileGeo.rotateX(-Math.PI / 2);
  const tileMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, W * H);

  const edgeGeo = new THREE.PlaneGeometry(1.1, 1.1);
  edgeGeo.rotateX(-Math.PI / 2);
  const edgeMat = new THREE.MeshBasicMaterial({
    color: COLORS.inkEdge,
    transparent: true,
    opacity: 0.28,
  });
  const edges = new THREE.InstancedMesh(edgeGeo, edgeMat, W * H);

  const m4 = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = world.idx(x, y);
      const px = x - W / 2 + 0.5;
      const pz = y - H / 2 + 0.5;
      m4.makeTranslation(px, tileY(i), pz);
      tiles.setMatrixAt(i, m4);
      edges.setMatrixAt(i, m4.makeTranslation(px, tileY(i) - 0.015, pz));
      tiles.setColorAt(i, color.setHex(tileDisplayColor(world, i)));
    }
  }
  tiles.instanceMatrix.needsUpdate = true;
  edges.instanceMatrix.needsUpdate = true;
  if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
  group.add(edges, tiles);

  // --- accents -------------------------------------------------------------
  const accents = new THREE.Group();

  const flat = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  // Inkstone slab + seal rim
  const inkX = meta.inkstone.x - W / 2 + 0.5;
  const inkZ = meta.inkstone.y - H / 2 + 0.5;
  const inkY = tileY(world.idx(meta.inkstone.x, meta.inkstone.y));
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.55, 1.7),
    new THREE.MeshLambertMaterial({ color: COLORS.inkstone }),
  );
  slab.position.set(inkX, inkY + 0.28, inkZ);
  const rim = new THREE.Mesh(
    flat(new THREE.RingGeometry(1.15, 1.32, 40)),
    new THREE.MeshBasicMaterial({ color: COLORS.inkEdge }),
  );
  rim.position.set(inkX, inkY + 0.02, inkZ);
  accents.add(slab, rim);

  // Wells: indigo rings
  const wellRingGeo = flat(new THREE.RingGeometry(0.5, 0.74, 32));
  const wellCoreGeo = flat(new THREE.CircleGeometry(0.3, 24));
  for (const w of meta.wells) {
    const px = w.x - W / 2 + 0.5;
    const pz = w.y - H / 2 + 0.5;
    const py = tileY(world.idx(w.x, w.y)) + 0.02;
    const ring = new THREE.Mesh(
      wellRingGeo,
      new THREE.MeshBasicMaterial({ color: COLORS.wellRim, side: THREE.DoubleSide }),
    );
    ring.position.set(px, py, pz);
    const core = new THREE.Mesh(wellCoreGeo, new THREE.MeshBasicMaterial({ color: COLORS.well }));
    core.position.set(px, py + 0.005, pz);
    accents.add(ring, core);
  }

  // Springs: water discs
  const springGeo = flat(new THREE.CircleGeometry(0.42, 24));
  for (const s of meta.springs) {
    const px = s.x - W / 2 + 0.5;
    const pz = s.y - H / 2 + 0.5;
    const disc = new THREE.Mesh(springGeo, new THREE.MeshBasicMaterial({ color: COLORS.spring }));
    disc.position.set(px, tileY(world.idx(s.x, s.y)) + 0.03, pz);
    accents.add(disc);
  }

  // Veins: hue stones at centers
  const veinStoneGeo = new THREE.BoxGeometry(0.34, 0.34, 0.34);
  for (const v of meta.veins) {
    const px = v.center.x - W / 2 + 0.5;
    const pz = v.center.y - H / 2 + 0.5;
    const stone = new THREE.Mesh(
      veinStoneGeo,
      new THREE.MeshLambertMaterial({ color: HUE_COLORS[v.hue] }),
    );
    stone.position.set(px, tileY(world.idx(v.center.x, v.center.y)) + 0.17, pz);
    stone.rotation.y = v.center.x * 0.7;
    accents.add(stone);
  }

  // Groves: darker discs
  const groveGeo = flat(new THREE.CircleGeometry(0.38, 20));
  for (const g of meta.groves) {
    const disc = new THREE.Mesh(groveGeo, new THREE.MeshBasicMaterial({ color: COLORS.grove }));
    disc.position.set(
      g.center.x - W / 2 + 0.5,
      tileY(world.idx(g.center.x, g.center.y)) + 0.03,
      g.center.y - H / 2 + 0.5,
    );
    accents.add(disc);
  }

  // Landmark seal-stones
  const stoneGeo = new THREE.ConeGeometry(0.2, 0.4, 5);
  for (const l of meta.landmarks) {
    const stone = new THREE.Mesh(stoneGeo, new THREE.MeshLambertMaterial({ color: 0x8f8878 }));
    stone.position.set(l.x - W / 2 + 0.5, tileY(world.idx(l.x, l.y)) + 0.2, l.y - H / 2 + 0.5);
    accents.add(stone);
  }

  group.add(accents);

  // --- hover outline ---------------------------------------------------------
  const hoverGeo = new THREE.EdgesGeometry(flat(new THREE.PlaneGeometry(1.06, 1.06)));
  const hover = new THREE.LineSegments(hoverGeo, new THREE.LineBasicMaterial({ color: 0x1b1b1f }));
  hover.visible = false;
  hover.position.y = 0.03;
  group.add(hover);

  return {
    group,
    hover,
    tileToWorld(x, y) {
      const i = world.idx(Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y)));
      return new THREE.Vector3(x - W / 2 + 0.5, tileY(i), y - H / 2 + 0.5);
    },
    dispose() {
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
    },
  };
}

/** Convert a world point back to tile coordinates (hover picking). */
export function worldToTile(world: World, wx: number, wz: number): { x: number; y: number } | null {
  const x = Math.floor(wx + world.width / 2);
  const y = Math.floor(wz + world.height / 2);
  if (!world.inBounds(x, y)) return null;
  if (world.terrain[world.idx(x, y)] === Terrain.Rock) return { x, y }; // still highlight
  return { x, y };
}
