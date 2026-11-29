/**
 * FX layer ("game feel" pass, presentation-only): pooled sprite particles,
 * expanding ground ripples, floating brush marginalia, ambient ink motes and
 * drifting petals, screen shake and a vignette flash.
 *
 * Nothing here feeds the sim — every entry point is fire-and-forget
 * decoration driven by FlowSnapshot events (app.ts) or machine idle
 * animation (flowView.ts). All pools are preallocated; no per-frame allocs.
 */

import * as THREE from 'three';
import { makeGlowTexture } from './assets';

const TAU = Math.PI * 2;

interface Particle {
  sprite: THREE.Sprite;
  active: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  scale0: number;
  scale1: number;
  opacity: number;
  spin: number;
  /** 0 = fade linear, >0 = pop then fade (sin curve). */
  breathe: boolean;
  /** Ambient motes/petals count against the ambient cap. */
  isAmbient: boolean;
}

interface Ripple {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  s0: number;
  s1: number;
  op0: number;
}

interface FloatText {
  sprite: THREE.Sprite;
  active: boolean;
  age: number;
  life: number;
  vy: number;
}

export interface FxLayer {
  group: THREE.Group;
  /** Advance every effect; `focus` is the camera target for ambient spawns. */
  update(dtMs: number, focus: THREE.Vector3): void;
  /** Ink droplets bursting outward + a ground splat ring. */
  splash(x: number, z: number, color: number, size?: number): void;
  /** Small bright motes floating up (sips, charges, conduits). */
  sparkle(x: number, z: number, color: number, n?: number): void;
  /** Expanding ring on the Paper. */
  ripple(x: number, z: number, color?: number, size?: number): void;
  /** Slow soft smoke / dust puff. */
  puff(x: number, z: number, color?: number, size?: number): void;
  /** Radial burst of ink flecks (builds, placements). */
  burst(x: number, z: number, color: number, n?: number): void;
  /** Grey dissolve cloud (erase). */
  poof(x: number, z: number): void;
  /** Pale-gold mending sparkles (patch). */
  heal(x: number, z: number): void;
  /** A single small ink dab (channel tile painted). */
  dab(x: number, z: number, color: number): void;
  /** Rising brush marginalia text. */
  floatText(x: number, z: number, text: string, color: string): void;
  /** Screen shake impulse (decays exponentially). */
  shake(amp: number): void;
  /** Fullscreen vignette flash. */
  flash(color: string, alpha: number): void;
  /** Offset the camera by the current shake (call after rig.update). */
  applyShake(camera: THREE.Camera): void;
  dispose(): void;
}

const PARTICLE_POOL = 240;
const RIPPLE_POOL = 16;
const TEXT_POOL = 10;
/** Ambient cap so idle screens stay light (motes + petals alive at once). */
const AMBIENT_MAX = 42;

export function createFx(container: HTMLElement): FxLayer {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  // --- shared textures -------------------------------------------------------
  const softTex = makeGlowTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0.55)');
  disposables.push(softTex);

  // --- particle pool ---------------------------------------------------------
  const particles: Particle[] = [];
  for (let i = 0; i < PARTICLE_POOL; i++) {
    const mat = new THREE.SpriteMaterial({
      map: softTex,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 18;
    group.add(sprite);
    disposables.push(mat);
    particles.push({
      sprite,
      active: false,
      age: 0,
      life: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      drag: 0,
      scale0: 0.1,
      scale1: 0.1,
      opacity: 1,
      spin: 0,
      breathe: false,
      isAmbient: false,
    });
  }

  let cursor = 0;
  const takeParticle = (): Particle | null => {
    for (let i = 0; i < PARTICLE_POOL; i++) {
      const p = particles[cursor];
      cursor = (cursor + 1) % PARTICLE_POOL;
      if (!p.active) return p;
    }
    return null;
  };

  const spawnParticle = (o: {
    x: number;
    y: number;
    z: number;
    vx?: number;
    vy?: number;
    vz?: number;
    life?: number;
    gravity?: number;
    drag?: number;
    scale0?: number;
    scale1?: number;
    opacity?: number;
    spin?: number;
    color?: number;
    breathe?: boolean;
    isAmbient?: boolean;
  }): void => {
    const p = takeParticle();
    if (!p) return;
    p.active = true;
    p.age = 0;
    p.life = o.life ?? 1;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.vz = o.vz ?? 0;
    p.gravity = o.gravity ?? 0;
    p.drag = o.drag ?? 0;
    p.scale0 = o.scale0 ?? 0.12;
    p.scale1 = o.scale1 ?? p.scale0;
    p.opacity = o.opacity ?? 1;
    p.spin = o.spin ?? 0;
    p.breathe = o.breathe ?? false;
    p.isAmbient = o.isAmbient ?? false;
    p.sprite.position.set(o.x, o.y, o.z);
    p.sprite.material.color.setHex(o.color ?? 0x1b1b1f);
    p.sprite.material.rotation = Math.random() * TAU;
    p.sprite.material.opacity = p.opacity;
    p.sprite.scale.setScalar(p.scale0);
    p.sprite.visible = true;
  };

  // --- ripple pool -----------------------------------------------------------
  const ripples: Ripple[] = [];
  const ringGeo = new THREE.RingGeometry(0.42, 0.5, 40);
  ringGeo.rotateX(-Math.PI / 2);
  disposables.push(ringGeo);
  for (let i = 0; i < RIPPLE_POOL; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x1b1b1f,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ringGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 12;
    group.add(mesh);
    disposables.push(mat);
    ripples.push({ mesh, mat, active: false, age: 0, life: 1, s0: 0.4, s1: 1.4, op0: 0.5 });
  }
  let rippleCursor = 0;

  // --- floating text -----------------------------------------------------------
  const textCache = new Map<string, THREE.Texture>();
  const textSpriteGeo: Array<THREE.Texture> = [];
  const texts: FloatText[] = [];
  const textCanvas = document.createElement('canvas');
  textCanvas.width = 256;
  textCanvas.height = 80;
  const textCtx = textCanvas.getContext('2d')!;

  const textTexture = (text: string, color: string): THREE.Texture => {
    const key = `${text}|${color}`;
    const hit = textCache.get(key);
    if (hit) return hit;
    textCtx.clearRect(0, 0, 256, 80);
    textCtx.font = '700 44px "Iowan Old Style", "Palatino Linotype", Georgia, serif';
    textCtx.textAlign = 'center';
    textCtx.textBaseline = 'middle';
    textCtx.lineWidth = 9;
    textCtx.strokeStyle = 'rgba(247, 241, 225, 0.92)';
    textCtx.strokeText(text, 128, 40);
    textCtx.fillStyle = color;
    textCtx.fillText(text, 128, 40);
    const tex = new THREE.CanvasTexture(textCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    textCache.set(key, tex);
    textSpriteGeo.push(tex);
    return tex;
  };

  for (let i = 0; i < TEXT_POOL; i++) {
    const mat = new THREE.SpriteMaterial({
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 22;
    group.add(sprite);
    disposables.push(mat);
    texts.push({ sprite, active: false, age: 0, life: 1, vy: 0.5 });
  }
  let textCursor = 0;

  // --- ambient state -----------------------------------------------------------
  let moteT = 0.5;
  let petalT = 1.2;
  let ambient = 0;

  // --- screen shake + flash ----------------------------------------------------
  let shakeAmp = 0;
  const flashEl = document.createElement('div');
  flashEl.className = 'fx-flash';
  container.appendChild(flashEl);

  const ease = (k: number): number => 1 - Math.pow(1 - k, 3);

  const fx: FxLayer = {
    group,

    update(dtMs: number, focus: THREE.Vector3): void {
      const dt = Math.min(0.1, Math.max(0.0001, dtMs / 1000));

      // particles
      for (const p of particles) {
        if (!p.active) continue;
        p.age += dt;
        const k = p.age / p.life;
        if (k >= 1) {
          p.active = false;
          p.sprite.visible = false;
          if (p.isAmbient) ambient = Math.max(0, ambient - 1);
          continue;
        }
        if (p.drag > 0) {
          const d = Math.max(0, 1 - p.drag * dt);
          p.vx *= d;
          p.vy *= d;
          p.vz *= d;
        }
        p.vy -= p.gravity * dt;
        p.sprite.position.x += p.vx * dt;
        p.sprite.position.y += p.vy * dt;
        p.sprite.position.z += p.vz * dt;
        const s = p.scale0 + (p.scale1 - p.scale0) * ease(k);
        p.sprite.scale.setScalar(s);
        p.sprite.material.rotation += p.spin * dt;
        p.sprite.material.opacity = p.breathe
          ? p.opacity * Math.sin(Math.PI * Math.min(1, k))
          : p.opacity * (1 - k);
      }

      // ripples
      for (const r of ripples) {
        if (!r.active) continue;
        r.age += dt;
        const k = r.age / r.life;
        if (k >= 1) {
          r.active = false;
          r.mesh.visible = false;
          continue;
        }
        const s = r.s0 + (r.s1 - r.s0) * ease(k);
        r.mesh.scale.set(s, 1, s);
        r.mat.opacity = r.op0 * (1 - k);
      }

      // floating text
      for (const t of texts) {
        if (!t.active) continue;
        t.age += dt;
        const k = t.age / t.life;
        if (k >= 1) {
          t.active = false;
          t.sprite.visible = false;
          continue;
        }
        t.sprite.position.y += t.vy * dt;
        t.sprite.material.opacity = k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88;
        const w = 1.1 + 0.08 * Math.sin(k * Math.PI);
        t.sprite.scale.set(2.2 * w, 0.7 * w, 1);
      }

      // ambient ink motes + drifting petals
      if (!document.hidden && ambient < AMBIENT_MAX) {
        moteT -= dt;
        if (moteT <= 0) {
          moteT = 0.22 + Math.random() * 0.2;
          const ang = Math.random() * TAU;
          const r = 2 + Math.random() * 13;
          spawnParticle({
            x: focus.x + Math.cos(ang) * r,
            y: 0.3 + Math.random() * 2.4,
            z: focus.z + Math.sin(ang) * r * 0.8,
            vy: 0.12 + Math.random() * 0.16,
            vx: (Math.random() - 0.5) * 0.08,
            vz: (Math.random() - 0.5) * 0.08,
            life: 3.2 + Math.random() * 2.6,
            scale0: 0.045 + Math.random() * 0.055,
            scale1: 0.02,
            opacity: 0.34,
            color: Math.random() < 0.12 ? 0xc9973a : 0x5a5346,
            breathe: true,
            isAmbient: true,
          });
        }
        petalT -= dt;
        if (petalT <= 0) {
          petalT = 0.9 + Math.random() * 1.1;
          const ang = Math.random() * TAU;
          const r = 3 + Math.random() * 11;
          spawnParticle({
            x: focus.x + Math.cos(ang) * r,
            y: 3.4 + Math.random() * 2.2,
            z: focus.z + Math.sin(ang) * r * 0.8,
            vx: (Math.random() - 0.5) * 0.24,
            vy: -0.42 - Math.random() * 0.22,
            vz: (Math.random() - 0.5) * 0.24,
            life: 4.5 + Math.random() * 2.5,
            gravity: 0.02,
            scale0: 0.1 + Math.random() * 0.09,
            scale1: 0.07,
            opacity: 0.5,
            spin: (Math.random() - 0.5) * 2.4,
            color: 0xd98a94,
            breathe: true,
            isAmbient: true,
          });
        }
      }

      // shake decay
      shakeAmp *= Math.exp(-5.2 * dt);
      if (shakeAmp < 0.0004) shakeAmp = 0;
    },

    splash(x, z, color, size = 1) {
      const n = Math.round(7 + size * 5);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU;
        const sp = (0.9 + Math.random() * 1.5) * size;
        spawnParticle({
          x,
          y: 0.14,
          z,
          vx: Math.cos(a) * sp,
          vy: 0.9 + Math.random() * 1.4,
          vz: Math.sin(a) * sp,
          gravity: 3.6,
          drag: 1.1,
          life: 0.5 + Math.random() * 0.28,
          scale0: (0.07 + Math.random() * 0.09) * size,
          scale1: 0.03,
          opacity: 0.85,
          color,
        });
      }
      fx.ripple(x, z, color, 0.9 * size);
    },

    sparkle(x, z, color, n = 8) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU;
        const r = 0.12 + Math.random() * 0.42;
        spawnParticle({
          x: x + Math.cos(a) * r,
          y: 0.14 + Math.random() * 0.22,
          z: z + Math.sin(a) * r,
          vx: Math.cos(a) * 0.3,
          vy: 0.62 + Math.random() * 0.7,
          vz: Math.sin(a) * 0.3,
          gravity: 0.35,
          drag: 0.7,
          life: 0.55 + Math.random() * 0.4,
          scale0: 0.06 + Math.random() * 0.05,
          scale1: 0.015,
          opacity: 0.95,
          color,
        });
      }
    },

    ripple(x, z, color = 0x1b1b1f, size = 1) {
      const r = ripples[rippleCursor];
      rippleCursor = (rippleCursor + 1) % RIPPLE_POOL;
      r.active = true;
      r.age = 0;
      r.life = 0.8 + size * 0.15;
      r.s0 = 0.35 * size;
      r.s1 = 1.75 * size;
      r.op0 = 0.42;
      r.mat.color.setHex(color);
      r.mesh.position.set(x, 0.09, z);
      r.mesh.scale.set(r.s0, 1, r.s0);
      r.mesh.visible = true;
    },

    puff(x, z, color = 0x6a645c, size = 1) {
      for (let i = 0; i < 4; i++) {
        spawnParticle({
          x: x + (Math.random() - 0.5) * 0.2,
          y: 0.16 + i * 0.1,
          z: z + (Math.random() - 0.5) * 0.2,
          vx: (Math.random() - 0.5) * 0.24,
          vy: 0.36 + Math.random() * 0.24,
          vz: (Math.random() - 0.5) * 0.24,
          drag: 0.8,
          life: 1.1 + Math.random() * 0.7,
          scale0: (0.14 + Math.random() * 0.1) * size,
          scale1: (0.4 + Math.random() * 0.2) * size,
          opacity: 0.32,
          color,
          breathe: true,
        });
      }
    },

    burst(x, z, color, n = 14) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + Math.random() * 0.5;
        const sp = 1.1 + Math.random() * 1.3;
        spawnParticle({
          x,
          y: 0.14,
          z,
          vx: Math.cos(a) * sp,
          vy: 0.5 + Math.random() * 0.8,
          vz: Math.sin(a) * sp,
          gravity: 2.6,
          drag: 1.4,
          life: 0.45 + Math.random() * 0.3,
          scale0: 0.07 + Math.random() * 0.06,
          scale1: 0.02,
          opacity: 0.85,
          color,
        });
      }
      fx.ripple(x, z, color, 1);
    },

    poof(x, z) {
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * TAU;
        const sp = 0.5 + Math.random() * 0.9;
        spawnParticle({
          x,
          y: 0.16 + Math.random() * 0.2,
          z,
          vx: Math.cos(a) * sp,
          vy: 0.3 + Math.random() * 0.5,
          vz: Math.sin(a) * sp,
          drag: 1.6,
          life: 0.5 + Math.random() * 0.35,
          scale0: 0.1 + Math.random() * 0.12,
          scale1: 0.28,
          opacity: 0.4,
          color: 0x7a7268,
          breathe: true,
        });
      }
    },

    heal(x, z) {
      fx.sparkle(x, z, 0xe8dcc0, 7);
      fx.sparkle(x, z, 0xc9973a, 6);
      fx.ripple(x, z, 0xd8b45a, 0.8);
    },

    dab(x, z, color) {
      spawnParticle({
        x,
        y: 0.12,
        z,
        vy: 0.4,
        life: 0.4,
        scale0: 0.14,
        scale1: 0.04,
        opacity: 0.8,
        color,
      });
      fx.ripple(x, z, color, 0.45);
    },

    floatText(x, z, text, color) {
      const t = texts[textCursor];
      textCursor = (textCursor + 1) % TEXT_POOL;
      t.active = true;
      t.age = 0;
      t.life = 1.5;
      t.vy = 0.55;
      t.sprite.material.map = textTexture(text, color);
      t.sprite.material.opacity = 0;
      t.sprite.position.set(x, 0.6, z);
      t.sprite.scale.set(2.2, 0.7, 1);
      t.sprite.visible = true;
    },

    shake(amp) {
      shakeAmp = Math.min(0.5, Math.max(shakeAmp, amp));
    },

    flash(color, alpha) {
      flashEl.style.background = `radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, ${color} 128%)`;
      flashEl.style.transition = 'none';
      flashEl.style.opacity = String(alpha);
      requestAnimationFrame(() => {
        flashEl.style.transition = 'opacity 0.5s ease-out';
        flashEl.style.opacity = '0';
      });
    },

    applyShake(camera) {
      if (shakeAmp <= 0) return;
      camera.position.x += (Math.random() - 0.5) * shakeAmp;
      camera.position.y += (Math.random() - 0.5) * shakeAmp * 0.6;
      camera.position.z += (Math.random() - 0.5) * shakeAmp;
    },

    dispose() {
      flashEl.remove();
      for (const tex of textSpriteGeo) tex.dispose();
      textCache.clear();
      for (const d of disposables) d.dispose();
    },
  };

  return fx;
}
