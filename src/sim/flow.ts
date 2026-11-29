/**
 * The flow economy (GDD §7, Session 2): one substance — ink — flowing
 * through channels the player paints onto the Paper.
 *
 * Model summary
 *   - Channels are directed tiles laid by dragging; drops traverse one tile
 *     at a time (4 tiles/s, +25% downhill; uphill edges need the Session-4
 *     Pump card and are rejected for now — GDD §7.7).
 *   - Plain channel tiles admit a new drop at most every 1/3 s (1/6 s with
 *     the Conduit upgrade) — the 3/6 drops-per-second line capacity.
 *   - Machines sitting on a tile intercept drops as they try to ENTER it:
 *     Vats absorb ink (40 per hue) and pass everything else, Grinders pair
 *     one water with one pigment, Seats sip their own hue and exhale the
 *     next, Sluices block when closed, Splitters round-robin their outputs,
 *     Filters pass one hue straight and divert the rest sideways.
 *   - Rejected entry = back-pressure: the drop waits at the end of the tile
 *     it came from, producers on that tile stall, nothing ever spills unless
 *     something is damaged (GDD §7.2).
 *   - Damaged tiles leak into Puddles that act as lures until patched
 *     (GDD §7.2); Dew Lures are the deliberate version.
 *
 * Determinism: no wall clocks, no Math.random; player actions arrive as
 * commands applied at tick boundaries; iteration is dense creation order;
 * floats live in Float32Array (bit-reproducible); snapshots hash with FNV.
 */

import { addComponent, addEntity, removeEntity } from 'bitecs';
import { FLOW } from '../content';
import { hashBytes, hashScalars } from './hash';
import {
  Drop,
  EntityList,
  Machine,
  MachineKind,
  Puddle,
  PuddleKind,
  createEcsWorld,
  type EcsWorld,
} from './ecs';
import { isInk, inkHue, inkOfPigment, pigmentOfHue, Substance } from './substances';
import { Terrain, type World } from './world';

/** Fixed neighbor order: E, S, W, N (clockwise on screen). */
export const DIR_DX = [1, 0, -1, 0] as const;
export const DIR_DY = [0, 1, 0, -1] as const;
const NO_DIR = 255;

/** Convert a seconds interval to whole sim ticks (30 Hz); exact in f32. */
function intervalTicks(seconds: number): number {
  return Math.round(seconds * 30);
}

export type Tile = { x: number; y: number };

export type Command =
  | { type: 'lay'; path: Tile[] }
  | { type: 'place'; kind: keyof typeof MachineKind; tile: Tile; dir?: number; hue?: number }
  | { type: 'erase'; tile: Tile }
  | { type: 'conduit'; tile: Tile }
  | { type: 'toggle'; tile: Tile }
  | { type: 'rotate'; tile: Tile }
  | { type: 'patch'; tile: Tile }
  | { type: 'damage'; tile: Tile }
  /** Dev/demo only: top up the Inkstone Vat. Never used by production play. */
  | { type: 'grant'; amount: number };

export const EvCode = {
  Built: 0,
  Channel: 1,
  Conduit: 2,
  Erased: 3,
  Toggled: 4,
  Rotated: 5,
  Patched: 6,
  Leaked: 7,
  Ash: 8,
  VatLost: 9,
  Rejected: 10,
  Sipped: 11,
  Ground: 12,
  VatFull: 13,
  Exhausted: 14,
} as const;

export const RejectReason = {
  Cost: 1,
  Terrain: 2,
  Uphill: 3,
  Adjacency: 4,
  Occupied: 5,
  Puddle: 6,
  Placement: 7,
  WrongKind: 8,
  Nothing: 9,
} as const;

export interface FlowEvent {
  t: number;
  i: number;
  v: number;
}

export interface MachineView {
  eid: number;
  kind: number;
  tile: number;
  dir: number;
  hue: number;
  open: number;
  stall: number;
  charge: number;
  chargeCap: number;
  fill: number;
  waterBuf: number;
  pigBuf: number;
  harmony: number;
  cycle: number;
  poolLeft: number;
}

export interface FlowSnapshot {
  tick: number;
  simTime: number;
  structureRev: number;
  terrainRev: number;
  dropCount: number;
  /** Interleaved [x, y] tile-space positions. */
  dropXY: Float32Array;
  dropSub: Uint8Array;
  machines: MachineView[];
  puddles: Array<{ tile: number; r: number; kind: number }>;
  /** Total ink stock per hue (ElementHue index) across all Vats. */
  stock: number[];
  waiting: number;
  stalls: number;
  tickMs: number;
  events: FlowEvent[];
  /**
   * Channel state, present only when structureRev changed since the previous
   * snapshot (large arrays — shipped on structural change, cached elsewhere).
   */
  chan: Uint8Array | null;
  chanDir: Uint8Array | null;
}

const MACHINE_COST: Record<number, number> = {
  [MachineKind.Kiln]: FLOW.machines.kiln.cost,
  [MachineKind.Quarry]: FLOW.machines.quarry.cost,
  [MachineKind.Grinder]: FLOW.machines.grinder.cost,
  [MachineKind.Vat]: FLOW.machines.vat.cost,
  [MachineKind.Splitter]: FLOW.machines.splitter.cost,
  [MachineKind.Filter]: FLOW.machines.filter.cost,
  [MachineKind.Sluice]: FLOW.machines.sluice.cost,
  [MachineKind.DewLure]: FLOW.machines.dewLure.cost,
  [MachineKind.Seat]: FLOW.machines.seat.cost,
  [MachineKind.InkstoneVat]: 0,
};

export class FlowSim {
  readonly world: World;
  readonly seed: number;
  readonly ecs: EcsWorld;

  // --- channel network (per tile) -------------------------------------------
  /** 0 = none, 1 = channel, 2 = conduit (GDD §7.2). */
  readonly chan: Uint8Array;
  /** Primary out direction 0..3, 255 unset. */
  readonly chanDir: Uint8Array;
  /** Sim time of the last admitted entry (capacity gate, GDD §7.2). */
  readonly lastAdmit: Float32Array;
  /** Machine eid + 1, 0 = none. */
  readonly machAt: Int32Array;
  /** Grove/vein tile claimed by a kiln/quarry eid + 1. */
  readonly claimedBy: Int32Array;
  /** Puddle dense index + 1. */
  readonly puddleAt: Int32Array;
  /** Waiting (queued) drops per tile — O(1) stall checks. */
  readonly waitingCount: Int32Array;
  /** Spring production timers (per spring tile, creation order below). */
  readonly springTimer: Float32Array;

  readonly springTiles: Int32Array;
  readonly inkstoneTile: number;

  // --- entities --------------------------------------------------------------
  readonly drops = new EntityList(FLOW.drop.maxDrops);
  readonly machines = new EntityList(256);
  readonly puddles = new EntityList(64);
  /** Vat eids in creation order (Inkstone first) for deterministic spending. */
  readonly vatOrder: number[] = [];

  tick = 0;
  simTime = 0;
  structureRev = 1;
  terrainRev = 1;
  stalls = 0;
  produced = 0;
  consumed = 0;
  tickMsEma = 0;

  private readonly events: FlowEvent[] = [];
  private readonly inkstoneVat: number;
  private trickleTicks = 0;
  private snapRev = -1;

  constructor(world: World, seed: number) {
    this.world = world;
    this.seed = seed;
    this.ecs = createEcsWorld(1024);
    const n = world.tiles;
    this.chan = new Uint8Array(n);
    this.chanDir = new Uint8Array(n).fill(NO_DIR);
    this.lastAdmit = new Float32Array(n).fill(-1e9);
    this.machAt = new Int32Array(n).fill(-1);
    this.claimedBy = new Int32Array(n).fill(-1);
    this.puddleAt = new Int32Array(n).fill(-1);
    this.waitingCount = new Int32Array(n);

    // Springs in tile order (deterministic producer scan).
    const springs: number[] = [];
    let inkstone = -1;
    for (let i = 0; i < n; i++) {
      if (world.terrain[i] === Terrain.Spring) springs.push(i);
      else if (world.terrain[i] === Terrain.Inkstone) inkstone = i;
    }
    if (inkstone < 0) throw new Error('FlowSim: Panel has no Inkstone');
    this.springTiles = new Int32Array(springs);
    this.springTimer = new Float32Array(springs.length);
    this.inkstoneTile = inkstone;

    // The free starter Vat: 40 Black + a spring trickle (GDD §7.4).
    this.inkstoneVat = this.createMachine(MachineKind.InkstoneVat, inkstone, NO_DIR, 0);
    this.setVatStock(this.inkstoneVat, 0, FLOW.machines.vat.capacityPerHue);
  }

  // ------------------------------------------------------------------ helpers

  idx(x: number, y: number): number {
    return this.world.idx(x, y);
  }

  inBounds(x: number, y: number): boolean {
    return this.world.inBounds(x, y);
  }

  machineAt(t: number): number {
    return this.machAt[t];
  }

  channelTier(t: number): number {
    return this.chan[t];
  }

  private gateInterval(t: number): number {
    // Capacity gate only applies to plain channel tiles; machine tiles admit
    // through their own logic (GDD §7.2: consumers "take what they want").
    if (this.machAt[t] !== -1) return 0;
    const cap = this.chan[t] === 2
      ? FLOW.channel.conduitCapacityPerSecond
      : FLOW.channel.capacityPerSecond;
    return 1 / cap;
  }

  private event(t: number, i: number, v = 0): void {
    if (this.events.length < 64) this.events.push({ t, i, v });
  }

  // ------------------------------------------------------------------- stocks

  private vatStockOf(eid: number, hue: number): number {
    switch (hue) {
      case 0:
        return Machine.stock0[eid];
      case 1:
        return Machine.stock1[eid];
      case 2:
        return Machine.stock2[eid];
      case 3:
        return Machine.stock3[eid];
      default:
        return Machine.stock4[eid];
    }
  }

  private setVatStock(eid: number, hue: number, v: number): void {
    switch (hue) {
      case 0:
        Machine.stock0[eid] = v;
        break;
      case 1:
        Machine.stock1[eid] = v;
        break;
      case 2:
        Machine.stock2[eid] = v;
        break;
      case 3:
        Machine.stock3[eid] = v;
        break;
      default:
        Machine.stock4[eid] = v;
    }
  }

  private addVatStock(eid: number, hue: number, delta: number): void {
    this.setVatStock(eid, hue, this.vatStockOf(eid, hue) + delta);
  }

  /** Total ink stock per hue across every Vat (GDD §7.4). */
  totalStock(): number[] {
    const out = [0, 0, 0, 0, 0];
    for (const eid of this.vatOrder) {
      for (let h = 0; h < 5; h++) out[h] += this.vatStockOf(eid, h);
    }
    return out;
  }

  /** Spend `n` Black from Vat stock, Inkstone-first; false if short. */
  spendBlack(n: number): boolean {
    if (n <= 0) return true;
    if (this.totalStock()[0] < n) return false;
    let left = n;
    for (const eid of this.vatOrder) {
      if (left <= 0) break;
      const take = Math.min(left, Machine.stock0[eid]);
      if (take > 0) {
        Machine.stock0[eid] -= take;
        left -= take;
      }
    }
    return true;
  }

  // -------------------------------------------------------------------- drops

  /** Spawn a drop on `tile`; false when the drop budget is exhausted. */
  spawnDrop(tile: number, sub: number, prog = 0): boolean {
    if (this.drops.full) return false;
    const eid = addEntity(this.ecs);
    addComponent(this.ecs, Drop, eid);
    Drop.tile[eid] = tile;
    Drop.prog[eid] = prog;
    Drop.spd[eid] = FLOW.drop.speed;
    Drop.sub[eid] = sub;
    Drop.st[eid] = 0;
    this.drops.push(eid);
    this.produced++;
    return true;
  }

  /** Effects already applied by the interceptor; swept after movement. */
  private killDrop(eid: number): void {
    Drop.st[eid] = 2;
  }

  private setWaiting(eid: number, tile: number, waiting: boolean): void {
    const was = Drop.st[eid] === 1;
    Drop.st[eid] = waiting ? 1 : 0;
    if (waiting && !was) this.waitingCount[tile]++;
  }

  // ----------------------------------------------------------- entry pipeline

  /**
   * Try to move drop `eid` from `fromTile` into `toTile`. Returns
   * 'entered' | 'queued' | 'gone' (absorbed by an interceptor).
   */
  private tryEnter(
    eid: number,
    fromTile: number,
    toTile: number,
    leftover: number,
    depth: number,
  ): 'entered' | 'queued' | 'gone' {
    if (depth > 4) return 'queued';
    const { world } = this;
    const x = toTile % world.width;
    const y = (toTile / world.width) | 0;
    if (!world.inBounds(x, y)) return 'queued';
    // Only channel tiles and machine tiles accept flow.
    if (this.chan[toTile] === 0 && this.machAt[toTile] === -1) return 'queued';
    if (this.puddleAt[toTile] !== -1) return 'queued';

    const sub = Drop.sub[eid];
    const mach = this.machAt[toTile];

    if (mach !== -1) {
      const kind = Machine.kind[mach];
      switch (kind) {
        case MachineKind.Vat:
        case MachineKind.InkstoneVat: {
          if (isInk(sub)) {
            const hue = inkHue(sub);
            if (this.vatStockOf(mach, hue) < FLOW.machines.vat.capacityPerHue) {
              this.addVatStock(mach, hue, 1);
              this.consumed++;
              this.event(EvCode.Ground, toTile, sub);
              this.killDrop(eid);
              return 'gone';
            }
            this.event(EvCode.VatFull, toTile, hue);
            return 'queued';
          }
          // Water and pigments pass through vats untouched (GDD §7.2).
          break;
        }
        case MachineKind.Grinder: {
          if (sub === Substance.Water) {
            if (Machine.waterBuf[mach] < FLOW.machines.grinder.bufferCap) {
              Machine.waterBuf[mach]++;
              this.killDrop(eid);
              return 'gone';
            }
            break; // buffer full: water passes through (take what it wants)
          }
          if (sub >= Substance.PigSoot) {
            const bufHue = Machine.pigSub[mach];
            const empty = Machine.pigBuf[mach] === 0;
            if (Machine.pigBuf[mach] < FLOW.machines.grinder.bufferCap && (empty || bufHue === sub)) {
              if (empty) Machine.pigSub[mach] = sub;
              Machine.pigBuf[mach]++;
              this.killDrop(eid);
              return 'gone';
            }
            break; // different pigment in the pair: passes through
          }
          break; // ink passes through a grinder
        }
        case MachineKind.Seat: {
          if (
            isInk(sub) &&
            inkHue(sub) === Machine.hue[mach] &&
            Machine.charge[mach] < FLOW.machines.seat.chargeCap &&
            this.simTime - Machine.lastSip[mach] >= FLOW.machines.seat.sipInterval
          ) {
            Machine.charge[mach] = Math.min(
              FLOW.machines.seat.chargeCap,
              Machine.charge[mach] + FLOW.machines.seat.sipCharge,
            );
            Machine.shiftAcc[mach] += Machine.shiftPer[mach];
            Machine.lastSip[mach] = this.simTime;
            this.event(EvCode.Sipped, toTile, Machine.hue[mach]);
            this.killDrop(eid);
            return 'gone';
          }
          break; // other hues pass untouched (GDD §7.3)
        }
        case MachineKind.Sluice: {
          if (!Machine.open[mach]) return 'queued';
          break;
        }
        case MachineKind.Splitter: {
          // Even split across connected outputs (no sliders) — round-robin
          // over valid neighbors in fixed order, excluding the entry side.
          const outs = this.splitterOutputs(mach, fromTile);
          if (outs.length === 0) return 'queued';
          const start = Machine.rr[mach] % outs.length;
          for (let k = 0; k < outs.length; k++) {
            const cand = outs[(start + k) % outs.length];
            const res = this.tryEnter(eid, toTile, cand, leftover, depth + 1);
            if (res === 'entered' || res === 'gone') {
              Machine.rr[mach] = (start + k + 1) % outs.length;
              return res;
            }
          }
          return 'queued';
        }
        case MachineKind.Filter: {
          // Pass-hue goes straight; the rest diverts sideways (GDD §7.2).
          const wantStraight = isInk(sub) && inkHue(sub) === Machine.hue[mach];
          const primary = wantStraight ? Machine.dir[mach] : Machine.sideDir[mach];
          const fallback = wantStraight ? Machine.sideDir[mach] : Machine.dir[mach];
          for (const d of [primary, fallback]) {
            if (d === NO_DIR) continue;
            const nx = x + DIR_DX[d];
            const ny = y + DIR_DY[d];
            if (!world.inBounds(nx, ny)) continue;
            const nt = world.idx(nx, ny);
            if (this.chan[nt] === 0 && this.machAt[nt] === -1) continue;
            const res = this.tryEnter(eid, toTile, nt, leftover, depth + 1);
            if (res !== 'queued') return res;
          }
          return 'queued';
        }
        default:
          break; // kiln/quarry: sources, never intercept
      }
    }

    // Plain entry (no machine, or a pass-through machine).
    const gate = this.gateInterval(toTile);
    if (gate > 0 && this.simTime - this.lastAdmit[toTile] < gate) return 'queued';
    this.lastAdmit[toTile] = this.simTime;
    const prev = fromTile;
    Drop.tile[eid] = toTile;
    Drop.prog[eid] = Math.max(0, leftover);
    Drop.st[eid] = 0;
    // Slope bonus applies to the tile being entered (GDD §7.7).
    Drop.spd[eid] =
      this.world.elevation[toTile] < this.world.elevation[prev]
        ? FLOW.drop.speed * FLOW.channel.downhillSpeedMul
        : FLOW.drop.speed;
    return 'entered';
  }

  /** Splitter outputs: neighbor tiles with channel or machine, fixed order. */
  private splitterOutputs(mach: number, excludeTile: number): number[] {
    const t = Machine.tile[mach];
    const x = t % this.world.width;
    const y = (t / this.world.width) | 0;
    const outs: number[] = [];
    for (let d = 0; d < 4; d++) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (!this.world.inBounds(nx, ny)) continue;
      const nt = this.world.idx(nx, ny);
      if (nt === excludeTile) continue;
      if (this.chan[nt] > 0 || this.machAt[nt] !== -1) outs.push(nt);
    }
    return outs;
  }

  /** Exit direction of a tile for a given substance (machines may divert). */
  private exitDir(tile: number, sub: number): number {
    const mach = this.machAt[tile];
    if (mach !== -1 && Machine.kind[mach] === MachineKind.Filter) {
      const straight = isInk(sub) && inkHue(sub) === Machine.hue[mach];
      return straight ? Machine.dir[mach] : Machine.sideDir[mach];
    }
    if (mach !== -1 && Machine.kind[mach] === MachineKind.Splitter) {
      // A drop that somehow sits on a splitter exits by its primary output.
      const outs = this.splitterOutputs(mach, -1);
      return outs.length > 0 ? outs[Machine.rr[mach] % outs.length] : NO_DIR;
    }
    return this.chanDir[tile];
  }

  // ------------------------------------------------------------------ systems

  /** One fixed 30 Hz tick: commands → producers → movement → puddles. */
  step(): void {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const dt = 1 / 30;
    this.simTime = this.tick / 30;

    this.producers(dt);
    this.movement(dt);
    this.puddleGrowth(dt);
    this.trickle(dt);

    // Sweep dead drops, preserving creation order of survivors.
    let i = 0;
    while (i < this.drops.count) {
      const eid = this.drops.ids[i];
      if (Drop.st[eid] === 2) {
        this.drops.removeAt(i);
        removeEntity(this.ecs, eid);
      } else {
        i++;
      }
    }

    this.tick++;
    const t1 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (t1 > t0) {
      const ms = t1 - t0;
      this.tickMsEma = this.tickMsEma === 0 ? ms : this.tickMsEma * 0.9 + ms * 0.1;
    }
  }

  private producers(_dt: number): void {
    // Producer timers count integer ticks (f32-exact — no accumulation drift).
    const springTicks = intervalTicks(FLOW.springs.emitInterval);
    // Spring tiles with a laid channel trickle water (GDD §7.1).
    for (let s = 0; s < this.springTiles.length; s++) {
      const t = this.springTiles[s];
      if (this.chan[t] === 0 || this.chanDir[t] === NO_DIR) continue;
      this.springTimer[s] += 1;
      if (this.springTimer[s] >= springTicks) {
        if (this.waitingCount[t] === 0 && this.spawnDrop(t, Substance.Water)) {
          this.springTimer[s] -= springTicks;
        } else {
          this.stalls++;
        }
      }
    }

    for (let m = 0; m < this.machines.count; m++) {
      const eid = this.machines.ids[m];
      const kind = Machine.kind[eid];
      const tile = Machine.tile[eid];
      switch (kind) {
        case MachineKind.Kiln: {
          Machine.timer[eid] += 1;
          if (Machine.timer[eid] < intervalTicks(FLOW.machines.kiln.emitInterval)) break;
          if (Machine.claim[eid] === -1) {
            this.kilnClaimNext(eid);
            if (Machine.claim[eid] === -1) break; // groves exhausted nearby
          }
          if (Machine.claimLeft[eid] <= 0) {
            this.kilnClaimNext(eid);
            break;
          }
          if (this.waitingCount[tile] > 0) {
            // Back-pressure: hold the burn, count the stall (GDD §7.2).
            Machine.stall[eid] = 1;
            this.stalls++;
            break;
          }
          if (this.spawnDrop(tile, Substance.PigSoot)) {
            Machine.timer[eid] -= intervalTicks(FLOW.machines.kiln.emitInterval);
            Machine.claimLeft[eid]--;
            Machine.stall[eid] = 0;
            if (Machine.claimLeft[eid] <= 0) this.kilnTileBurned(eid);
          } else {
            Machine.stall[eid] = 1;
            this.stalls++;
          }
          break;
        }
        case MachineKind.Quarry: {
          Machine.timer[eid] += 1;
          if (Machine.timer[eid] < intervalTicks(FLOW.machines.quarry.emitInterval)) break;
          if (Machine.poolLeft[eid] <= 0) {
            if (Machine.stall[eid] !== 2) {
              Machine.stall[eid] = 2; // 2 = exhausted idles (no stall spam)
              this.event(EvCode.Exhausted, tile, 1);
            }
            break;
          }
          if (
            this.waitingCount[tile] > 0 ||
            !this.spawnDrop(tile, pigmentOfHue(Machine.hue[eid]))
          ) {
            Machine.stall[eid] = 1;
            this.stalls++;
            break;
          }
          Machine.timer[eid] -= intervalTicks(FLOW.machines.quarry.emitInterval);
          Machine.poolLeft[eid]--;
          Machine.stall[eid] = 0;
          this.quarryDrain(eid);
          break;
        }
        case MachineKind.Grinder: {
          Machine.timer[eid] += 1;
          const grindTicks = intervalTicks(FLOW.machines.grinder.grindTime);
          if (Machine.timer[eid] > grindTicks) {
            Machine.timer[eid] = grindTicks;
          }
          if (Machine.timer[eid] < grindTicks) break;
          if (Machine.waterBuf[eid] <= 0 || Machine.pigBuf[eid] <= 0) break;
          if (this.waitingCount[tile] > 0) {
            Machine.stall[eid] = 1;
            this.stalls++;
            break;
          }
          if (this.spawnDrop(tile, inkOfPigment(Machine.pigSub[eid]))) {
            Machine.waterBuf[eid]--;
            Machine.pigBuf[eid]--;
            Machine.timer[eid] -= grindTicks;
            Machine.stall[eid] = 0;
            this.event(EvCode.Ground, tile, Machine.pigSub[eid]);
          } else {
            Machine.stall[eid] = 1;
            this.stalls++;
          }
          break;
        }
        case MachineKind.Seat: {
          // Shift: exhale the next hue downstream once a full drop accrues.
          while (Machine.shiftAcc[eid] >= 1) {
            if (this.waitingCount[tile] > 0) {
              Machine.stall[eid] = 1;
              this.stalls++;
              break;
            }
            const nextHue = (Machine.hue[eid] + 1) % 5;
            if (!this.spawnDrop(tile, nextHue + 1)) {
              Machine.stall[eid] = 1;
              this.stalls++;
              break;
            }
            Machine.shiftAcc[eid] -= 1;
            Machine.stall[eid] = 0;
          }
          break;
        }
        default:
          break;
      }
    }
  }

  /** Kiln claims the nearest unclaimed grove tile within its radius. */
  private kilnClaimNext(eid: number): void {
    const t = Machine.tile[eid];
    const x = t % this.world.width;
    const y = (t / this.world.width) | 0;
    const R = FLOW.machines.kiln.claimRadius;
    let best = -1;
    let bestD = Infinity;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (!this.world.inBounds(nx, ny)) continue;
        const nt = this.world.idx(nx, ny);
        if (this.world.terrain[nt] !== Terrain.Grove) continue;
        if (this.claimedBy[nt] !== -1) continue;
        const d = Math.abs(dx) + Math.abs(dy);
        if (d < bestD || (d === bestD && nt < best)) {
          bestD = d;
          best = nt;
        }
      }
    }
    if (best === -1) {
      Machine.claim[eid] = -1;
      Machine.claimLeft[eid] = 0;
      return;
    }
    this.claimedBy[best] = eid + 1;
    Machine.claim[eid] = best;
    Machine.claimLeft[eid] = FLOW.machines.kiln.tileYield;
  }

  /** A fully burned grove tile turns to ash (paper) — GDD §7.1. */
  private kilnTileBurned(eid: number): void {
    const t = Machine.claim[eid];
    if (t >= 0) {
      this.world.terrain[t] = Terrain.Paper;
      this.claimedBy[t] = -1;
      this.terrainRev++;
      this.event(EvCode.Ash, t, 0);
    }
    Machine.claim[eid] = -1;
    Machine.claimLeft[eid] = 0;
    this.kilnClaimNext(eid);
  }

  /** Quarry drains its vein pool tile-by-tile, nearest first. */
  private quarryDrain(eid: number): void {
    const t = Machine.tile[eid];
    const x = t % this.world.width;
    const y = (t / this.world.width) | 0;
    // Decrement the nearest vein tile with remaining amount (deterministic).
    let best = -1;
    let bestD = Infinity;
    const hue = Machine.hue[eid];
    const w = this.world.width;
    for (let i = 0; i < this.world.tiles; i++) {
      if (this.world.terrain[i] !== Terrain.Vein) continue;
      if (this.world.veinHue[i] !== hue) continue;
      if (this.world.veinAmount[i] <= 0) continue;
      const vx = i % w;
      const vy = (i / w) | 0;
      const d = Math.abs(vx - x) + Math.abs(vy - y);
      if (d < bestD || (d === bestD && i < best)) {
        bestD = d;
        best = i;
      }
    }
    if (best === -1) {
      Machine.poolLeft[eid] = 0;
      return;
    }
    this.world.veinAmount[best]--;
    // Vein pool includes the tile under the quarry claim marker.
    if (this.claimedBy[best] === -1) this.claimedBy[best] = eid + 1;
    if (this.world.veinAmount[best] === 0) {
      this.claimedBy[best] = -1;
      this.terrainRev++;
    }
  }

  private movement(dt: number): void {
    const count = this.drops.count;
    for (let i = 0; i < count; i++) {
      const eid = this.drops.ids[i];
      const st = Drop.st[eid];
      if (st === 2) continue;
      if (st === 1) {
        // Waiting at the tile end: retry entry (back-pressure queue).
        this.retryWaiting(eid);
        continue;
      }
      const prog = Drop.prog[eid] + Drop.spd[eid] * dt;
      if (prog < 1) {
        Drop.prog[eid] = prog;
        continue;
      }
      // Arrived at the tile end: resolve exit and try to enter the next tile.
      // The overshoot carries into the next tile so no motion is lost.
      const leftover = prog - 1;
      Drop.prog[eid] = 1;
      const tile = Drop.tile[eid];
      const d = this.exitDir(tile, Drop.sub[eid]);
      if (d === NO_DIR) {
        this.setWaiting(eid, tile, true);
        continue;
      }
      const x = tile % this.world.width;
      const y = (tile / this.world.width) | 0;
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (!this.world.inBounds(nx, ny)) {
        this.setWaiting(eid, tile, true);
        continue;
      }
      const res = this.tryEnter(eid, tile, this.world.idx(nx, ny), leftover, 0);
      if (res === 'queued') {
        // Back-pressure: the drop queues at this tile's end (GDD §7.2).
        this.setWaiting(eid, tile, true);
      }
    }
  }

  private retryWaiting(eid: number): void {
    const tile = Drop.tile[eid];
    const d = this.exitDir(tile, Drop.sub[eid]);
    if (d === NO_DIR) return;
    const x = tile % this.world.width;
    const y = (tile / this.world.width) | 0;
    const nx = x + DIR_DX[d];
    const ny = y + DIR_DY[d];
    if (!this.world.inBounds(nx, ny)) return;
    const res = this.tryEnter(eid, tile, this.world.idx(nx, ny), 0, 0);
    if (res === 'entered' || res === 'gone') {
      // left the waiting queue on this tile
      this.waitingCount[tile]--;
    }
  }

  private puddleGrowth(dt: number): void {
    for (let p = 0; p < this.puddles.count; p++) {
      const eid = this.puddles.ids[p];
      if (Puddle.kind[eid] !== PuddleKind.Leak) continue;
      if (Puddle.r[eid] < FLOW.puddle.maxRadius) {
        Puddle.r[eid] = Math.min(FLOW.puddle.maxRadius, Puddle.r[eid] + FLOW.puddle.growthPerSecond * dt);
      }
    }
  }

  /** The Inkstone's free spring trickle: 1 Black straight into stock. */
  private trickle(_dt: number): void {
    const every = intervalTicks(FLOW.inkstone.trickleInterval);
    this.trickleTicks++;
    if (this.trickleTicks >= every) {
      this.trickleTicks -= every;
      const hue = 0; // Black
      if (this.vatStockOf(this.inkstoneVat, hue) < FLOW.machines.vat.capacityPerHue) {
        this.addVatStock(this.inkstoneVat, hue, 1);
      }
    }
  }

  // -------------------------------------------------------------- Seat wiring

  /** Recompute Harmony / Perfect Cycle for every seat (GDD §7.3). */
  recomputeSeats(): void {
    const seatList: number[] = [];
    for (let m = 0; m < this.machines.count; m++) {
      const eid = this.machines.ids[m];
      if (Machine.kind[eid] === MachineKind.Seat) seatList.push(eid);
    }
    const hueOf = (eid: number): number => Machine.hue[eid];
    const genNext = (hue: number): number => (hue + 1) % 5;

    // Follow each seat downstream (plain channels + splitter primary) to the
    // next seat. Deterministic: fixed neighbor order, entry tile excluded.
    const nextSeat = new Map<number, number>();
    for (const eid of seatList) {
      const start = Machine.tile[eid];
      let cur = start;
      let from = -1;
      let steps = 0;
      let found = -1;
      while (steps++ < 64) {
        const d = this.walkDir(cur, from);
        if (d === NO_DIR) break;
        const x = cur % this.world.width;
        const y = (cur / this.world.width) | 0;
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (!this.world.inBounds(nx, ny)) break;
        const nt = this.world.idx(nx, ny);
        from = cur;
        cur = nt;
        const mach = this.machAt[nt];
        if (mach !== -1 && Machine.kind[mach] === MachineKind.Seat) {
          found = mach;
          break;
        }
        if (nt === start) break;
        if (mach !== -1) break; // other machines end the line walk
      }
      nextSeat.set(eid, found);
    }

    // Perfect Cycle: a closed chain of five seats in generation order.
    const inCycle = new Set<number>();
    for (const eid of seatList) {
      const path: number[] = [];
      let cur = eid;
      let ok = true;
      for (let s = 0; s < FLOW.machines.seat.cycleChainLength; s++) {
        path.push(cur);
        const nxt = nextSeat.get(cur) ?? -1;
        if (nxt === -1) {
          ok = false;
          break;
        }
        if (hueOf(nxt) !== genNext(hueOf(cur))) {
          ok = false;
          break;
        }
        cur = nxt;
      }
      if (ok && cur === eid) for (const e of path) inCycle.add(e);
    }

    for (const eid of seatList) {
      Machine.cycle[eid] = inCycle.has(eid) ? 1 : 0;
      Machine.harmony[eid] = 0;
      Machine.fireMul[eid] = 1;
      Machine.shiftPer[eid] = FLOW.machines.seat.shiftPerSip;
      if (inCycle.has(eid)) {
        Machine.fireMul[eid] = FLOW.machines.seat.cycleFireMul;
        Machine.shiftPer[eid] = FLOW.machines.seat.cycleShiftPerSip;
        continue;
      }
      // Harmony: ≥3 consecutive seats in generation order on one line.
      let down = 0;
      let cur = eid;
      while (true) {
        const nxt = nextSeat.get(cur) ?? -1;
        if (nxt === -1 || hueOf(nxt) !== genNext(hueOf(cur))) break;
        down++;
        cur = nxt;
        if (down > 8) break;
      }
      let up = 0;
      cur = eid;
      while (true) {
        let prev = -1;
        for (const [e, n] of nextSeat) {
          if (n === cur) {
            prev = e;
            break;
          }
        }
        if (prev === -1 || genNext(hueOf(prev)) !== hueOf(cur)) break;
        up++;
        cur = prev;
        if (up > 8) break;
      }
      if (1 + down + up >= 3) {
        Machine.harmony[eid] = 1;
        Machine.fireMul[eid] = FLOW.machines.seat.harmonyFireMul;
      }
    }
  }

  /** Deterministic downstream walk: dir first, then fixed neighbor order. */
  private walkDir(cur: number, from: number): number {
    const mach = this.machAt[cur];
    if (mach !== -1 && Machine.kind[mach] === MachineKind.Splitter) {
      const outs = this.splitterOutputs(mach, from);
      if (outs.length === 0) return NO_DIR;
      return this.dirTo(cur, outs[0]);
    }
    if (mach !== -1 && Machine.kind[mach] === MachineKind.Filter) {
      return Machine.dir[mach];
    }
    const d = this.chanDir[cur];
    if (d !== NO_DIR) {
      const nx = (cur % this.world.width) + DIR_DX[d];
      const ny = ((cur / this.world.width) | 0) + DIR_DY[d];
      if (this.world.inBounds(nx, ny) && this.world.idx(nx, ny) !== from) return d;
    }
    const x = cur % this.world.width;
    const y = (cur / this.world.width) | 0;
    for (let dd = 0; dd < 4; dd++) {
      const nx = x + DIR_DX[dd];
      const ny = y + DIR_DY[dd];
      if (!this.world.inBounds(nx, ny)) continue;
      const nt = this.world.idx(nx, ny);
      if (nt === from) continue;
      if (this.chan[nt] > 0 || this.machAt[nt] !== -1) return dd;
    }
    return NO_DIR;
  }

  private dirTo(from: number, to: number): number {
    const fx = from % this.world.width;
    const fy = (from / this.world.width) | 0;
    const tx = to % this.world.width;
    const ty = (to / this.world.width) | 0;
    const dx = tx - fx;
    const dy = ty - fy;
    for (let d = 0; d < 4; d++) {
      if (DIR_DX[d] === dx && DIR_DY[d] === dy) return d;
    }
    return NO_DIR;
  }

  // ----------------------------------------------------------------- building

  private buildableTerrain(t: number): boolean {
    switch (t) {
      case Terrain.Paper:
      case Terrain.Grove:
      case Terrain.Vein:
      case Terrain.Spring:
      case Terrain.Reed:
      case Terrain.Inkstone:
        return true;
      default:
        return false;
    }
  }

  private tileCost(t: number): number {
    const base = FLOW.channel.costPerTile;
    return this.world.terrain[t] === Terrain.Reed
      ? Math.ceil(base * FLOW.channel.reedCostMul)
      : base;
  }

  private reject(i: number, reason: number): boolean {
    this.event(EvCode.Rejected, i, reason);
    return false;
  }

  /**
   * Lay channel along a drag path (GDD §7.2). Validated as a whole before
   * anything is charged: adjacency, terrain, puddles, machines, and the
   * uphill rule (no Pump cards exist until Session 4).
   */
  layChannel(path: Tile[]): boolean {
    if (path.length < 2) return false;
    let cost = 0;
    const newTiles: number[] = [];
    for (let k = 0; k < path.length; k++) {
      const { x, y } = path[k];
      if (!this.inBounds(x, y)) return false;
      const t = this.idx(x, y);
      if (!this.buildableTerrain(this.world.terrain[t])) return this.reject(t, RejectReason.Terrain);
      if (this.puddleAt[t] !== -1) return this.reject(t, RejectReason.Puddle);
      const mach = this.machAt[t];
      if (mach !== -1 && Machine.kind[mach] === MachineKind.DewLure) {
        return this.reject(t, RejectReason.Occupied);
      }
      if (this.chan[t] === 0) {
        newTiles.push(t);
        cost += this.tileCost(t);
      }
      if (k > 0) {
        const { x: px, y: py } = path[k - 1];
        if (Math.abs(px - x) + Math.abs(py - y) !== 1) return this.reject(t, RejectReason.Adjacency);
        const pt = this.idx(px, py);
        // Uphill needs a Pump (Machine card, Session 4) — GDD §7.7.
        if (this.world.elevation[t] > this.world.elevation[pt]) {
          return this.reject(t, RejectReason.Uphill);
        }
      }
    }
    if (!this.spendBlack(cost)) return this.reject(this.idx(path[0].x, path[0].y), RejectReason.Cost);

    for (let k = 0; k < path.length; k++) {
      const t = this.idx(path[k].x, path[k].y);
      const wasNew = this.chan[t] === 0;
      this.chan[t] = Math.max(this.chan[t], 1);
      if (k + 1 < path.length) {
        const n = this.idx(path[k + 1].x, path[k + 1].y);
        this.chanDir[t] = this.dirTo(t, n);
      } else if (k > 0 && this.chanDir[t] === NO_DIR) {
        // Fresh tail tile aims straight along the last step. A tile that
        // already has a direction keeps it — that is what lets a closing
        // drag complete a channel ring without erasing its flow.
        const p = this.idx(path[k - 1].x, path[k - 1].y);
        this.chanDir[t] = this.dirTo(p, t);
      }
      if (wasNew) this.event(EvCode.Channel, t, this.chan[t]);
    }
    this.structureRev++;
    this.recomputeSeats();
    this.event(EvCode.Built, this.idx(path[0].x, path[0].y), cost);
    return true;
  }

  /** Default flow direction: first adjacent channel/machine neighbor. */
  private defaultDir(t: number): number {
    const x = t % this.world.width;
    const y = (t / this.world.width) | 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + DIR_DX[d];
      const ny = y + DIR_DY[d];
      if (!this.world.inBounds(nx, ny)) continue;
      const nt = this.world.idx(nx, ny);
      if (this.chan[nt] > 0 || this.machAt[nt] !== -1) return d;
    }
    return NO_DIR;
  }

  private createMachine(kind: number, tile: number, dir: number, hue: number): number {
    const eid = addEntity(this.ecs);
    addComponent(this.ecs, Machine, eid);
    Machine.kind[eid] = kind;
    Machine.tile[eid] = tile;
    Machine.dir[eid] = dir;
    Machine.hue[eid] = hue;
    Machine.sideDir[eid] = dir === NO_DIR ? NO_DIR : (dir + 1) % 4;
    Machine.open[eid] = 1;
    Machine.stall[eid] = 0;
    Machine.timer[eid] = 0;
    Machine.rr[eid] = 0;
    Machine.claim[eid] = -1;
    Machine.claimLeft[eid] = 0;
    Machine.poolLeft[eid] = 0;
    Machine.waterBuf[eid] = 0;
    Machine.pigBuf[eid] = 0;
    Machine.pigSub[eid] = 0;
    Machine.charge[eid] = 0;
    Machine.shiftAcc[eid] = 0;
    Machine.lastSip[eid] = -1e9;
    Machine.fireMul[eid] = 1;
    Machine.shiftPer[eid] = FLOW.machines.seat.shiftPerSip;
    Machine.harmony[eid] = 0;
    Machine.cycle[eid] = 0;
    Machine.stock0[eid] = 0;
    Machine.stock1[eid] = 0;
    Machine.stock2[eid] = 0;
    Machine.stock3[eid] = 0;
    Machine.stock4[eid] = 0;
    this.machAt[tile] = eid;
    this.machines.push(eid);
    if (kind === MachineKind.Vat || kind === MachineKind.InkstoneVat) this.vatOrder.push(eid);
    // Machines sit on the channel: their out direction drives the tile's flow,
    // but a tile that already flows keeps its direction (rings stay rings).
    if (dir !== NO_DIR && this.chanDir[tile] === NO_DIR) this.chanDir[tile] = dir;
    return eid;
  }

  private removeMachine(eid: number, refund: boolean): void {
    const tile = Machine.tile[eid];
    const kind = Machine.kind[eid];
    // Drops resting on the machine tile spill (dismantle is clean: no leak).
    for (let i = 0; i < this.drops.count; i++) {
      const deid = this.drops.ids[i];
      if (Drop.tile[deid] === tile && Drop.st[deid] !== 2) {
        if (Drop.st[deid] === 1) this.waitingCount[tile]--;
        Drop.st[deid] = 2;
      }
    }
    if (kind === MachineKind.Kiln || kind === MachineKind.Quarry) {
      this.claimedBy[Machine.claim[eid]] = -1;
    }
    if (kind === MachineKind.Vat || kind === MachineKind.InkstoneVat) {
      const vi = this.vatOrder.indexOf(eid);
      if (vi !== -1) this.vatOrder.splice(vi, 1);
      if (refund) this.event(EvCode.VatLost, tile, 1); // contents are lost (GDD §7.4)
    }
    this.machAt[tile] = -1;
    this.machines.remove(eid);
    removeEntity(this.ecs, eid);
    if (refund && MACHINE_COST[kind] > 0) {
      const back = Math.floor(MACHINE_COST[kind] * FLOW.inkstone.dismantleRefund);
      // Refunds go straight back to the Inkstone stock (global spending).
      if (back > 0) this.addVatStock(this.inkstoneVat, 0, back);
    }
    this.structureRev++;
    this.recomputeSeats();
    this.event(EvCode.Erased, tile, kind);
  }

  private veinPool(tile: number, hue: number): number {
    // Pool = every same-hue vein tile connected to `tile` (GDD §7.1).
    const w = this.world.width;
    const seen = new Set<number>([tile]);
    const stack = [tile];
    let total = 0;
    while (stack.length) {
      const t = stack.pop()!;
      total += this.world.veinAmount[t];
      const x = t % w;
      const y = (t / w) | 0;
      for (let d = 0; d < 4; d++) {
        const nx = x + DIR_DX[d];
        const ny = y + DIR_DY[d];
        if (!this.world.inBounds(nx, ny)) continue;
        const nt = this.world.idx(nx, ny);
        if (seen.has(nt)) continue;
        if (this.world.terrain[nt] !== Terrain.Vein) continue;
        if (this.world.veinHue[nt] !== hue) continue;
        seen.add(nt);
        stack.push(nt);
      }
    }
    return total;
  }

  placeMachine(kind: number, tileSpec: Tile, dir?: number, hue = 0): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    const terrain = this.world.terrain[t];
    if (!this.buildableTerrain(terrain)) return this.reject(t, RejectReason.Terrain);
    if (this.puddleAt[t] !== -1) return this.reject(t, RejectReason.Puddle);
    if (this.machAt[t] !== -1) return this.reject(t, RejectReason.Occupied);

    // Placement rules per kind (GDD §7.1).
    let needsChannel = true;
    switch (kind) {
      case MachineKind.Kiln:
        if (terrain !== Terrain.Grove) return this.reject(t, RejectReason.Placement);
        break;
      case MachineKind.Quarry:
        if (terrain !== Terrain.Vein) return this.reject(t, RejectReason.Placement);
        break;
      case MachineKind.DewLure:
        needsChannel = false;
        break;
      case MachineKind.Vat:
      case MachineKind.Sluice:
      case MachineKind.Splitter:
      case MachineKind.Filter:
      case MachineKind.Grinder:
      case MachineKind.Seat:
        break;
      default:
        return this.reject(t, RejectReason.Placement);
    }

    let cost = MACHINE_COST[kind] ?? 0;
    if (needsChannel && this.chan[t] === 0) cost += this.tileCost(t);
    if (!this.spendBlack(cost)) return this.reject(t, RejectReason.Cost);

    if (needsChannel && this.chan[t] === 0) {
      this.chan[t] = 1;
      this.event(EvCode.Channel, t, 1);
    }

    let d = dir ?? NO_DIR;
    if (d === NO_DIR || d > 3) d = this.defaultDir(t);
    // Terminal machines (vats) are line ends: pass-through drops queue there
    // instead of bouncing back into the line (GDD §7.2 back-pressure).
    // (The Inkstone Vat is created in the constructor and never placed.)
    if (kind === MachineKind.Vat) d = NO_DIR;
    const eid = this.createMachine(kind, t, d, hue);

    if (kind === MachineKind.Kiln) {
      this.kilnClaimNext(eid);
    } else if (kind === MachineKind.Quarry) {
      Machine.poolLeft[eid] = this.veinPool(t, terrain === Terrain.Vein ? this.world.veinHue[t] : hue);
      Machine.hue[eid] = this.world.veinHue[t];
    } else if (kind === MachineKind.DewLure) {
      const pid = addEntity(this.ecs);
      addComponent(this.ecs, Puddle, pid);
      Puddle.tile[pid] = t;
      Puddle.r[pid] = FLOW.machines.dewLure.puddleRadius;
      Puddle.strength[pid] = FLOW.machines.dewLure.lureStrength;
      Puddle.kind[pid] = PuddleKind.Dew;
      this.puddles.push(pid);
      this.puddleAt[t] = pid;
    }

    // Drops already resting here get offered to the new machine immediately.
    if (kind !== MachineKind.DewLure) this.offerTileDrops(eid);

    this.structureRev++;
    this.recomputeSeats();
    this.event(EvCode.Built, t, kind);
    return true;
  }

  /** Waiting drops on a freshly placed machine's tile try to be consumed. */
  private offerTileDrops(eid: number): void {
    const tile = Machine.tile[eid];
    for (let i = 0; i < this.drops.count; i++) {
      const deid = this.drops.ids[i];
      if (Drop.tile[deid] !== tile || Drop.st[deid] !== 1) continue;
      const sub = Drop.sub[deid];
      const kind = Machine.kind[eid];
      let absorbed = false;
      if (kind === MachineKind.Vat || kind === MachineKind.InkstoneVat) {
        if (isInk(sub) && this.vatStockOf(eid, inkHue(sub)) < FLOW.machines.vat.capacityPerHue) {
          this.addVatStock(eid, inkHue(sub), 1);
          this.consumed++;
          absorbed = true;
        }
      } else if (kind === MachineKind.Grinder) {
        if (sub === Substance.Water && Machine.waterBuf[eid] < FLOW.machines.grinder.bufferCap) {
          Machine.waterBuf[eid]++;
          absorbed = true;
        } else if (
          sub >= Substance.PigSoot &&
          (Machine.pigBuf[eid] === 0 || Machine.pigSub[eid] === sub) &&
          Machine.pigBuf[eid] < FLOW.machines.grinder.bufferCap
        ) {
          if (Machine.pigBuf[eid] === 0) Machine.pigSub[eid] = sub;
          Machine.pigBuf[eid]++;
          absorbed = true;
        }
      }
      if (absorbed) {
        this.waitingCount[tile]--;
        Drop.st[deid] = 2;
      }
    }
  }

  /** Erase tool: machine first, else channel. Refunds half the cost. */
  erase(tileSpec: Tile): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    const mach = this.machAt[t];
    if (mach !== -1) {
      const kind = Machine.kind[mach];
      if (kind === MachineKind.InkstoneVat) return this.reject(t, RejectReason.WrongKind);
      if (kind === MachineKind.DewLure) {
        // Remove the dew puddle too.
        const pid = this.puddleAt[t];
        if (pid !== -1) {
          this.puddles.remove(pid);
          removeEntity(this.ecs, pid);
          this.puddleAt[t] = -1;
        }
        this.removeMachine(mach, true);
        return true;
      }
      this.removeMachine(mach, true);
      return true;
    }
    if (this.chan[t] === 0) return this.reject(t, RejectReason.Nothing);
    // Drops resting on the erased channel spill without a leak.
    for (let i = 0; i < this.drops.count; i++) {
      const deid = this.drops.ids[i];
      if (Drop.tile[deid] === t && Drop.st[deid] !== 2) {
        if (Drop.st[deid] === 1) this.waitingCount[t]--;
        Drop.st[deid] = 2;
      }
    }
    this.chan[t] = 0;
    this.chanDir[t] = NO_DIR;
    this.structureRev++;
    this.recomputeSeats();
    this.event(EvCode.Erased, t, 255);
    return true;
  }

  upgradeConduit(tileSpec: Tile): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    if (this.chan[t] !== 1) return this.reject(t, RejectReason.WrongKind);
    if (!this.spendBlack(FLOW.channel.conduitUpgradeCost)) {
      return this.reject(t, RejectReason.Cost);
    }
    this.chan[t] = 2;
    this.event(EvCode.Conduit, t, 2);
    return true;
  }

  toggle(tileSpec: Tile): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    const mach = this.machAt[t];
    if (mach === -1) return this.reject(t, RejectReason.Nothing);
    if (Machine.kind[mach] === MachineKind.Sluice) {
      Machine.open[mach] = Machine.open[mach] ? 0 : 1;
      this.event(EvCode.Toggled, t, Machine.open[mach]);
      return true;
    }
    if (Machine.kind[mach] === MachineKind.Filter) {
      // Rotate the pass-hue through the five inks.
      Machine.hue[mach] = (Machine.hue[mach] + 1) % 5;
      this.event(EvCode.Toggled, t, Machine.hue[mach]);
      return true;
    }
    return this.reject(t, RejectReason.WrongKind);
  }

  rotate(tileSpec: Tile): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    const mach = this.machAt[t];
    if (mach === -1) return this.reject(t, RejectReason.Nothing);
    const kind = Machine.kind[mach];
    if (kind === MachineKind.Sluice || kind === MachineKind.Vat) {
      return this.reject(t, RejectReason.WrongKind);
    }
    Machine.dir[mach] = Machine.dir[mach] === NO_DIR ? 0 : (Machine.dir[mach] + 1) % 4;
    this.chanDir[t] = Machine.dir[mach];
    if (kind === MachineKind.Filter) {
      Machine.sideDir[mach] = (Machine.dir[mach] + 1) % 4;
    }
    this.recomputeSeats();
    this.event(EvCode.Rotated, t, Machine.dir[mach]);
    return true;
  }

  patch(tileSpec: Tile): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    const pid = this.puddleAt[t];
    if (pid === -1) return this.reject(t, RejectReason.Nothing);
    if (Puddle.kind[pid] !== PuddleKind.Leak) return this.reject(t, RejectReason.WrongKind);
    if (!this.spendBlack(FLOW.inkstone.patchCost)) return this.reject(t, RejectReason.Cost);
    this.puddles.remove(pid);
    removeEntity(this.ecs, pid);
    this.puddleAt[t] = -1;
    this.structureRev++;
    this.event(EvCode.Patched, t, 0);
    return true;
  }

  /**
   * Damage (enemy hit in Session 3; debug surge here): destroys channel and
   * machine, spills the drops, and leaks a Puddle that acts as a lure until
   * patched — GDD §7.2.
   */
  damageTile(tileSpec: Tile): boolean {
    const { x, y } = tileSpec;
    if (!this.inBounds(x, y)) return false;
    const t = this.idx(x, y);
    if (this.chan[t] === 0 && this.machAt[t] === -1) return false;
    const mach = this.machAt[t];
    if (mach !== -1) {
      if (Machine.kind[mach] === MachineKind.InkstoneVat) {
        // The Inkstone cannot be destroyed in Session 2 demos.
        return false;
      }
      this.removeMachine(mach, false);
    }
    this.chan[t] = 0;
    this.chanDir[t] = NO_DIR;
    for (let i = 0; i < this.drops.count; i++) {
      const deid = this.drops.ids[i];
      if (Drop.tile[deid] === t && Drop.st[deid] !== 2) {
        if (Drop.st[deid] === 1) this.waitingCount[t]--;
        Drop.st[deid] = 2;
      }
    }
    const pid = addEntity(this.ecs);
    addComponent(this.ecs, Puddle, pid);
    Puddle.tile[pid] = t;
    Puddle.r[pid] = 0.4;
    Puddle.strength[pid] = FLOW.puddle.lureStrength;
    Puddle.kind[pid] = PuddleKind.Leak;
    this.puddles.push(pid);
    this.puddleAt[t] = pid;
    this.structureRev++;
    this.event(EvCode.Leaked, t, 0);
    return true;
  }

  // ----------------------------------------------------------------- commands

  enqueue(cmd: Command): void {
    switch (cmd.type) {
      case 'lay':
        this.layChannel(cmd.path);
        break;
      case 'place':
        this.placeMachine(MachineKind[cmd.kind], cmd.tile, cmd.dir, cmd.hue ?? 0);
        break;
      case 'erase':
        this.erase(cmd.tile);
        break;
      case 'conduit':
        this.upgradeConduit(cmd.tile);
        break;
      case 'toggle':
        this.toggle(cmd.tile);
        break;
      case 'rotate':
        this.rotate(cmd.tile);
        break;
      case 'patch':
        this.patch(cmd.tile);
        break;
      case 'damage':
        this.damageTile(cmd.tile);
        break;
      case 'grant':
        // Dev/demo economy top-up (Scroll rewards replace this in Session 5).
        this.addVatStock(this.inkstoneVat, 0, Math.max(0, Math.min(100000, cmd.amount | 0)));
        break;
    }
  }

  // ---------------------------------------------------------------- snapshots

  snapshot(): FlowSnapshot {
    const n = this.drops.count;
    const xy = new Float32Array(n * 2);
    const sub = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const eid = this.drops.ids[i];
      const t = Drop.tile[eid];
      const prog = Math.min(1, Math.max(0, Drop.prog[eid]));
      const x = (t % this.world.width) + 0.5;
      const y = ((t / this.world.width) | 0) + 0.5;
      // Offsets by direction keep the march visible inside the tile.
      const d = this.chanDir[t];
      let ox = 0;
      let oy = 0;
      if (d !== NO_DIR) {
        // progress from tile center toward the exit edge
        ox = DIR_DX[d] * (prog - 0.5);
        oy = DIR_DY[d] * (prog - 0.5);
      }
      xy[i * 2] = x + ox;
      xy[i * 2 + 1] = y + oy;
      sub[i] = Drop.sub[eid];
    }
    const machines: MachineView[] = [];
    for (let m = 0; m < this.machines.count; m++) {
      const eid = this.machines.ids[m];
      const kind = Machine.kind[eid];
      let fill = 0;
      if (kind === MachineKind.Vat || kind === MachineKind.InkstoneVat) {
        let maxStock = 0;
        for (let h = 0; h < 5; h++) maxStock = Math.max(maxStock, this.vatStockOf(eid, h));
        fill = maxStock / FLOW.machines.vat.capacityPerHue;
      }
      machines.push({
        eid,
        kind,
        tile: Machine.tile[eid],
        dir: Machine.dir[eid],
        hue: Machine.hue[eid],
        open: Machine.open[eid],
        stall: Machine.stall[eid],
        charge: Machine.charge[eid],
        chargeCap: FLOW.machines.seat.chargeCap,
        fill,
        waterBuf: Machine.waterBuf[eid],
        pigBuf: Machine.pigBuf[eid],
        harmony: Machine.harmony[eid],
        cycle: Machine.cycle[eid],
        poolLeft: Machine.poolLeft[eid],
      });
    }
    const puddles: Array<{ tile: number; r: number; kind: number }> = [];
    for (let p = 0; p < this.puddles.count; p++) {
      const eid = this.puddles.ids[p];
      puddles.push({ tile: Puddle.tile[eid], r: Puddle.r[eid], kind: Puddle.kind[eid] });
    }
    const events = this.events.slice();
    this.events.length = 0;
    let waiting = 0;
    for (let i = 0; i < this.waitingCount.length; i++) waiting += this.waitingCount[i];
    // Channel arrays ship only when the network changed since the last
    // snapshot — snapshots stay small during steady-state flow.
    const includeChan = this.structureRev !== this.snapRev;
    if (includeChan) this.snapRev = this.structureRev;
    return {
      tick: this.tick,
      simTime: this.simTime,
      structureRev: this.structureRev,
      terrainRev: this.terrainRev,
      dropCount: n,
      dropXY: xy,
      dropSub: sub,
      machines,
      puddles,
      stock: this.totalStock(),
      waiting,
      stalls: this.stalls,
      tickMs: this.tickMsEma,
      events,
      chan: includeChan ? this.chan : null,
      chanDir: includeChan ? this.chanDir : null,
    };
  }

  /** Deterministic digest of the whole flow state (replay-hash CI). */
  hash(): string {
    const chanBytes = new Uint8Array(this.chan.length * 2);
    chanBytes.set(this.chan, 0);
    chanBytes.set(this.chanDir, this.chan.length);
    const scalars: number[] = [this.tick, this.structureRev];
    // Machine scalars in dense order.
    for (let m = 0; m < this.machines.count; m++) {
      const eid = this.machines.ids[m];
      scalars.push(
        Machine.kind[eid],
        Machine.tile[eid],
        Machine.dir[eid],
        Machine.hue[eid],
        Machine.open[eid],
        Machine.stall[eid],
        Machine.claim[eid],
        Machine.claimLeft[eid],
        Machine.poolLeft[eid],
        Machine.waterBuf[eid],
        Machine.pigBuf[eid],
        Machine.pigSub[eid],
        Machine.harmony[eid],
        Machine.cycle[eid],
        Machine.rr[eid],
      );
    }
    // Drop scalars in dense order (f32 folded as int bits).
    for (let i = 0; i < this.drops.count; i++) {
      const eid = this.drops.ids[i];
      scalars.push(Drop.tile[eid], Drop.sub[eid], Drop.st[eid]);
      const f = new Float32Array(2);
      f[0] = Drop.prog[eid];
      f[1] = Drop.spd[eid];
      const bits = new Int32Array(f.buffer);
      scalars.push(bits[0], bits[1]);
    }
    // Puddles.
    for (let p = 0; p < this.puddles.count; p++) {
      const eid = this.puddles.ids[p];
      const f = new Float32Array(2);
      f[0] = Puddle.r[eid];
      f[1] = Puddle.strength[eid];
      const bits = new Int32Array(f.buffer);
      scalars.push(Puddle.tile[eid], Puddle.kind[eid], bits[0], bits[1]);
    }
    // Stock totals.
    const stock = this.totalStock();
    scalars.push(stock[0], stock[1], stock[2], stock[3], stock[4]);
    // Waiting pressure per tile would be too long; fold the sum + machine
    // stall counters instead (queue layout is a function of the above).
    let waitingSum = 0;
    for (let i = 0; i < this.waitingCount.length; i++) waitingSum += this.waitingCount[i];
    scalars.push(waitingSum, this.stalls);
    return hashBytes(chanBytes) + hashScalars(scalars);
  }

  stats(): { drops: number; machines: number; waiting: number; stalls: number } {
    let waiting = 0;
    for (let i = 0; i < this.waitingCount.length; i++) waiting += this.waitingCount[i];
    return {
      drops: this.drops.count,
      machines: this.machines.count,
      waiting,
      stalls: this.stalls,
    };
  }
}


