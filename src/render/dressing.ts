/**
 * Scene dressing ("the board must read" pass): the enemy march route (rivers)
 * now renders as a warm packed-earth ROAD with dark rims, flow chevrons and
 * stone lanterns — unmistakably "enemies walk here" — while the player's ink
 * channels stay glossy black. Spawns (wells) get a torii gate + pulsing
 * vermilion glow; the Inkstone gets the pagoda hall, ensō banners and a gold
 * pulse. Trees, rocks and reeds are bigger and clustered so the garden reads
 * at a glance. Everything remains presentation-only.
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

/** A looping glow pulse (spawn danger / home beacon). */
interface Pulse {
  sprite: THREE.Sprite;
  base: number;
  amp: number;
  speed: number;
  phase: number;
  baseScale: number;
  scaleAmp: number;
}

/** A swaying banner. */
interface Swayer {
  sprite: THREE.Sprite;
  amp: number;
  speed: number;
  phase: number;
}

export interface Dressing {
  group: THREE.Group;
  /** Per-frame idle animation (pulses, banner sway). */
  update(dtMs: number): void;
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
  const pulses: Pulse[] = [];
  const swayers: Swayer[] = [];
  let elapsed = 0;

  const shadowTex = makeGlowTexture('rgba(24,20,16,0.55)', 'rgba(24,20,16,0.26)');
  const goldTex = makeGlowTexture('rgba(255,226,150,1)', 'rgba(226,164,58,0.85)');
  const mistTex = makeGlowTexture('rgba(250,247,238,0.95)', 'rgba(243,240,229,0.5)');
  const dangerTex = makeGlowTexture('rgba(232,86,56,0.95)', 'rgba(196,58,38,0.55)');
  const chevronTex = makeChevronTexture();
  disposables.push(shadowTex, goldTex, mistTex, dangerTex, chevronTex);

  const place = (
    name: keyof AssetTextures | null,
    x: number,
    y: number,
    height: number,
    opts: { lift?: number; order?: number; opacity?: number; width?: number; rotation?: number; shadow?: boolean; dx?: number; dz?: number } = {},
  ): THREE.Sprite | null => {
    const lift = opts.lift ?? 0;
    const px = x - W / 2 + 0.5 + (opts.dx ?? (rng() - 0.5) * 0.12);
    const pz = y - H / 2 + 0.5 + (opts.dz ?? (rng() - 0.5) * 0.12);
    const py = lift;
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

  const addPulse = (
    x: number,
    y: number,
    texIdx: THREE.Texture,
    color: 'danger' | 'gold',
    scale: number,
  ): void => {
    const s = makeSprite(texIdx, {
      height: scale,
      width: scale,
      opacity: 0.4,
      order: 6,
    });
    s.position.set(x - W / 2 + 0.5, 0.06, y - H / 2 + 0.5);
    group.add(s);
    disposables.push(s.material);
    pulses.push({
      sprite: s,
      base: color === 'danger' ? 0.42 : 0.32,
      amp: color === 'danger' ? 0.26 : 0.18,
      speed: color === 'danger' ? 2.6 : 1.6,
      phase: rng() * Math.PI * 2,
      baseScale: scale,
      scaleAmp: scale * 0.14,
    });
  };

  // --- landmark structures (bigger, framed; the pagoda is reserved for the
  // Inkstone so the base is a unique silhouette) ------------------------------
  const landmarkProps: (keyof AssetTextures)[] = ['pine', 'torii', 'bridge', 'maple'];
  const landmarkHeight = [2.9, 3.0, 2.4, 2.6];
  meta.landmarks.forEach((p, i) => {
    place(landmarkProps[i % landmarkProps.length], p.x, p.y, landmarkHeight[i % landmarkProps.length]);
  });

  // --- element towers on pigment veins ----------------------------------------
  for (const v of meta.veins) {
    place(VEIN_TOWER[v.hue], v.center.x, v.center.y, 2.1);
  }

  // --- ink wells (enemy spawns): torii gate + well + danger pulse --------------
  for (const w of meta.wells) {
    place('torii', w.x, w.y, 3.2, { dz: -0.3, order: 9 });
    place('towerWell', w.x, w.y, 2.0, { dx: 0.16, dz: 0.22 });
    addPulse(w.x, w.y, dangerTex, 'danger', 3.0);
  }

  // --- the Inkstone: pagoda hall + ink vat + ensō banners + gold beacon -------
  {
    const ik = meta.inkstone;
    place('pagoda', ik.x, ik.y, 3.7, { dx: -0.34, dz: -0.2 });
    place('towerInk', ik.x, ik.y, 2.3, { dx: 0.42, dz: 0.3 });
    const b1 = place('banner', ik.x, ik.y, 3.0, { dx: 0.95, dz: -0.5, order: 11 });
    const b2 = place('banner', ik.x, ik.y, 3.0, { dx: -1.15, dz: 0.42, order: 11, rotation: 0.04 });
    if (b1) swayers.push({ sprite: b1, amp: 0.045, speed: 1.6, phase: 0 });
    if (b2) swayers.push({ sprite: b2, amp: 0.04, speed: 1.9, phase: 2.1 });
    addPulse(ik.x, ik.y, goldTex, 'gold', 2.6);
  }

  // --- groves, rocks, reeds, springs (denser + bigger) -------------------------
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = world.terrain[world.idx(x, y)];
      const h1 = ((Math.imul(x + 1, 73856093) ^ Math.imul(y + 7, 19349663)) >>> 0) % 100;
      if (t === Terrain.Grove && h1 < 62) {
        const kind = h1 % 3 === 0 ? 'pine' : h1 % 3 === 1 ? 'maple' : 'sakura';
        place(kind as keyof AssetTextures, x, y, 1.55 + (h1 % 70) / 100);
      } else if (t === Terrain.Rock && h1 < 52) {
        if (h1 % 13 === 5) place('lantern', x, y, 1.35);
        else place('rock', x, y, 1.15 + (h1 % 60) / 100);
      } else if (t === Terrain.Reed && h1 < 50) {
        place('reeds', x, y, 0.85 + (h1 % 20) / 100, { shadow: false });
      } else if (t === Terrain.Mist && h1 < 42) {
        const m = makeSprite(mistTex, { height: 2.2, opacity: 0.42, order: 6, width: 2.6 });
        m.position.set(x - W / 2 + 0.5, 0.5, y - H / 2 + 0.5);
        group.add(m);
        disposables.push(m.material);
      }
    }
  }

  // --- springs: reeds ring ------------------------------------------------------
  for (const s of meta.springs) {
    place('reeds', s.x, s.y, 0.9, { shadow: false });
  }

  // --- march roads along rivers -------------------------------------------------
  // Warm packed-earth roads (dark rims + light crown) instead of glossy black
  // ribbons — the route must read as "the lane", not as a wall. Chevrons show
  // flow direction; stone lanterns line the way.
  const roadInfo = new Map<number, { dx: number; dy: number }>();
  for (const comp of riverComponents(world)) {
    if (comp.length === 0) continue;

    const runs: Array<Array<{ x: number; y: number }>> = [[comp[0]]];
    for (let i = 1; i < comp.length; i++) {
      const a = comp[i - 1];
      const b = comp[i];
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= 1.5) runs[runs.length - 1].push(b);
      else runs.push([b]);
    }

    const roadMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    disposables.push(roadMat);
    for (const run of runs) {
      const pts = run.map((t) => ({
        x: t.x - W / 2 + 0.5,
        z: t.y - H / 2 + 0.5,
        y: 0.03,
      }));
      if (pts.length === 1) {
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(0.5, 12),
          new THREE.MeshBasicMaterial({ color: 0xd8c69c }),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(pts[0].x, pts[0].y, pts[0].z);
        disc.scale.setScalar(0.8);
        group.add(disc);
        disposables.push(disc.geometry, disc.material);
        continue;
      }
      // dark rim layer, then lighter crown on top (muted earth, not gold)
      const rim = buildRibbonGeometry(pts, 0.55, srgb(0x8f7c5e));
      group.add(new THREE.Mesh(rim, roadMat));
      disposables.push(rim);
      const crown = buildRibbonGeometry(
        pts.map((p) => ({ ...p, y: p.y + 0.012 })),
        0.36,
        srgb(0xd9caa4),
      );
      group.add(new THREE.Mesh(crown, roadMat));
      disposables.push(crown);
    }

    // per-tile flow direction from the ordered walk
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
      roadInfo.set(t.y * world.width + t.x, { dx, dy });
    }

    // chevrons every 3rd tile + lanterns every 6th (offset off the road)
    comp.forEach((t, i) => {
      const info = roadInfo.get(t.y * world.width + t.x)!;
      if (!info || (info.dx === 0 && info.dy === 0)) return;
      const px = t.x - W / 2 + 0.5;
      const pz = t.y - H / 2 + 0.5;
      const rot = Math.atan2(-info.dy, info.dx);
      if (i % 3 === 1) {
        const ch = makeSprite(chevronTex, { height: 0.56, width: 0.66, order: 6, opacity: 0.72, rotation: rot });
        ch.position.set(px, 0.075, pz);
        group.add(ch);
        disposables.push(ch.material);
      }
      if (i % 6 === 3 && comp.length > 5) {
        const side = i % 12 === 3 ? 1 : -1;
        const ox = info.dy !== 0 ? side * 0.62 : 0;
        const oz = info.dx !== 0 ? side * 0.62 : 0;
        place('lantern', clampT(t.x + ox), clampT(t.y + oz), 1.5);
      }
    });
  }

  // gold drops sprinkled on the road (marched-off pigment)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (world.terrain[world.idx(x, y)] !== Terrain.River) continue;
      const h2 = ((Math.imul(x + 31, 19349663) ^ Math.imul(y + 13, 83492791)) >>> 0) % 11;
      if (h2 === 0) {
        const dot = makeSprite(goldTex, { height: 0.22, width: 0.22, opacity: 0.9, order: 12 });
        dot.position.set(x - W / 2 + 0.5, 0.08, y - H / 2 + 0.5);
        group.add(dot);
        disposables.push(dot.material);
      }
    }
  }

  // --- mountains backdrop (parallax layers behind the Paper) -------------------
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
    update(dtMs: number) {
      elapsed += dtMs / 1000;
      const t = elapsed;
      for (const p of pulses) {
        const wave = Math.sin(t * p.speed + p.phase);
        (p.sprite.material as THREE.SpriteMaterial).opacity = p.base + p.amp * (0.5 + 0.5 * wave);
        const s = p.baseScale + p.scaleAmp * (0.5 + 0.5 * wave);
        p.sprite.scale.set(s, s, 1);
      }
      for (const b of swayers) {
        b.sprite.material.rotation = Math.sin(t * b.speed + b.phase) * b.amp;
      }
    },
    fx: { swirl: tex.swirl, shadow: shadowTex },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function clampT(v: number): number {
  return Math.max(0, v);
}

/** sRGB hex → linear triplet for ribbon vertex colors. */
function srgb(hex: number): [number, number, number] {
  const s2l = (c: number): number => Math.pow(c / 255, 2.2);
  return [s2l((hex >> 16) & 255), s2l((hex >> 8) & 255), s2l(hex & 255)];
}

/** Brush chevron texture pointing +x (rotate per-flow at placement). */
function makeChevronTexture(): THREE.Texture {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = 'rgba(250,244,226,0.95)';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 11;
  g.beginPath();
  g.moveTo(28, 22);
  g.quadraticCurveTo(52, 34, 66, 48);
  g.quadraticCurveTo(52, 62, 28, 74);
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
          const score = dist * 4 - degree(p);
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
    if (!near || c.length < 3) continue;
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
 * `color` is a linear-sRGB triplet (vertex colors bypass color management);
 * pass `srgb(0x......)` for hex input. Defaults to wet sumi ink.
 */
export function buildRibbonGeometry(
  pts: Array<{ x: number; z: number; y: number }>,
  halfWidth: number,
  color: [number, number, number] = srgb(0x221f2a),
): THREE.BufferGeometry {
  let smooth = pts;
  for (let iter = 0; iter < 3; iter++) {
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
      colors.push(color[0] * mul, color[1] * mul, color[2] * mul);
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
