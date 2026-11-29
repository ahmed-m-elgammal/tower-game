/**
 * bitECS entity model for the flow economy (GDD §18.1: "custom deterministic
 * fixed-step at 30 Hz on bitECS; typed arrays for drops and enemies").
 *
 * bitECS stores every component in SoA typed arrays — allocation-free per
 * tick and trivially hashable. Iteration order is *not* taken from bitECS:
 * FlowSim keeps dense id lists in creation order (swap-remove on delete) so
 * systems process entities in a fully deterministic sequence regardless of
 * eid recycling. Drops and machines both live here; enemies join in
 * Session 3 on the same pattern.
 */

import { createWorld, defineComponent, Types, type IWorld } from 'bitecs';

export type EcsWorld = IWorld;

export function createEcsWorld(size?: number): EcsWorld {
  return createWorld(size);
}

/** A drop of water, pigment or ink moving through the channel network. */
export const Drop = defineComponent({
  /** Tile the drop currently occupies. */
  tile: Types.i32,
  /** Progress through the current tile, 0..1 (>=1 means waiting at its end). */
  prog: Types.f32,
  /** Tiles per second along the current tile (slope-adjusted on entry). */
  spd: Types.f32,
  /** Substance enum (substances.ts). */
  sub: Types.ui8,
  /** 0 = flowing, 1 = waiting at the tile end (back-pressure queue). */
  st: Types.ui8,
});

export const MachineKind = {
  Kiln: 0,
  Quarry: 1,
  Grinder: 2,
  Vat: 3,
  Splitter: 4,
  Filter: 5,
  Sluice: 6,
  DewLure: 7,
  Seat: 8,
  InkstoneVat: 9,
} as const;
export type MachineKind = (typeof MachineKind)[keyof typeof MachineKind];

/** A factory machine seated on (or beside) a channel tile. */
export const Machine = defineComponent({
  kind: Types.ui8,
  /** Tile the machine occupies. */
  tile: Types.i32,
  /** Primary flow-out direction 0..3 (E, S, W, N), 255 = unset. */
  dir: Types.ui8,
  /** Filter: pass-hue ink index 0..4. Seat: hue it sips. */
  hue: Types.ui8,
  /** Filter: sideways exit direction. */
  sideDir: Types.ui8,
  /** Sluice: 1 = open. */
  open: Types.ui8,
  /** Output blocked flag (back-pressure), for HUD + stall accounting. */
  stall: Types.ui8,
  /** Seconds accumulator toward the next production/grind pulse. */
  timer: Types.f32,
  /** Splitter round-robin cursor. */
  rr: Types.ui8,
  /** Grove/vein tile currently drained (kiln/quarry), -1 = none. */
  claim: Types.i32,
  /** Units left in the claimed tile. */
  claimLeft: Types.i32,
  /** Total units left in the claimed vein pool (quarry HUD). */
  poolLeft: Types.i32,
  /** Grinder buffers. */
  waterBuf: Types.i32,
  pigBuf: Types.i32,
  pigSub: Types.ui8,
  /** Seat charge 0..6 and shift exhale accumulator (fractional drops). */
  charge: Types.f32,
  shiftAcc: Types.f32,
  lastSip: Types.f32,
  /** Harmony / Perfect Cycle bonuses (GDD §7.3), recomputed on edits. */
  fireMul: Types.f32,
  shiftPer: Types.f32,
  harmony: Types.ui8,
  cycle: Types.ui8,
  /** Vat stock per ink hue (Vat, InkstoneVat). */
  stock0: Types.i32,
  stock1: Types.i32,
  stock2: Types.i32,
  stock3: Types.i32,
  stock4: Types.i32,
});

export const PuddleKind = {
  Leak: 0,
  Dew: 1,
} as const;

/** A wet puddle — leak damage or a Dew Lure. Acts as a lure until patched. */
export const Puddle = defineComponent({
  tile: Types.i32,
  r: Types.f32,
  strength: Types.f32,
  kind: Types.ui8,
});

/**
 * Dense, order-stable entity id list: push appends, swap-remove preserves
 * relative order of survivors, iteration is index-ascending. Deterministic
 * by construction — no dependency on bitECS internals.
 */
export class EntityList {
  readonly ids: Int32Array;
  count = 0;

  constructor(cap: number) {
    this.ids = new Int32Array(cap);
  }

  get cap(): number {
    return this.ids.length;
  }

  get full(): boolean {
    return this.count >= this.ids.length;
  }

  push(eid: number): boolean {
    if (this.full) return false;
    this.ids[this.count++] = eid;
    return true;
  }

  /** O(1) removal by dense index; survivors keep their order. */
  removeAt(i: number): number {
    const eid = this.ids[i];
    const last = --this.count;
    this.ids[i] = this.ids[last];
    return eid;
  }

  /** Remove by eid (linear scan — machine/puddle lists are small). */
  remove(eid: number): boolean {
    for (let i = 0; i < this.count; i++) {
      if (this.ids[i] === eid) {
        this.removeAt(i);
        return true;
      }
    }
    return false;
  }

  indexOf(eid: number): number {
    for (let i = 0; i < this.count; i++) if (this.ids[i] === eid) return i;
    return -1;
  }

  clear(): void {
    this.count = 0;
  }
}
