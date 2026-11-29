/**
 * Controls (GDD §15.5 subset): drag/WASD pan, wheel zoom, hover picking,
 * R regenerate, H toggle HUD — plus the Session 2 build tools.
 *
 * Tool model: the active tool owns the left button. `pan` (brush) pans the
 * camera with left-drag; `channel` drags a tile path; the click tools
 * (machine, erase, toggle, rotate, patch, conduit) act on the tile under the
 * cursor. The right button always pans; a right-click rotates a machine or
 * cancels the active tool. Rebinding and gamepad come later.
 */

import * as THREE from 'three';
import type { CameraRig } from './camera';
import { worldToTile } from './terrain';
import type { World } from '../sim/world';

export type ToolName = 'pan' | 'channel' | 'machine' | 'erase' | 'toggle' | 'rotate' | 'patch' | 'conduit';

export interface Tile {
  x: number;
  y: number;
}

export interface ControlsHooks {
  onHover(tile: Tile | null): void;
  onRegenerate(): void;
  onToggleHud(): void;
  /** Channel drag: begin, extend (adjacent, auto-stepped), commit or cancel. */
  onChannelStart(path: Tile[]): void;
  onChannelMove(path: Tile[]): void;
  onChannelCommit(path: Tile[]): void;
  onChannelCancel(): void;
  /** Click tools: the tile under the cursor. */
  onTileAction(tile: Tile): void;
  /** Right-click on a tile (rotate machine) — or null to cancel the tool. */
  onTileSecondary(tile: Tile | null): void;
}

const KEY_PAN_SPEED = 18; // world units per second

export interface Controls {
  tool: ToolName;
  setTool(tool: ToolName): void;
  dispose(): void;
}

export function attachControls(
  dom: HTMLElement,
  rig: CameraRig,
  world: World,
  hooks: ControlsHooks,
): Controls {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.15);
  const hit = new THREE.Vector3();

  let tool: ToolName = 'pan';
  let dragging = false; // camera pan (right button, or left in pan tool)
  let channeling = false;
  let path: Tile[] = [];
  let lastX = 0;
  let lastY = 0;
  const keys = new Set<string>();
  let raf = 0;
  let lastTime = performance.now();

  function tileAt(e: PointerEvent): Tile | null {
    const rect = dom.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, rig.camera);
    if (!raycaster.ray.intersectPlane(groundPlane, hit)) return null;
    return worldToTile(world, hit.x, hit.z);
  }

  /** Extend the drag path to `tile` with an L-shaped 4-connected step walk. */
  function extendPath(tile: Tile): void {
    const last = path[path.length - 1];
    let dx = Math.sign(tile.x - last.x);
    let dy = Math.sign(tile.y - last.y);
    while (dx !== 0 || dy !== 0) {
      let nx = last.x;
      let ny = last.y;
      if (dx !== 0) {
        nx += dx;
        dx += dx > 0 ? -1 : 1;
      } else {
        ny += dy;
        dy += dy > 0 ? -1 : 1;
      }
      path.push({ x: nx, y: ny });
    }
  }

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button === 2 || e.button === 1 || (e.button === 0 && tool === 'pan')) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button === 0 && tool === 'channel') {
      const t = tileAt(e);
      if (t) {
        channeling = true;
        path = [t];
        hooks.onChannelStart(path);
        dom.setPointerCapture(e.pointerId);
      }
      return;
    }
    if (e.button === 0 && tool !== 'pan') {
      const t = tileAt(e);
      if (t) hooks.onTileAction(t);
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (dragging) {
      rig.panScreen(e.clientX - lastX, e.clientY - lastY, dom.clientWidth, dom.clientHeight);
      lastX = e.clientX;
      lastY = e.clientY;
    }
    if (channeling) {
      const t = tileAt(e);
      if (t) {
        const last = path[path.length - 1];
        if (t.x !== last.x || t.y !== last.y) {
          extendPath(t);
          hooks.onChannelMove(path);
        }
      }
    }
    hooks.onHover(tileAt(e));
  };

  const onPointerUp = (e: PointerEvent): void => {
    if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
    if (channeling && e.button === 0) {
      channeling = false;
      if (path.length >= 2) hooks.onChannelCommit(path.slice());
      else hooks.onChannelCancel();
      path = [];
      return;
    }
    if (dragging && e.button === 2) {
      dragging = false;
      // A right-click (no drag) rotates a machine or cancels the tool.
      const t = tileAt(e);
      hooks.onTileSecondary(t);
      return;
    }
    dragging = false;
  };

  const onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    rig.zoomBy(Math.exp(-e.deltaY * 0.0012));
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase();
    if (k === 'r') hooks.onRegenerate();
    else if (k === 'h') hooks.onToggleHud();
    else if (k === 'escape') hooks.onTileSecondary(null);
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
  dom.addEventListener('contextmenu', onContextMenu);
  dom.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return {
    get tool(): ToolName {
      return tool;
    },
    setTool(next: ToolName): void {
      tool = next;
      if (channeling) {
        channeling = false;
        path = [];
        hooks.onChannelCancel();
      }
      dom.style.cursor = next === 'pan' ? 'grab' : 'crosshair';
    },
    dispose(): void {
      cancelAnimationFrame(raf);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}
