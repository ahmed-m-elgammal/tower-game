/**
 * Tilted orthographic camera rig (GDD §16.1: ~35° tilt, gentle breathing
 * zoom during Calm arrives with the run loop).
 */

import * as THREE from 'three';

const TILT_DEG = 35;
const DIST = 60;
const BASE_HALF_HEIGHT = 16;
export const ZOOM_MIN = 0.55;
export const ZOOM_MAX = 3.4;

export interface CameraRig {
  camera: THREE.OrthographicCamera;
  target: THREE.Vector3;
  zoom: number;
  /** Pan by screen-space pixels (grab-the-paper semantics). */
  panScreen(dxPx: number, dyPx: number, viewportW: number, viewportH: number): void;
  /** Pan by world units (keyboard). */
  panWorld(dx: number, dz: number): void;
  zoomBy(factor: number): void;
  setBounds(minX: number, maxX: number, minZ: number, maxZ: number): void;
  setViewport(w: number, h: number): void;
  /** Advance smoothing; `dtMs` defaults to one 60 Hz frame. */
  update(dtMs?: number): void;
}

export function createCameraRig(aspectParam: number): CameraRig {
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 300);
  const target = new THREE.Vector3(0, 0, 0);
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  let zoom = 1.15;
  /** Smoothed target — wheel/pinch write here, update() eases `zoom` toward it. */
  let targetZoom = zoom;
  let aspect: number;
  const bounds = { minX: -30, maxX: 30, minZ: -20, maxZ: 20 };

  const applyFrustum = (): void => {
    const halfH = BASE_HALF_HEIGHT / zoom;
    const halfW = halfH * aspect;
    camera.left = -halfW;
    camera.right = halfW;
    camera.top = halfH;
    camera.bottom = -halfH;
    camera.updateProjectionMatrix();
  };
  const rig: CameraRig = {
    camera,
    target,
    get zoom() {
      return zoom;
    },
    set zoom(v: number) {
      zoom = targetZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v));
      applyFrustum();
      clamp();
    },
    panScreen(dxPx, dyPx, w, h) {
      const halfH = BASE_HALF_HEIGHT / zoom;
      const halfW = halfH * (w / h);
      rig.update();
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      up.setFromMatrixColumn(camera.matrixWorld, 1);
      // Grab semantics: content follows the cursor.
      target.addScaledVector(right, (-dxPx / w) * 2 * halfW);
      target.addScaledVector(up, (-dyPx / h) * 2 * halfH);
      target.y = 0;
      clamp();
    },
    panWorld(dx, dz) {
      target.x += dx;
      target.z += dz;
      target.y = 0;
      clamp();
    },
    zoomBy(factor) {
      targetZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, targetZoom * factor));
      // Frame-rate independent smoothing happens in update().
    },
    setBounds(minX, maxX, minZ, maxZ) {
      bounds.minX = minX;
      bounds.maxX = maxX;
      bounds.minZ = minZ;
      bounds.maxZ = maxZ;
      clamp();
    },
    setViewport(w, h) {
      aspect = w / h;
      applyFrustum();
    },
    update(dtMs = 16.7) {
      const t = Math.min(0.1, dtMs / 1000);
      if (Math.abs(targetZoom - zoom) > 0.0004) {
        zoom += (targetZoom - zoom) * (1 - Math.exp(-10 * t));
        if (Math.abs(targetZoom - zoom) <= 0.0004) zoom = targetZoom;
        applyFrustum();
        clamp();
      }
      const tilt = (TILT_DEG * Math.PI) / 180;
      camera.position.set(
        target.x,
        target.y + Math.sin(tilt) * DIST,
        target.z + Math.cos(tilt) * DIST,
      );
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
    },
  };

  function clamp(): void {
    target.x = Math.min(bounds.maxX, Math.max(bounds.minX, target.x));
    target.z = Math.min(bounds.maxZ, Math.max(bounds.minZ, target.z));
    target.y = 0;
  }

  aspect = aspectParam;
  applyFrustum();
  return rig;
}
