/**
 * Scene dressing (Session 2 art pass): places the hand-painted sprite set on
 * the deterministic Panel — element towers on pigment veins, ink wells on
 * spawn points, the ink heart on the Inkstone, trees on groves, rocks and
 * reeds, landmark structures, and glossy ink-channel strokes along rivers
 * with gold drops — plus the shan-shui mountain backdrop behind the Paper.
 *
 * Presentation-only: nothing here feeds the simulation.
 */

import * as THREE from 'three';
import type { GeneratedMap } from '../sim/mapgen';
import { ElementHue, Terrain, type World } from '../sim/world';
import { makeGlowTexture, makeSprite, type AssetTextures } from './assets';

/** Deterministic per-map RNG for placement jitter (visual only). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VEIN_TOWER: Record<ElementHue, keyof AssetTextures> = {
  [ElementHue.Water]: 'towerWater',
  [ElementHue.Wood]: 'towerBamboo',
  [ElementHue.Fire]: 'towerFire',
  [ElementHue.Earth]: 'towerEarth',
  [ElementHue.Metal]: 'towerGold',
};

export interface Dressing {
  group: THREE.Group;
  /** Textures reused by actors (ink decals). */
  fx: { swirl: THREE.Texture; shadow: THREE.Texture };
  dispose(): void;
}

export function buildDressing(map: GeneratedMap, tex: AssetTextures): Dressing {
  const { world, meta } = map;
  const W = world.width;
  const H = world.height;
  const group = new THREE.Group();
  const rng = mulberry32(meta.seed ^ 0x5bd1e995);
  const disposables: { dispose(): void }[] = [];

  const shadowTex = makeGlowTexture('rgba(24,20,16,0.55)', 'rgba(24,20,16,0.26)');
  const goldTex = makeGlowTexture('rgba(255,226,150,1)', 'rgba(226,164,58,0.85)');
  const mistTex = makeGlowTexture('rgba(250,247,238,0.95)', 'rgba(243,240,229,0.5)');
  disposables.push(shadowTex, goldTex, mistTex);

  const tileY = (x: number, y: number): number =>
    world.elevation[world.idx(x, y)] * 0.12;

  const place = (
    name: keyof AssetTextures | null,
    x: number,
    y: number,
    height: number,
    opts: { lift?: number; order?: number; opacity?: number; width?: number; rotation?: number; shadow?: boolean } = {},
  ): THREE.Sprite | null => {
    const lift = opts.lift ?? 0;
    const px = x - W / 2 + 0.5 + (rng() - 0.5) * 0.12;
    const pz = y - H / 2 + 0.5 + (rng() - 0.5) * 0.12;
    const py = tileY(x, y) + lift;
    if (opts.shadow !== false && lift === 0 && height < 6) {
      const sh = makeSprite(shadowTex, { width: height * 0.85, height: height * 0.3, opacity: 0.22, order: 4 });
      sh.position.set(px, py + 0.02, pz);
      group.add(sh);
      disposables.push(sh.material);
    }
    if (!name) return null;
    const s = makeSprite(tex[name], { height, width: opts.width, opacity: opts.opacity, order: opts.order ?? 10, rotation: opts.rotation });
    s.position.set(px, py + height / 2, pz);
    group.add(s);
    disposables.push(s.material);
    return s;
  };

  // --- landmark structures on seal-stones -----------------------------------
  const landmarkProps: (keyof AssetTextures)[] = ['pagoda', 'torii', 'bridge', 'maple'];
  const landmarkHeight = [2.6, 1.9, 1.7, 1.8];
  meta.landmarks.forEach((p, i) => {
    place(landmarkProps[i % landmarkProps.length], p.x, p.y, landmarkHeight[i % landmarkProps.length]);
  });

  // --- element towers on pigment veins ---------------------------------------
  for (const v of meta.veins) {
    const name = VEIN_TOWER[v.hue];
    place(name, v.center.x, v.center.y, 1.45);
  }

  // --- ink wells (enemy spawn points) ----------------------------------------
  for (const w of meta.wells) {
    place('towerWell', w.x, w.y, 1.5);
  }

  // --- the Inkstone heart ------------------------------------------------------
  place('towerInk', meta.inkstone.x, meta.inkstone.y, 1.75);

  // --- grove trees, rocks, reeds, springs --------------------------------------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = world.terrain[world.idx(x, y)];
      const h1 = ((Math.imul(x + 1, 73856093) ^ Math.imul(y + 7, 19349663)) >>> 0) % 100;
      if (t === Terrain.Grove && h1 < 32) {
        place(h1 % 2 === 0 ? 'maple' : 'sakura', x, y, 1.15 + (h1 % 30) / 100);
      } else if (t === Terrain.Rock && h1 < 10) {
        place('rock', x, y, 0.85 + (h1 % 20) / 100);
      } else if (t === Terrain.Reed && h1 < 35) {
        place('reeds', x, y, 0.55 + (h1 % 18) / 100, { shadow: false });
      } else if (t === Terrain.Mist && h1 < 42) {
        const m = makeSprite(mistTex, { height: 2.2, opacity: 0.42, order: 6, width: 2.6 });
        m.position.set(x - W / 2 + 0.5, tileY(x, y) + 0.5, y - H / 2 + 0.5);
        group.add(m);
        disposables.push(m.material);
      }
    }
  }

  // --- springs: reeds ring ------------------------------------------------------
  for (const s of meta.springs) {
    place('reeds', s.x, s.y, 0.7, { shadow: false });
  }

  // --- ink channels along rivers (visual only, GDD §7 channels come S3) -------
  // Continuous dark ribbons follow every river component (the glossy walkways
  // of the key art); brush-stroke sprites and gold drops decorate on top.
  // Ribbon vertices ride their own tile's elevation so terraces never bury
  // the stroke, and Chaikin smoothing turns tile staircases into brushwork.
  const ribbonMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  disposables.push(ribbonMat);
  const channelInfo = new Map<number, { y: number; dx: number; dy: number }>();
  for (const comp of riverComponents(world)) {
    if (comp.length === 0) continue;

    // break the greedy walk into runs of actually-adjacent tiles
    const runs: Array<Array<{ x: number; y: number }>> = [[comp[0]]];
    for (let i = 1; i < comp.length; i++) {
      const a = comp[i - 1];
      const b = comp[i];
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= 1.5) runs[runs.length - 1].push(b);
      else runs.push([b]);
    }

    for (const run of runs) {
      const pts = run.map((t) => ({
        x: t.x - W / 2 + 0.5,
        z: t.y - H / 2 + 0.5,
        y: tileY(t.x, t.y) + 0.075,
      }));
      if (pts.length === 1) {
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(0.5, 12),
          new THREE.MeshBasicMaterial({ color: 0x211d26 }),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(pts[0].x, pts[0].y, pts[0].z);
        disc.scale.setScalar(0.8);
        group.add(disc);
        disposables.push(disc.geometry, disc.material);
        continue;
      }
      const ribbonGeo = buildRibbonGeometry(pts, 0.56);
      const ribbon = new THREE.Mesh(ribbonGeo, ribbonMat);
      group.add(ribbon);
      disposables.push(ribbonGeo);
    }

    // per-tile flow direction from the ordered walk (next step, or previous
    // at the tail) — summing neighbor offsets cancels on straight runs
    for (let i = 0; i < comp.length; i++) {
      const t = comp[i];
      let dx = 0;
      let dy = 0;
      if (i + 1 < comp.length) {
        dx = comp[i + 1].x - t.x;
        dy = comp[i + 1].y - t.y;
      } else if (i > 0) {
        dx = t.x - comp[i - 1].x;
        dy = t.y - comp[i - 1].y;
      }
      channelInfo.set(t.y * world.width + t.x, {
        y: tileY(t.x, t.y) + 0.075,
        dx,
        dy,
      });
    }
  }

  // brush texture + gold drops sprinkled over the channels
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (world.terrain[world.idx(x, y)] !== Terrain.River) continue;
      const info = channelInfo.get(y * W + x);
      const px = x - W / 2 + 0.5;
      const pz = y - H / 2 + 0.5;
      const py = info ? info.y + 0.005 : tileY(x, y) + 0.075;
      const h1 = ((Math.imul(x + 1, 73856093) ^ Math.imul(y + 7, 19349663)) >>> 0) % 100;
      if (!info || (info.dx === 0 && info.dy === 0)) {
        const blob = makeSprite(tex.swirl, { height: 0.8, opacity: 0.9, order: 5, rotation: rng() * Math.PI });
        blob.position.set(px, py, pz);
        group.add(blob);
        disposables.push(blob.material);
        continue;
      }
      if (h1 < 42) {
        const stroke = makeSprite(tex.pathInk, {
          width: 1.45,
          height: 1.0,
          order: 5,
          rotation: Math.atan2(-info.dy, info.dx),
          opacity: 0.66,
        });
        stroke.position.set(px, py, pz);
        group.add(stroke);
        disposables.push(stroke.material);
      }
      const h2 = ((Math.imul(x + 31, 19349663) ^ Math.imul(y + 13, 83492791)) >>> 0) % 9;
      if (h2 === 0) {
        const dot = makeSprite(goldTex, { height: 0.24, width: 0.24, opacity: 0.95, order: 12 });
        dot.position.set(px, py + 0.02, pz);
        group.add(dot);
        disposables.push(dot.material);
      }
    }
  }

  // --- mountains backdrop (parallax layers behind the Paper) -------------------
  // The tilted ortho frustum only reveals scenery just past the far map edge,
  // so both layers hug that edge and rise upward (visible when panning north
  // or zooming out; a sliver shows at the default zoom).
  const backdrop = new THREE.Group();
  const mkBack = (name: 'mtnFar' | 'mtnNear', zOff: number, height: number, widthF: number, order: number, opacity: number): void => {
    const t = tex[name];
    const w = W * widthF;
    const mat = new THREE.MeshBasicMaterial({
      map: t,
      transparent: true,
      depthWrite: false,
      opacity,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, height), mat);
    mesh.position.set(0, height / 2 - 1.5, -H / 2 - zOff);
    mesh.renderOrder = order;
    backdrop.add(mesh);
    disposables.push(mat, mesh.geometry);
  };
  mkBack('mtnFar', 9, 19, 1.8, 1, 0.85);
  mkBack('mtnNear', 3, 13, 1.35, 2, 0.95);

  // soft mist line where the Paper meets the mountains
  const mistCount = Math.max(8, Math.round(W / 8));
  for (let i = 0; i < mistCount; i++) {
    const m = makeSprite(mistTex, { height: 4.5, width: 7, opacity: 0.34, order: 3 });
    m.position.set((rng() - 0.5) * W, 0.4, -H / 2 - 1.5 - rng() * 3);
    backdrop.add(m);
    disposables.push(m.material);
  }
  group.add(backdrop);

  return {
    group,
    fx: { swirl: tex.swirl, shadow: shadowTex },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * All river components, each greedily ordered into a walkable polyline:
 * start at a tile with the fewest river neighbors, always step to the
 * nearest unvisited neighbor; when stuck, jump to the nearest unvisited
 * tile (branches chain onto the main stem). Order matters twice: the
 * ribbon geometry follows it, and so does the demo procession.
 */
export function riverComponents(world: World): Array<Array<{ x: number; y: number }>> {
  const W = world.width;
  const H = world.height;
  const visited = new Uint8Array(W * H);
  const components: Array<Array<{ x: number; y: number }>> = [];
  const DIRS = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
  ] as const;

  for (let y0 = 0; y0 < H; y0++) {
    for (let x0 = 0; x0 < W; x0++) {
      const i0 = world.idx(x0, y0);
      if (world.terrain[i0] !== Terrain.River || visited[i0]) continue;

      // collect the component (BFS)
      const comp: Array<{ x: number; y: number }> = [];
      const queue = [i0];
      visited[i0] = 1;
      while (queue.length) {
        const i = queue.pop()!;
        const x = i % W;
        const y = (i / W) | 0;
        comp.push({ x, y });
        for (const [ox, oy] of DIRS) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const ni = world.idx(nx, ny);
          if (!visited[ni] && world.terrain[ni] === Terrain.River) {
            visited[ni] = 1;
            queue.push(ni);
          }
        }
      }

      // greedy ordered walk over the component
      const keyOf = (p: { x: number; y: number }): number => p.y * W + p.x;
      const inComp = new Set(comp.map(keyOf));
      const degree = (p: { x: number; y: number }): number =>
        DIRS.reduce((acc, [ox, oy]) => {
          const np = { x: p.x + ox, y: p.y + oy };
          return acc + (inComp.has(keyOf(np)) ? 1 : 0);
        }, 0);

      let cur = comp.reduce((a, b) => (degree(a) <= degree(b) ? a : b));
      const ordered: Array<{ x: number; y: number }> = [cur];
      const seen = new Set([keyOf(cur)]);
      while (seen.size < comp.length) {
        let bestNext: { x: number; y: number } | null = null;
        let bestScore = Infinity;
        for (const p of comp) {
          const k = keyOf(p);
          if (seen.has(k)) continue;
          const dist = Math.abs(p.x - cur.x) + Math.abs(p.y - cur.y);
          const score = dist * 4 - degree(p); // prefer near + connected
          if (score < bestScore) {
            bestScore = score;
            bestNext = p;
          }
        }
        if (!bestNext) break;
        cur = bestNext;
        seen.add(keyOf(cur));
        ordered.push(cur);
      }
      components.push(ordered);
    }
  }
  return components;
}

/**
 * Ordered polyline for the demo procession: the river component nearest the
 * Inkstone (so the surge enters the player's view like the key art), falling
 * back to the largest component when that one is tiny.
 */
export function riverPath(world: World, near?: { x: number; y: number }): Array<{ x: number; y: number }> {
  const comps = riverComponents(world);
  if (comps.length === 0) return [];
  let largest: Array<{ x: number; y: number }> = [];
  let nearest: Array<{ x: number; y: number }> = [];
  let nearestDist = Infinity;
  for (const c of comps) {
    if (c.length > largest.length) largest = c;
    if (!near || c.length < 3) continue; // need a marchable stretch
    for (const p of c) {
      const d = Math.abs(p.x - near.x) + Math.abs(p.y - near.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = c;
      }
    }
  }
  const pick = near && nearest.length >= 3 ? nearest : largest;
  return pick.length >= 4 ? pick : [];
}

/**
 * Flat triangle-strip ribbon through `pts` (world x/z + base y), width
 * `2 * halfWidth`, with per-vertex ink value variation (pooling highlights)
 * and light Chaikin smoothing so 90-degree tile turns read as brushwork.
 */
export function buildRibbonGeometry(
  pts: Array<{ x: number; z: number; y: number }>,
  halfWidth: number,
): THREE.BufferGeometry {
  // Chaikin corner-cutting (2 iterations) on the xz plane
  let smooth = pts;
  for (let iter = 0; iter < 2; iter++) {
    const next: Array<{ x: number; z: number; y: number }> = [smooth[0]];
    for (let i = 0; i < smooth.length - 1; i++) {
      const a = smooth[i];
      const b = smooth[i + 1];
      next.push(
        { x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25, y: a.y },
        { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75, y: b.y },
      );
    }
    next.push(smooth[smooth.length - 1]);
    smooth = next;
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // wet sumi ink base in sRGB (#221f2a), pre-converted to linear-sRGB because
  // vertex color attributes bypass THREE's color management
  const s2l = (c: number): number => Math.pow(c, 2.2);
  const inkLin = {
    r: s2l(0.135),
    g: s2l(0.122),
    b: s2l(0.165),
  };
  const n = smooth.length;
  for (let i = 0; i < n; i++) {
    const p = smooth[i];
    const prev = smooth[Math.max(0, i - 1)];
    const nxt = smooth[Math.min(n - 1, i + 1)];
    let dx = nxt.x - prev.x;
    let dz = nxt.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;
    // ink pools and thins gently along the stroke (five-tone feel)
    const t = i / (n - 1);
    const wave = 0.5 + 0.5 * Math.sin(t * Math.PI * 5 + p.x * 0.7);
    const mul = 0.8 + wave * 0.45;
    positions.push(p.x + nx * halfWidth, p.y, p.z + nz * halfWidth);
    positions.push(p.x - nx * halfWidth, p.y, p.z - nz * halfWidth);
    for (let k = 0; k < 2; k++) {
      colors.push(inkLin.r * mul, inkLin.g * mul, inkLin.b * mul);
    }
    if (i < n - 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}
