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
import type { FxLayer } from './fx';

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
  // warm painted-stone bodies so machines read as built structures on the
  // paper, with the element hue accents carrying the identity
  [MachineKind.Kiln]: 0x8a6f62,
  [MachineKind.Quarry]: 0x9d927b,
  [MachineKind.Grinder]: 0x8e8792,
  [MachineKind.Vat]: 0x7f7584,
  [MachineKind.Splitter]: 0x948c98,
  [MachineKind.Filter]: 0x948c98,
  [MachineKind.Sluice]: 0x6e6478,
  [MachineKind.DewLure]: 0x8fa3ad,
  [MachineKind.Seat]: 0x867e8a,
  [MachineKind.InkstoneVat]: 0x3a3542,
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
  /** Object that bobs up/down without spinning. */
  bob?: THREE.Object3D;
  sluiceBar?: THREE.Mesh;
  fill?: THREE.Mesh;
  chargeGlow?: THREE.Mesh;
  emberMat?: THREE.MeshBasicMaterial;
  lensMat?: THREE.MeshBasicMaterial;
  stallRing?: THREE.Object3D;
  /** Base world position (stall shake restores to this). */
  bx: number;
  by: number;
  bz: number;
  /** Presentation-only phase so identical machines don't animate in sync. */
  phase: number;
  /** Accumulated spin (activity-driven speed integration). */
  spin: number;
  /** Sluice bar smoothed height. */
  barY: number;
  /** Kiln smoke timer. */
  smokeT: number;
  /** performance.now() birth time for the spawn pop. */
  bornAt: number;
}

export interface FlowView {
  group: THREE.Group;
  update(snapshot: FlowSnapshot, alpha: number, dropXY: Float32Array, dtMs: number): void;
  setGhost(ghost: GhostState): void;
  dispose(): void;
}

export function createFlowView(
  world: World,
  tileToWorld: (x: number, y: number) => THREE.Vector3,
  fx?: FxLayer,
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
  const rimGeo = new THREE.CircleGeometry(0.23, 12);
  rimGeo.rotateX(-Math.PI / 2);
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xefe6cf, transparent: true, opacity: 0.85 });
  disposables.push(rimGeo, rimMat);
  const rimMesh = new THREE.InstancedMesh(rimGeo, rimMat, FLOW.drop.maxDrops);
  rimMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rimMesh.frustumCulled = false;
  rimMesh.count = 0;
  rimMesh.renderOrder = 6;
  group.add(rimMesh);
  const dropGeo = new THREE.CircleGeometry(0.16, 12);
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
    // paper base disc so every machine reads as seated on the board
    const baseDisc = new THREE.Mesh(
      flat(new THREE.CircleGeometry(0.46, 18)),
      new THREE.MeshBasicMaterial({ color: 0xe8dfc6, transparent: true, opacity: 0.85 }),
    );
    baseDisc.position.y = 0.012;
    body.add(baseDisc);
    const rimDisc = new THREE.Mesh(
      flat(new THREE.RingGeometry(0.46, 0.5, 18)),
      new THREE.MeshBasicMaterial({ color: 0x4a443c, transparent: true, opacity: 0.55 }),
    );
    rimDisc.position.y = 0.014;
    body.add(rimDisc);
    disposables.push(bodyMat, hueMat, baseDisc.material as THREE.Material, rimDisc.material as THREE.Material);
    const rig: MachineRig = {
      body,
      bx: p.x,
      by: p.y,
      bz: p.z,
      phase: Math.random() * Math.PI * 2,
      spin: Math.random() * Math.PI * 2,
      barY: mv.open ? 0.24 : 0.1,
      smokeT: 0.3 + Math.random() * 0.6,
      bornAt: performance.now() / 1000,
    };

    switch (mv.kind) {
      case MachineKind.Kiln: {
        const dome = new THREE.Mesh(flat(new THREE.CylinderGeometry(0.28, 0.36, 0.32, 10)), bodyMat);
        dome.position.y = 0.16;
        body.add(dome);
        const ember = new THREE.Mesh(flat(new THREE.CircleGeometry(0.15, 10)), hueMat);
        ember.position.y = 0.335;
        body.add(ember);
        rig.emberMat = ember.material as THREE.MeshBasicMaterial;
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
        rig.bob = crystal;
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
        rig.spinner = fork;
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
        rig.lensMat = lens.material as THREE.MeshBasicMaterial;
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
        rig.bob = dew;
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
  const s3 = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  /** Previous render-frame positions for squash & stretch. */
  const prevXY = new Float32Array(FLOW.drop.maxDrops * 2);
  const prevValid = new Uint8Array(FLOW.drop.maxDrops);
  let havePrevSnapshot = false;

  /** Ease-out-back overshoot for the machine spawn pop. */
  const easeOutBack = (k: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const x = k - 1;
    return 1 + c3 * x * x * x + c1 * x * x;
  };

  return {
    group,
    update(snapshot: FlowSnapshot, alpha: number, dropXY: Float32Array, dtMs = 16.7): void {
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

      const dt = Math.min(0.1, Math.max(0.0001, dtMs / 1000));
      const now = performance.now() / 1000;

      // --- drops (client-interpolated positions + squash & stretch) --------
      const n = Math.min(snapshot.dropCount, dropXY.length / 2);
      dropMesh.count = n;
      rimMesh.count = n;
      for (let i = 0; i < n; i++) {
        const x = dropXY[i * 2] - world.width / 2 + 0.5;
        const z = dropXY[i * 2 + 1] - world.height / 2 + 0.5;
        // Speed estimate from the previous render frame stretches the drop
        // along its travel direction; idle drops relax back to round.
        let stretch = 1;
        let yaw = 0;
        if (havePrevSnapshot && prevValid[i] === 1) {
          const dx = x - prevXY[i * 2];
          const dz = z - prevXY[i * 2 + 1];
          const dist = Math.hypot(dx, dz);
          if (dist > 0.004) {
            const speed = Math.min(7, dist / dt); // world units / s
            stretch = Math.min(1.75, 1 + speed * 0.13);
            yaw = -Math.atan2(dz, dx);
          }
        }
        prevXY[i * 2] = x;
        prevXY[i * 2 + 1] = z;
        prevValid[i] = 1;
        const bob = Math.sin(now * 6.5 + i * 1.7) * 0.014;
        q.setFromAxisAngle(upAxis, yaw);
        s3.set(stretch, 1, 1 / stretch);
        m4.compose(v3.set(x, 0.1 + bob, z), q, s3);
        dropMesh.setMatrixAt(i, m4);
        q.setFromAxisAngle(upAxis, yaw);
        s3.set(1 + (stretch - 1) * 0.4, 1, 1 / (1 + (stretch - 1) * 0.4));
        m4.compose(v3.set(x, 0.1 + bob * 0.5, z), q, s3);
        rimMesh.setMatrixAt(i, m4);
        dropColor.setHex(substanceColor(snapshot.dropSub[i]));
        dropMesh.setColorAt(i, dropColor);
      }
      for (let i = n; i < prevValid.length; i++) prevValid[i] = 0;
      havePrevSnapshot = true;
      dropMesh.instanceMatrix.needsUpdate = true;
      rimMesh.instanceMatrix.needsUpdate = true;
      if (dropMesh.instanceColor) dropMesh.instanceColor.needsUpdate = true;

      // --- machine dynamics --------------------------------------------------
      for (const mv of snapshot.machines) {
        const rig = rigs.get(mv.eid);
        if (!rig) continue;

        // spawn pop (scale overshoot on placement / rebuild)
        const age = now - rig.bornAt;
        if (age < 0.42) {
          rig.body.scale.setScalar(Math.max(0.15, easeOutBack(Math.min(1, age / 0.42))));
        } else if (rig.body.scale.x !== 1) {
          rig.body.scale.setScalar(1);
        }

        // stall shake
        if (mv.stall === 1) {
          rig.body.position.set(
            rig.bx + Math.sin(now * 43 + rig.phase) * 0.017,
            rig.by,
            rig.bz + Math.cos(now * 37 + rig.phase) * 0.012,
          );
        } else if (rig.body.position.x !== rig.bx || rig.body.position.z !== rig.bz) {
          rig.body.position.set(rig.bx, rig.by, rig.bz);
        }

        if (rig.spinner) {
          if (mv.kind === MachineKind.Grinder) {
            // Roll faster the fuller its buffers are.
            const activity = Math.min(1, (mv.waterBuf + mv.pigBuf) * 0.45);
            rig.spin += dt * (0.7 + 8.5 * activity);
            rig.spinner.rotation.y = rig.spin;
            rig.spinner.rotation.z = Math.sin(now * 10 + rig.phase) * 0.05 * activity;
          } else if (mv.kind === MachineKind.Quarry) {
            rig.spin += dt * 1.5;
            rig.spinner.rotation.y = rig.spin;
          } else if (mv.kind === MachineKind.Splitter) {
            rig.spinner.rotation.y = Math.sin(now * 1.7 + rig.phase) * 0.55;
          } else {
            rig.spinner.rotation.y = now * 1.6;
          }
        }
        if (rig.bob) {
          rig.bob.position.y =
            mv.kind === MachineKind.Quarry
              ? 0.34 + Math.sin(now * 2.1 + rig.phase) * 0.05
              : 0.16 + Math.sin(now * 2.4 + rig.phase) * 0.035;
        }
        if (rig.sluiceBar) {
          const want = mv.open ? 0.24 : 0.1;
          rig.barY += (want - rig.barY) * Math.min(1, dt * 12);
          rig.sluiceBar.position.y = rig.barY;
        }
        if (rig.fill) {
          const s = Math.max(0.12, mv.fill) * (1 + 0.045 * Math.sin(now * 3.3 + rig.phase));
          rig.fill.scale.set(s, 1, s);
        }
        if (rig.emberMat) {
          rig.emberMat.opacity = 0.72 + 0.28 * Math.sin(now * 9 + rig.phase);
          rig.smokeT -= dt;
          if (rig.smokeT <= 0 && fx) {
            rig.smokeT = 0.75 + Math.random() * 0.55;
            fx.puff(rig.bx + (Math.random() - 0.5) * 0.16, rig.bz + (Math.random() - 0.5) * 0.16, 0x56514b, 0.6);
          }
        }
        if (rig.lensMat) {
          rig.lensMat.transparent = true;
          rig.lensMat.opacity = 0.62 + 0.38 * Math.sin(now * 2.6 + rig.phase) * 0.5 + 0.19;
        }
        if (rig.chargeGlow) {
          const mat = rig.chargeGlow.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.1 + 0.16 * (mv.charge / mv.chargeCap) + 0.05 * Math.sin(now * 4 + rig.phase);
        }
        if (rig.stallRing) {
          (rig.stallRing as THREE.Mesh).rotation.z += dt * 0.7;
          const mat = (rig.stallRing as THREE.Mesh).material as THREE.MeshBasicMaterial;
          const wantStall = mv.stall === 1;
          if (wantStall) {
            mat.color.setHex(0xa04030);
            mat.transparent = true;
            mat.opacity = 0.55 + 0.45 * Math.abs(Math.sin(now * 6.5));
          } else {
            mat.color.setHex(HUE_COLORS[mv.hue] ?? 0x333333);
            mat.opacity = 1;
          }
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
