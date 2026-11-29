/**
 * Controls (GDD §15.5 subset): drag/WASD pan, wheel zoom, hover picking,
 * R regenerate, H toggle HUD — plus the Session 2 build tools.
 *
 * Tool model: the active tool owns the left button. `pan` (brush) pans the
 * camera with left-drag; `channel` drags a tile path; the click tools
 * (machine, erase, toggle, rotate, patch, conduit) act on the tile under the
 * cursor. The right button always pans; a right-click rotates a machine or
 * cancels the active tool.
 *
 * Touch (same pointer pipeline): one finger uses the active tool; two
 * fingers always pinch-zoom + pan the Paper; a long-press (≈0.5 s) is the
 * secondary action (rotate machine / cancel tool); click tools wait for the
 * tap to end so the long-press can take over.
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
  /** Right-click / long-press on a tile (rotate machine) — or null to cancel the tool. */
  onTileSecondary(tile: Tile | null): void;
}

const KEY_PAN_SPEED = 18; // world units per second
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 12;

/** Tools that act once per tap (everything except pan + channel drags). */
const TAP_TOOLS: ReadonlySet<ToolName> = new Set([
  'machine',
  'erase',
  'toggle',
  'rotate',
  'patch',
  'conduit',
]);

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

  // --- multi-pointer (touch) state -------------------------------------------
  const pointers = new Map<number, { x: number; y: number }>();
  let lastPinchDist = 0;
  let lastPinchCx = 0;
  let lastPinchCy = 0;
  let pinchPointerCount = 0; // >1 while a pinch gesture is live

  // --- pending touch tap (click tools act on release, long-press wins) -------
  let pendingTap: { pointerId: number; tile: Tile; x: number; y: number } | null = null;
  let longPressTimer: ReturnType<typeof setTimeout> | undefined;
  let longPressFired = false;

  function tileAt(clientX: number, clientY: number): Tile | null {
    const rect = dom.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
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

  const cancelLongPress = (): void => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = undefined;
    }
  };

  const armLongPress = (tile: Tile): void => {
    cancelLongPress();
    longPressFired = false;
    longPressTimer = setTimeout(() => {
      longPressFired = true;
      pendingTap = null;
      hooks.onTileSecondary(tile);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(24);
        } catch {
          /* haptics unsupported */
        }
      }
    }, LONG_PRESS_MS);
  };

  const onPointerDown = (e: PointerEvent): void => {
    dom.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Second finger joins: switch to the pinch gesture, cancel tool drags.
    if (pointers.size === 2) {
      if (channeling) {
        channeling = false;
        path = [];
        hooks.onChannelCancel();
      }
      dragging = false;
      pendingTap = null;
      cancelLongPress();
      const [a, b] = [...pointers.values()];
      lastPinchDist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      lastPinchCx = (a.x + b.x) / 2;
      lastPinchCy = (a.y + b.y) / 2;
      pinchPointerCount = 2;
      return;
    }
    if (pointers.size > 2) return; // extra fingers ride along, ignored

    if (e.pointerType === 'touch' && tool === 'pan') {
      // Pan tool on touch: start drag immediately; hover-pick under finger.
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      hooks.onHover(tileAt(e.clientX, e.clientY));
      return;
    }
    if (e.button === 2 || e.button === 1) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      return;
    }
    if (e.button === 0 && tool === 'channel') {
      const t = tileAt(e.clientX, e.clientY);
      if (t) {
        channeling = true;
        path = [t];
        hooks.onChannelStart(path);
      }
      return;
    }
    if (e.button === 0 && TAP_TOOLS.has(tool)) {
      const t = tileAt(e.clientX, e.clientY);
      if (!t) return;
      if (e.pointerType === 'touch') {
        // Defer until release so the long-press can rotate instead.
        pendingTap = { pointerId: e.pointerId, tile: t, x: e.clientX, y: e.clientY };
        armLongPress(t);
      } else {
        hooks.onTileAction(t);
      }
      return;
    }
  };

  const onPointerMove = (e: PointerEvent): void => {
    const p = pointers.get(e.pointerId);
    if (p) {
      p.x = e.clientX;
      p.y = e.clientY;
    }

    // Pinch zoom + two-finger pan.
    if (pinchPointerCount >= 2 && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      if (lastPinchDist > 0) {
        rig.zoomBy(dist / lastPinchDist);
        rig.panScreen(cx - lastPinchCx, cy - lastPinchCy, dom.clientWidth, dom.clientHeight);
      }
      lastPinchDist = dist;
      lastPinchCx = cx;
      lastPinchCy = cy;
      return;
    }

    // Long-press slop check for a pending touch tap.
    if (pendingTap && e.pointerId === pendingTap.pointerId) {
      const moved = Math.hypot(e.clientX - pendingTap.x, e.clientY - pendingTap.y);
      if (moved > LONG_PRESS_MOVE_PX) {
        // Turned into a drag: keep the tool drag (re-anchor) and drop the tap.
        pendingTap = null;
        cancelLongPress();
      }
    }

    if (dragging) {
      rig.panScreen(e.clientX - lastX, e.clientY - lastY, dom.clientWidth, dom.clientHeight);
      lastX = e.clientX;
      lastY = e.clientY;
    }
    if (channeling) {
      const t = tileAt(e.clientX, e.clientY);
      if (t) {
        const last = path[path.length - 1];
        if (t.x !== last.x || t.y !== last.y) {
          extendPath(t);
          hooks.onChannelMove(path);
        }
      }
    }
    hooks.onHover(tileAt(e.clientX, e.clientY));
  };

  const finishPointer = (e: PointerEvent): void => {
    if (dom.hasPointerCapture(e.pointerId)) dom.releasePointerCapture(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) {
      pinchPointerCount = 0;
      lastPinchDist = 0;
    }
    // One finger lifted out of a pinch: re-anchor the remaining one as a drag
    // so the Paper does not jump.
    if (pointers.size === 1) {
      const [rest] = [...pointers.values()];
      lastX = rest.x;
      lastY = rest.y;
      if (tool === 'pan') dragging = true;
    }
  };

  const onPointerUp = (e: PointerEvent): void => {
    // Pending tap release: act unless the long-press already handled it.
    if (pendingTap && e.pointerId === pendingTap.pointerId) {
      const tap = pendingTap;
      pendingTap = null;
      cancelLongPress();
      finishPointer(e);
      if (!longPressFired && tool !== 'pan' && tool !== 'channel') {
        hooks.onTileAction(tap.tile);
      }
      return;
    }
    cancelLongPress();
    finishPointer(e);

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
      const t = tileAt(e.clientX, e.clientY);
      hooks.onTileSecondary(t);
      return;
    }
    dragging = false;
  };

  const onPointerCancel = (e: PointerEvent): void => {
    pendingTap = null;
    cancelLongPress();
    finishPointer(e);
    if (channeling) {
      channeling = false;
      path = [];
      hooks.onChannelCancel();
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
  dom.addEventListener('pointercancel', onPointerCancel);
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
      pendingTap = null;
      cancelLongPress();
      dom.style.cursor = next === 'pan' ? 'grab' : 'crosshair';
    },
    dispose(): void {
      cancelAnimationFrame(raf);
      cancelLongPress();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerCancel);
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}
