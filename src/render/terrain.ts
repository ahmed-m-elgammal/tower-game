/**
 * Paper scene (Session 2 art pass): instanced washi-paper tiles with
 * hand-made fiber texture (per-instance UV offsets so no two tiles sample
 * the same patch), sumi edge underlay, and spring water discs. Structures,
 * props and channels render as sprites in dressing.ts; the full wet-canvas /
 * NPR shader pipeline arrives in Session 6 (GDD §16.2).
 */

import * as THREE from 'three';
import type { GeneratedMap } from '../sim/mapgen';
import { Terrain, World } from '../sim/world';
import { COLORS, tileDisplayColor } from './palette';
import type { AssetTextures } from './assets';

const ELEVATION_STEP = 0.12;

export interface MapScene {
  group: THREE.Group;
  hover: THREE.LineSegments;
  /** World position of a tile's center. */
  tileToWorld(x: number, y: number): THREE.Vector3;
  dispose(): void;
}

export function buildMapScene(map: GeneratedMap, tex: AssetTextures): MapScene {
  const { world, meta } = map;
  const W = world.width;
  const H = world.height;
  const group = new THREE.Group();

  const tileY = (i: number): number => world.elevation[i] * ELEVATION_STEP;

  // --- terrain tiles: paper fiber texture + per-tile wash tint ---------------
  const paperTex = tex.paperTex;
  paperTex.wrapS = THREE.RepeatWrapping;
  paperTex.wrapT = THREE.RepeatWrapping;

  const tileGeo = new THREE.PlaneGeometry(1, 1);
  tileGeo.rotateX(-Math.PI / 2);
  const tileMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  // Each instance samples a different quadrant of the paper texture so the
  // sheet never reads as tiling (onBeforeCompile injection, three r169).
  tileMat.onBeforeCompile = (shader) => {
    shader.uniforms.uvPatch = { value: 0.5 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aUvOff;\nuniform float uvPatch;',
      )
      .replace(
        '#include <map_vertex>',
        '#include <map_vertex>\n#ifdef USE_MAP\n\tvMapUv = vMapUv * uvPatch + aUvOff;\n#endif',
      );
  };
  const tiles = new THREE.InstancedMesh(tileGeo, tileMat, W * H);

  const uvOff = new Float32Array(W * H * 2);
  for (let i = 0; i < W * H; i++) {
    uvOff[i * 2] = ((Math.imul(i + 11, 73856093) >>> 0) % 16) / 16 * 0.75;
    uvOff[i * 2 + 1] = ((Math.imul(i + 7, 19349663) >>> 0) % 16) / 16 * 0.75;
  }
  tileGeo.setAttribute('aUvOff', new THREE.InstancedBufferAttribute(uvOff, 2));

  const edgeGeo = new THREE.PlaneGeometry(1.1, 1.1);
  edgeGeo.rotateX(-Math.PI / 2);
  const edgeMat = new THREE.MeshBasicMaterial({
    color: COLORS.inkEdge,
    transparent: true,
    opacity: 0.1,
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

  // --- accents kept from the gray-box (springs only) --------------------------
  const accents = new THREE.Group();
  const flat = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  // Springs: pale water discs
  const springGeo = flat(new THREE.CircleGeometry(0.36, 24));
  const springMat = new THREE.MeshBasicMaterial({ color: COLORS.spring, transparent: true, opacity: 0.6 });
  for (const s of meta.springs) {
    const disc = new THREE.Mesh(springGeo, springMat);
    disc.position.set(
      s.x - W / 2 + 0.5,
      tileY(world.idx(s.x, s.y)) + 0.03,
      s.y - H / 2 + 0.5,
    );
    accents.add(disc);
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
