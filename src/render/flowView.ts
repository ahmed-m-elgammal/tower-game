/**
 * Flow-economy presentation (Session 2): renders the channel network, the
 * drops that run through it, machine accents, puddles and build ghosts.
 *
 * The sim is the authority; everything here reads FlowSnapshots. Channels
 * rebuild only when the structure revision changes (the snapshot carries the
 * chan/chanDir arrays on exactly those ticks); drops interpolate between
 * snapshots using the loop alpha. Channels render as ink ribbons in the same
 * brush language as the rivers (dressing.ts).
 */

import * as THREE from 'three';
import { FLOW } from '../content';
import { MachineKind } from '../sim/ecs';
import { DIR_DX, DIR_DY, type FlowSnapshot, type MachineView } from '../sim/flow';
import { inkHue, isInk, Substance } from '../sim/substances';
import type { World } from '../sim/world';
import { HUE_COLORS } from './palette';
import { buildRibbonGeometry } from './dressing';

/** Substance → display color (GDD §16.1 readability hierarchy). */
export function substanceColor(sub: number): number {
  if (isInk(sub)) return HUE_COLORS[inkHue(sub)];
  switch (sub) {
    case Substance.Water:
      return 0x8fb3cc; // raw water — pale, clearly not ink
    case Substance.PigSoot:
      return 0x2e2c33;
    case Substance.PigCinnabar:
      return 0x93341f;
    case Substance.PigMalachite:
      return 0x2f5e44;
    case Substance.PigOchre:
      return 0x8a5c26;
    case Substance.PigGofun:
      return 0xc2bba6;
    default:
      return 0x111111;
  }
}

const MACHINE_BODY: Record<number, number> = {
  [MachineKind.Kiln]: 0x3a3238,
  [MachineKind.Quarry]: 0x55503f,
  [MachineKind.Grinder]: 0x4a444c,
  [MachineKind.Vat]: 0x39333e,
  [MachineKind.Splitter]: 0x4c4650,
  [MachineKind.Filter]: 0x4c4650,
  [MachineKind.Sluice]: 0x2e2838,
  [MachineKind.DewLure]: 0x5e6f7a,
  [MachineKind.Seat]: 0x443e48,
  [MachineKind.InkstoneVat]: 0x1d1a22,
};

export interface GhostState {
  kind: 'none' | 'channel' | 'machine';
  tiles: Array<{ x: number; y: number }>;
  valid: boolean;
  cost: number;
}

interface MachineRig {
  body: THREE.Group;
  spinner?: THREE.Object3D;
  sluiceBar?: THREE.Mesh;
  fill?: THREE.Mesh;
  chargeGlow?: THREE.Mesh;
  stallRing?: THREE.Object3D;
}

export interface FlowView {
  group: THREE.Group;
  update(snapshot: FlowSnapshot, alpha: number, dropXY: Float32Array): void;
  setGhost(ghost: GhostState): void;
  dispose(): void;
}

export function createFlowView(
  world: World,
  tileToWorld: (x: number, y: number) => THREE.Vector3,
): FlowView {
  const group = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];
  const flat = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
    geo.rotateX(-Math.PI / 2);
    return geo;
  };

  let structureRev = -1;
  let chan: Uint8Array | null = null;
  let chanDir: Uint8Array | null = null;

  // ---------------------------------------------------------------- ribbons
  const ribbonGroup = new THREE.Group();
  const arrowGroup = new THREE.Group();
  group.add(ribbonGroup, arrowGroup);

  const DIRS_2D = DIR_DX.map((dx, d) => ({ dx, dy: DIR_DY[d] }));

  function rebuildChannels(): void {
    for (const child of [...ribbonGroup.children, ...arrowGroup.children]) {
      child.removeFromParent();
    }
    if (!chan) return;

    const isChan = (x: number, y: number): boolean =>
      world.inBounds(x, y) && chan![world.idx(x, y)] > 0;

    // Ribbon strips per adjacent channel pair: guaranteed continuous joints
    // (segments share tile centers), immune to direction gaps at machines.
    const pts: Array<{ x: number; z: number; y: number; tier: number }> = [];
    const flush = (): void => {
      if (pts.length >= 2) {
        const halfWidth = pts.some((p) => p.tier === 2) ? 0.34 : 0.25;
        const geo = buildRibbonGeometry(pts, halfWidth);
        const mat = new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.94,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 4;
        ribbonGroup.add(mesh);
        disposables.push(geo, mat);
      }
      pts.length = 0;
    };
    const pushCenter = (x: number, y: number): void => {
      const p = tileToWorld(x, y);
      pts.push({ x: p.x, z: p.z, y: p.y + 0.06, tier: chan![world.idx(x, y)] });
    };
    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) {
        if (!isChan(x, y)) continue;
        const right = isChan(x + 1, y);
        const down = isChan(x, y + 1);
        if (!right && !down) continue;
        pushCenter(x, y);
        if (right) {
          pushCenter(x + 1, y);
          flush();
        }
        if (down) {
          pushCenter(x, y + 1);
          flush();
        }
        if (right && down) {
          // corner joint: re-push the center so both strips share it
          pushCenter(x, y);
        }
      }
    }
    flush();

    // Direction chevrons + conduit gold rings.
    const chevGeo = new THREE.ConeGeometry(0.085, 0.2, 3);
    disposables.push(chevGeo);
    const chevMat = new THREE.MeshBasicMaterial({ color: 0xefe6cf, transparent: true, opacity: 0.9 });
    disposables.push(chevMat);
    const goldGeo = new THREE.RingGeometry(0.18, 0.27, 16);
    const goldMat = new THREE.MeshBasicMaterial({
      color: 0xd8b45a,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    });
    disposables.push(goldGeo, goldMat);
    for (let i = 0; i < world.tiles; i++) {
      if (chan[i] === 0) continue;
      const d = chanDir![i];
      if (d === 255) continue;
      const x = i % world.width;
      const y = (i / world.width) | 0;
      const p = tileToWorld(x, y);
      const chev = new THREE.Mesh(chevGeo, chevMat);
      chev.position.set(p.x, p.y + 0.075, p.z);
      // Cone points +Y by default; lay it flat pointing along the flow dir.
      chev.rotation.order = 'YXZ';
      chev.rotation.y = Math.atan2(DIRS_2D[d].dx, DIRS_2D[d].dy);
      chev.rotation.x = Math.PI / 2;
      chev.renderOrder = 5;
      arrowGroup.add(chev);
      if (chan[i] === 2) {
        const gold = new THREE.Mesh(goldGeo, goldMat);
        gold.rotation.x = -Math.PI / 2;
        gold.position.set(p.x, p.y + 0.068, p.z);
        gold.renderOrder = 5;
        arrowGroup.add(gold);
      }
    }
  }

  // ------------------------------------------------------------------ drops
  // A paper-colored rim behind each drop keeps ink readable on ink ribbons.
  const rimGeo = new THREE.CircleGeometry(0.16, 12);
  rimGeo.rotateX(-Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xefe6cf, transparent: true, opacity: 0.85 });
  disposables.push(rimGeo, rimMat);
  const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, FLOW.drop.maxDrops);
  rimMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rimMesh.frustumCulled = false;
  rimMesh.count = 0;
  rimMesh.renderOrder = 6;
  group.add(rimMesh);
  const dropGeo = new THREE.CircleGeometry(0.105, 12);
  dropGeo.rotateX(-Math.PI / 2);
  disposables.push(dropGeo);
  const dropMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 });
  disposables.push(dropMat);
  const dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, FLOW.drop.maxDrops);
  dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dropMesh.frustumCulled = false;
  dropMesh.count = 0;
  dropMesh.renderOrder = 7;
  group.add(dropMesh);
  const dropColor = new THREE.Color();

  // --------------------------------------------------------------- machines
  const machineRoot = new THREE.Group();
  group.add(machineRoot);
  const rigs = new Map<number, MachineRig>();

  function buildMachine(mv: MachineView, p: THREE.Vector3): MachineRig {
    const body = new THREE.Group();
    body.position.set(p.x, p.y, p.z);
    const bodyMat = new THREE.MeshBasicMaterial({ color: MACHINE_BODY[mv.kind] ?? 0x333333 });
    const hueMat = new THREE.MeshBasicMaterial({ color: HUE_COLORS[mv.hue] ?? 0x333333 });
    disposables.push(bodyMat, hueMat);
    const rig: MachineRig = { body };

    switch (mv.kind) {
      case MachineKind.Kiln: {
        const dome = new THREE.Mesh(flat(new THREE.CylinderGeometry(0.28, 0.36, 0.32, 10)), bodyMat);
        dome.position.y = 0.16;
        body.add(dome);
        const ember = new THREE.Mesh(flat(new THREE.CircleGeometry(0.15, 10)), hueMat);
        ember.position.y = 0.335;
        body.add(ember);
        break;
      }
      case MachineKind.Quarry: {
        const base = new THREE.Mesh(flat(new THREE.CylinderGeometry(0.34, 0.4, 0.2, 8)), bodyMat);
        base.position.y = 0.1;
        body.add(base);
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.15), hueMat);
        crystal.position.y = 0.34;
        body.add(crystal);
        rig.spinner = crystal;
        break;
      }
      case MachineKind.Grinder: {
        const bed = new THREE.Mesh(flat(new THREE.CylinderGeometry(0.34, 0.34, 0.09, 12)), bodyMat);
        bed.position.y = 0.045;
        body.add(bed);
        const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.28, 10), hueMat);
        roller.position.y = 0.23;
        body.add(roller);
        rig.spinner = roller;
        break;
      }
      case MachineKind.Vat:
      case MachineKind.InkstoneVat: {
        const tank = new THREE.Mesh(flat(new THREE.CylinderGeometry(0.3, 0.36, 0.38, 12)), bodyMat);
        tank.position.y = 0.19;
        body.add(tank);
        const fill = new THREE.Mesh(flat(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12)), hueMat);
        fill.position.y = 0.39;
        body.add(fill);
        rig.fill = fill;
        break;
      }
      case MachineKind.Splitter: {
        const fork = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.38, 3), hueMat);
        fork.position.y = 0.22;
        body.add(fork);
        break;
      }
      case MachineKind.Filter: {
        const gate = new THREE.Mesh(flat(new THREE.TorusGeometry(0.2, 0.05, 8, 14)), bodyMat);
        gate.rotation.x = Math.PI / 2;
        gate.position.y = 0.14;
        body.add(gate);
        const lens = new THREE.Mesh(flat(new THREE.CircleGeometry(0.12, 12)), hueMat);
        lens.position.y = 0.155;
        body.add(lens);
        break;
      }
      case MachineKind.Sluice: {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.07, 0.16), bodyMat);
        bar.position.y = 0.1;
        body.add(bar);
        rig.sluiceBar = bar;
        break;
      }
      case MachineKind.DewLure: {
        const dew = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), hueMat);
        dew.position.y = 0.16;
        body.add(dew);
        break;
      }
      case MachineKind.Seat: {
        const ring = new THREE.Mesh(flat(new THREE.TorusGeometry(0.2, 0.045, 8, 16)), hueMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.1;
        body.add(ring);
        rig.stallRing = ring;
        const glow = new THREE.Mesh(
          flat(new THREE.CircleGeometry(0.3, 14)),
          new THREE.MeshBasicMaterial({
            color: HUE_COLORS[mv.hue] ?? 0xffffff,
            transparent: true,
            opacity: 0.15,
          }),
        );
        glow.position.y = 0.05;
        body.add(glow);
        rig.chargeGlow = glow;
        break;
      }
      default:
        break;
    }
    machineRoot.add(body);
    return rig;
  }

  function rebuildMachines(snapshot: FlowSnapshot): void {
    for (const rig of rigs.values()) rig.body.removeFromParent();
    rigs.clear();
    for (const mv of snapshot.machines) {
      const x = mv.tile % world.width;
      const y = (mv.tile / world.width) | 0;
      const rig = buildMachine(mv, tileToWorld(x, y));
      rigs.set(mv.eid, rig);
    }
  }

  // ---------------------------------------------------------------- puddles
  const puddleGeo = flat(new THREE.CircleGeometry(1, 20));
  disposables.push(puddleGeo);
  const puddleMatLeak = new THREE.MeshBasicMaterial({ color: 0x232028, transparent: true, opacity: 0.82 });
  const puddleMatDew = new THREE.MeshBasicMaterial({ color: 0x6f8899, transparent: true, opacity: 0.5 });
  disposables.push(puddleMatLeak, puddleMatDew);
  const puddleMeshes = new Map<number, THREE.Mesh>();

  function syncPuddles(snapshot: FlowSnapshot): void {
    const seen = new Set<number>();
    for (const pd of snapshot.puddles) {
      seen.add(pd.tile);
      let mesh = puddleMeshes.get(pd.tile);
      if (!mesh) {
        mesh = new THREE.Mesh(puddleGeo, pd.kind === 1 ? puddleMatDew : puddleMatLeak);
        mesh.renderOrder = 6;
        const x = pd.tile % world.width;
        const y = (pd.tile / world.width) | 0;
        const p = tileToWorld(x, y);
        mesh.position.set(p.x, p.y + 0.045, p.z);
        group.add(mesh);
        puddleMeshes.set(pd.tile, mesh);
      }
      mesh.scale.setScalar(Math.max(0.25, pd.r));
    }
    for (const [tile, mesh] of puddleMeshes) {
      if (!seen.has(tile)) {
        mesh.removeFromParent();
        puddleMeshes.delete(tile);
      }
    }
  }

  // ------------------------------------------------------------------ ghost
  const ghostGroup = new THREE.Group();
  group.add(ghostGroup);
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x3c7a5a, transparent: true, opacity: 0.4 });
  const ghostBad = new THREE.MeshBasicMaterial({ color: 0xa04030, transparent: true, opacity: 0.4 });
  disposables.push(ghostMat, ghostBad);
  const ghostCell = new THREE.Mesh(flat(new THREE.PlaneGeometry(0.92, 0.92)), ghostMat);
  ghostCell.visible = false;
  ghostCell.renderOrder = 8;
  ghostGroup.add(ghostCell);
  const ghostExtra: THREE.Mesh[] = [];

  // ------------------------------------------------------------------ frame
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);

  return {
    group,
    update(snapshot: FlowSnapshot, alpha: number, dropXY: Float32Array): void {
      if (snapshot.chan && snapshot.chanDir) {
        chan = snapshot.chan;
        chanDir = snapshot.chanDir;
      }
      if (snapshot.structureRev !== structureRev) {
        structureRev = snapshot.structureRev;
        rebuildChannels();
        rebuildMachines(snapshot);
      }
      syncPuddles(snapshot);

      // --- drops (client-interpolated positions) ----------------------------
      const n = Math.min(snapshot.dropCount, dropXY.length / 2);
      dropMesh.count = n;
      rimMesh.count = n;
      for (let i = 0; i < n; i++) {
        const x = dropXY[i * 2] - world.width / 2 + 0.5;
        const z = dropXY[i * 2 + 1] - world.height / 2 + 0.5;
        m4.compose(v3.set(x, 0.1, z), q.identity(), one);
        dropMesh.setMatrixAt(i, m4);
        rimMesh.setMatrixAt(i, m4);
        dropColor.setHex(substanceColor(snapshot.dropSub[i]));
        dropMesh.setColorAt(i, dropColor);
      }
      dropMesh.instanceMatrix.needsUpdate = true;
      rimMesh.instanceMatrix.needsUpdate = true;
      if (dropMesh.instanceColor) dropMesh.instanceColor.needsUpdate = true;

      // --- machine dynamics --------------------------------------------------
      const t = snapshot.simTime;
      for (const mv of snapshot.machines) {
        const rig = rigs.get(mv.eid);
        if (!rig) continue;
        if (rig.spinner) rig.spinner.rotation.y = t * 1.6;
        if (rig.sluiceBar) rig.sluiceBar.position.y = mv.open ? 0.24 : 0.1;
        if (rig.fill) {
          const s = Math.max(0.12, mv.fill);
          rig.fill.scale.set(s, 1, s);
        }
        if (rig.chargeGlow) {
          const mat = rig.chargeGlow.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.1 + 0.16 * (mv.charge / mv.chargeCap) + 0.04 * Math.sin(t * 4);
        }
        if (rig.stallRing) {
          // Stalled machines flash toward cinnabar; exhausted idles stay calm.
          const mat = (rig.stallRing as THREE.Mesh).material as THREE.MeshBasicMaterial;
          const wantStall = mv.stall === 1;
          mat.color.setHex(wantStall ? 0xa04030 : HUE_COLORS[mv.hue] ?? 0x333333);
        }
      }
      void alpha; // positions arrive already interpolated
    },
    setGhost(ghost: GhostState): void {
      for (const g of ghostExtra) g.removeFromParent();
      ghostExtra.length = 0;
      ghostCell.visible = false;
      if (ghost.kind === 'none') return;
      const mat = ghost.valid ? ghostMat : ghostBad;
      ghostCell.material = mat;
      if (ghost.kind === 'machine' && ghost.tiles.length === 1) {
        const p = tileToWorld(ghost.tiles[0].x, ghost.tiles[0].y);
        ghostCell.position.set(p.x, p.y + 0.05, p.z);
        ghostCell.visible = true;
      } else if (ghost.kind === 'channel' && ghost.tiles.length > 0) {
        const pts = ghost.tiles.map((tl) => {
          const p = tileToWorld(tl.x, tl.y);
          return { x: p.x, z: p.z, y: p.y + 0.07 };
        });
        if (pts.length >= 2) {
          const geo = buildRibbonGeometry(pts, 0.15);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.renderOrder = 8;
          ghostGroup.add(mesh);
          ghostExtra.push(mesh);
        } else {
          ghostCell.position.set(pts[0].x, pts[0].y - 0.02, pts[0].z);
          ghostCell.visible = true;
        }
        if (ghost.cost > 0) {
          const head = pts[pts.length - 1];
          const pip = new THREE.Mesh(flat(new THREE.CircleGeometry(0.1 + 0.018 * ghost.cost, 12)), mat);
          pip.position.set(head.x, head.y + 0.03, head.z);
          pip.renderOrder = 9;
          ghostGroup.add(pip);
          ghostExtra.push(pip);
        }
      }
    },
    dispose(): void {
      for (const d of disposables) d.dispose();
    },
  };
}
