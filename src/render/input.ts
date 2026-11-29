/**
 * Gray-box controls (GDD §15.5 subset): drag/WASD pan, wheel zoom, hover
 * picking, R regenerate, H toggle HUD. Rebinding and gamepad come later.
 */

import * as THREE from 'three';
import type { CameraRig } from './camera';
import { worldToTile } from './terrain';
import type { World } from '../sim/world';

export interface ControlsHooks {
  onHover(tile: { x: number; y: number } | null): void;
  onRegenerate(): void;
  onToggleHud(): void;
}

const KEY_PAN_SPEED = 18; // world units per second

export function attachControls(
  dom: HTMLElement,
  rig: CameraRig,
  world: World,
  hooks: ControlsHooks,
): () => void {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.15);
  const hit = new THREE.Vector3();

  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  const keys = new Set<string>();
  let raf = 0;
  let lastTime = performance.now();

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    dom.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (dragging) {
      rig.panScreen(e.clientX - lastX, e.clientY - lastY, dom.clientWidth, dom.clientHeight);
      lastX = e.clientX;
      lastY = e.clientY;
    }
    // Hover picking against the ground plane.
    const rect = dom.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, rig.camera);
    if (raycaster.ray.intersectPlane(groundPlane, hit)) {
      hooks.onHover(worldToTile(world, hit.x, hit.z));
    } else {
      hooks.onHover(null);
    }
  };

  const onPointerUp = (e: PointerEvent): void => {
    dragging = false;
    if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    rig.zoomBy(Math.exp(-e.deltaY * 0.0012));
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (k === 'r') hooks.onRegenerate();
    else if (k === 'h') hooks.onToggleHud();
    else keys.add(k);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.key.toLowerCase());
  };

  // Keyboard pan with dt so speed is frame-rate independent.
  const tick = (now: number): void => {
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    let dx = 0;
    let dz = 0;
    if (keys.has('w') || keys.has('arrowup')) dz -= 1;
    if (keys.has('s') || keys.has('arrowdown')) dz += 1;
    if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
    if (keys.has('d') || keys.has('arrowright')) dx += 1;
    if (dx !== 0 || dz !== 0) rig.panWorld(dx * KEY_PAN_SPEED * dt, dz * KEY_PAN_SPEED * dt);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerUp);
  dom.addEventListener('pointercancel', onPointerUp);
  dom.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return () => {
    cancelAnimationFrame(raf);
    dom.removeEventListener('pointerdown', onPointerDown);
    dom.removeEventListener('pointermove', onPointerMove);
    dom.removeEventListener('pointerup', onPointerUp);
    dom.removeEventListener('pointercancel', onPointerUp);
    dom.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };
}
