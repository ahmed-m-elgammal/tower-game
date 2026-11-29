/**
 * Actors (Session 2 art pass, presentation-only): the wandering painter-hero
 * and a demo surge of Bleed creatures marching along the ink channels so the
 * Paper reads like the key art. Real hero control, appetite fields and combat
 * arrive in Sessions 3 (GDD §8, §11).
 */

import * as THREE from 'three';
import { makeSprite, type AssetTextures } from './assets';
import type { Vec2 } from '../sim/world';

const HERO_HEIGHT = 1.35;
const HERO_SPEED = 1.15; // world units / s
const PAINT_TIME = 1.5;

interface Walker {
  sprite: THREE.Sprite;
  baseH: number;
  baseW: number;
  t: number; // distance along path
  speed: number;
  lateral: number;
  phase: number;
  kind: 'blot' | 'fire' | 'ghost';
  trailTimer: number;
  /** March direction for ping-pong paths (short channels). */
  dir: 1 | -1;
}

interface Decal {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  grow: number;
}

export interface Actors {
  group: THREE.Group;
  update(dtMs: number): void;
  toggleDemo(on: boolean): void;
  /** Debug: walker sprite positions. */
  stats(): Array<{ x: number; y: number; z: number; kind: string }>;
  /** Debug: path info. */
  pathInfo(): { n: number; total: number; nearT: number; near: { x: number; z: number } | null };
  dispose(): void;
}

export function buildActors(
  tex: AssetTextures,
  heroAnchor: Vec2,
  path: Array<{ x: number; y: number }>,
): Actors {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const walkers: Walker[] = [];
  const decals: Decal[] = [];
  let demoOn = true;
  let elapsed = 0;

  // --- hero -------------------------------------------------------------------
  const hero = makeSprite(tex.hero, { height: HERO_HEIGHT, order: 20 });
  hero.position.set(heroAnchor.x + 2, HERO_HEIGHT / 2, heroAnchor.y + 1.5);
  group.add(hero);
  disposables.push(hero.material);

  type HeroState = { mode: 'move' | 'paint'; target: THREE.Vector3; paint: number };
  const heroState: HeroState = { mode: 'move', target: new THREE.Vector3(), paint: 0 };
  const pickHeroTarget = (): void => {
    const ang = Math.random() * Math.PI * 2;
    const r = 1.5 + Math.random() * 3.5;
    heroState.target.set(heroAnchor.x + Math.cos(ang) * r, 0, heroAnchor.y + Math.sin(ang) * r);
  };
  pickHeroTarget();

  const spawnInkDecal = (x: number, z: number, size: number, life: number, opacity: number): void => {
    const s = makeSprite(tex.swirl, {
      height: size,
      opacity,
      rotation: Math.random() * Math.PI * 2,
      order: 7,
    });
    s.position.set(x, 0.09, z);
    group.add(s);
    disposables.push(s.material);
    decals.push({ sprite: s, age: 0, life, grow: size * 0.55 });
  };

  // --- demo procession ----------------------------------------------------------
  // `path` arrives in world coordinates (app converts tile -> world).
  const pts = path.map((p) => new THREE.Vector3(p.x, 0, p.y));
  const segLen: number[] = [];
  let total = 0;
  const measure = (): void => {
    segLen.length = 0;
    total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const l = pts[i].distanceTo(pts[i + 1]);
      segLen.push(l);
      total += l;
    }
  };
  measure();
  // anchor the procession where the path passes closest to the hero/inkstone
  let nearT = 0;
  if (pts.length >= 2) {
    let nearIdx = 0;
    let bestD = Infinity;
    const probe = new THREE.Vector3(heroAnchor.x, 0, heroAnchor.y);
    for (let i = 0; i < pts.length; i++) {
      const d = pts[i].distanceTo(probe);
      if (d < bestD) {
        bestD = d;
        nearIdx = i;
      }
    }
    for (let i = 0; i < nearIdx && i < segLen.length; i++) nearT += segLen[i];
  }
  const hasPath = pts.length >= 4 && total > 6;
  if (!hasPath) {
    // fallback: loop around the inkstone
    const cx = heroAnchor.x;
    const cz = heroAnchor.y;
    pts.length = 0;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      pts.push(new THREE.Vector3(cx + Math.cos(a) * 6.5, 0, cz + Math.sin(a) * 4.5));
    }
    measure();
  }

  const positionAt = (dist: number, out: THREE.Vector3, tangent: THREE.Vector3): void => {
    let d = ((dist % total) + total) % total;
    let i = 0;
    while (i < segLen.length && d > segLen[i]) {
      d -= segLen[i];
      i++;
    }
    if (i >= segLen.length) i = segLen.length - 1;
    const t = segLen[i] > 0 ? d / segLen[i] : 0;
    out.copy(pts[i]).lerp(pts[i + 1], t);
    tangent.copy(pts[i + 1]).sub(pts[i]).normalize();
  };

  const walkerKinds: Array<{ kind: Walker['kind']; n: number }> = [
    { kind: 'blot', n: 5 },
    { kind: 'ghost', n: 2 },
    { kind: 'fire', n: 1 },
  ];
  const totalWalkers = walkerKinds.reduce((s, k) => s + k.n, 0);
  let spawnSlot = 0;
  for (const { kind, n } of walkerKinds) {
    for (let i = 0; i < n; i++) {
      const texName = kind === 'blot' ? 'blot' : kind === 'fire' ? 'blotFire' : 'ghost';
      const t = tex[texName];
      const baseH = kind === 'fire' ? 0.62 : kind === 'ghost' ? 0.6 : 0.55;
      const s = makeSprite(t, { height: baseH, order: 15 });
      group.add(s);
      disposables.push(s.material);
      walkers.push({
        sprite: s,
        baseH,
        baseW: baseH * (t.image ? t.image.width / t.image.height : 1),
        t: nearT + (spawnSlot / totalWalkers) * 13 - 6.5 + i * 0.8,
        speed: (0.85 + Math.random() * 0.3) * (kind === 'ghost' ? 1.25 : 1),
        lateral: (Math.random() - 0.5) * 0.5,
        phase: Math.random() * Math.PI * 2,
        kind,
        trailTimer: Math.random() * 0.8,
        dir: 1,
      });
      spawnSlot++;
    }
  }

  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const perp = new THREE.Vector3();

  const update = (dtMs: number): void => {
    const dt = Math.min(0.1, dtMs / 1000);
    elapsed += dt;

    // hero wander + paint
    if (heroState.mode === 'move') {
      const to = heroState.target.clone().sub(hero.position);
      to.y = 0;
      const dist = to.length();
      if (dist < 0.15) {
        heroState.mode = 'paint';
        heroState.paint = PAINT_TIME;
      } else {
        to.normalize().multiplyScalar(Math.min(HERO_SPEED * dt, dist));
        hero.position.add(to);
        // face travel direction
        const dirX = to.x;
        if (Math.abs(dirX) > 0.01) hero.scale.x = Math.abs(hero.scale.x) * Math.sign(dirX);
        hero.position.y = HERO_HEIGHT / 2 + Math.abs(Math.sin(elapsed * 7)) * 0.035;
        hero.material.rotation = Math.sin(elapsed * 7) * 0.04;
      }
    } else {
      heroState.paint -= dt;
      hero.material.rotation = Math.sin(elapsed * 9) * 0.09;
      hero.position.y = HERO_HEIGHT / 2 + Math.abs(Math.sin(elapsed * 9)) * 0.02;
      if (heroState.paint <= 0) {
        spawnInkDecal(hero.position.x, hero.position.z, 1.15 + Math.random() * 0.5, 2.4, 0.85);
        pickHeroTarget();
        heroState.mode = 'move';
      }
    }

    // demo procession
    const pingpong = hasPath && total < 14;
    if (demoOn) {
      for (const w of walkers) {
        if (pingpong) {
          w.t += w.speed * dt * w.dir;
          if (w.t >= total - 0.05) {
            w.t = total - 0.05;
            w.dir = -1;
          } else if (w.t <= 0.05) {
            w.t = 0.05;
            w.dir = 1;
          }
        } else {
          w.t += w.speed * dt;
        }
        positionAt(w.t, pos, tan);
        perp.set(-tan.z, 0, tan.x);
        const bob = Math.abs(Math.sin(elapsed * 6 + w.phase));
        const lift = w.kind === 'ghost' ? 0.3 + Math.sin(elapsed * 2.2 + w.phase) * 0.08 : 0.02;
        w.sprite.position.set(
          pos.x + perp.x * w.lateral,
          lift + bob * 0.06 + w.baseH / 2,
          pos.z + perp.z * w.lateral,
        );
        w.sprite.scale.set(w.baseW * (1 - 0.07 * bob), w.baseH * (1 + 0.09 * bob), 1);
        if (w.kind === 'fire') {
          w.sprite.material.opacity = 0.82 + Math.sin(elapsed * 13 + w.phase) * 0.18;
          w.sprite.material.rotation = Math.sin(elapsed * 8 + w.phase) * 0.05;
        }
        w.trailTimer -= dt;
        if (w.trailTimer <= 0 && w.kind !== 'ghost') {
          w.trailTimer = 0.65 + Math.random() * 0.5;
          spawnInkDecal(
            w.sprite.position.x + (Math.random() - 0.5) * 0.3,
            w.sprite.position.z + (Math.random() - 0.5) * 0.3,
            0.3 + Math.random() * 0.16,
            3.2,
            0.42,
          );
        }
      }
    }

    // fade decals
    for (let i = decals.length - 1; i >= 0; i--) {
      const d = decals[i];
      d.age += dt;
      const k = d.age / d.life;
      if (k >= 1) {
        group.remove(d.sprite);
        d.sprite.material.dispose();
        decals.splice(i, 1);
        continue;
      }
      d.sprite.material.opacity = Math.max(0, (1 - k) * 0.9);
      const s = d.sprite.scale;
      d.sprite.scale.set(s.x + d.grow * dt * 0.25, s.y + d.grow * dt * 0.25, 1);
    }
  };

  const setDemo = (on: boolean): void => {
    demoOn = on;
    for (const w of walkers) w.sprite.visible = on;
  };

  return {
    group,
    update,
    toggleDemo: setDemo,
    stats() {
      return walkers.map((w) => ({
        x: Math.round(w.sprite.position.x * 10) / 10,
        y: Math.round(w.sprite.position.y * 10) / 10,
        z: Math.round(w.sprite.position.z * 10) / 10,
        kind: w.kind,
      }));
    },
    pathInfo() {
      const idx = pts.length ? Math.min(pts.length - 1, Math.max(0, Math.round(nearT))) : -1;
      const p = idx >= 0 && pts[idx] ? pts[idx] : null;
      return {
        n: pts.length,
        total: Math.round(total),
        nearT: Math.round(nearT),
        near: p ? { x: Math.round(p.x), z: Math.round(p.z) } : null,
      };
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
