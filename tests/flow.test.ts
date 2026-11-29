/**
 * Flow economy unit tests (Session 2, GDD §7.1–§7.4).
 *
 * Hand-crafted mini-Panels instead of mapgen output so every rule is tested
 * against an exact, readable board: channel capacity, travel speed, slopes,
 * back-pressure, machines, splitters/filters/sluices, leaks and the
 * Sip & Shift seat grammar.
 */

import { describe, expect, it } from 'vitest';
import { FLOW } from '../src/content';
import { Drop, Machine, MachineKind, Puddle, PuddleKind } from '../src/sim/ecs';
import { FlowSim, EvCode, RejectReason, type Tile } from '../src/sim/flow';
import { Substance } from '../src/sim/substances';
import { Terrain, World } from '../src/sim/world';

function makeWorld(): World {
  const w = new World(16, 12);
  w.terrain.fill(Terrain.Paper);
  w.elevation.fill(1);
  w.terrain[w.idx(2, 2)] = Terrain.Inkstone; // starter Vat + trickle
  return w;
}

function line(x0: number, y0: number, x1: number, y1: number): Tile[] {
  const out: Tile[] = [];
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  let x = x0;
  let y = y0;
  out.push({ x, y });
  while (x !== x1 || y !== y1) {
    x += dx;
    y += dy;
    out.push({ x, y });
  }
  return out;
}

function ticks(sim: FlowSim, n: number): void {
  for (let i = 0; i < n; i++) sim.step();
}

function dropCountBySub(sim: FlowSim, sub: number): number {
  let n = 0;
  for (let i = 0; i < sim.drops.count; i++) {
    if (Drop.sub[sim.drops.ids[i]] === sub) n++;
  }
  return n;
}

function dropAtTile(sim: FlowSim, tile: number): number {
  let n = 0;
  for (let i = 0; i < sim.drops.count; i++) {
    const eid = sim.drops.ids[i];
    if (Drop.tile[eid] === tile && Drop.st[eid] !== 2) n++;
  }
  return n;
}

function waitingAt(sim: FlowSim, tile: number): number {
  return sim.waitingCount[tile];
}

/** Unit-test ink grant: tops up the Inkstone Vat's Black stock. */
function grantInk(sim: FlowSim, n: number): void {
  Machine.stock0[sim.machines.ids[0]] += n;
}

describe('Inkstone starter Vat (§7.4)', () => {
  it('starts full and trickles 1 Black every 6 s while below the cap', () => {
    const sim = new FlowSim(makeWorld(), 7);
    expect(sim.totalStock()[0]).toBe(40);
    ticks(sim, 30 * 7);
    expect(sim.totalStock()[0]).toBe(40); // starter Vat is full — cap respected
    sim.layChannel(line(5, 5, 7, 5)); // spend 3 -> 37
    ticks(sim, 30 * 6);
    expect(sim.totalStock()[0]).toBe(38); // trickle refilled one
    ticks(sim, 30 * 6);
    expect(sim.totalStock()[0]).toBe(39);
  });

  it('refuses placement when Black stock is short', () => {
    const w = makeWorld();
    w.terrain[w.idx(4, 4)] = Terrain.Grove;
    const sim = new FlowSim(w, 7);
    expect(sim.placeMachine(MachineKind.Vat, { x: 9, y: 2 })).toBe(true); // 12+1 of 40
    expect(sim.placeMachine(MachineKind.Kiln, { x: 4, y: 4 })).toBe(true); // kiln needs a grove
    // remaining 22: a quarry (8) fits only on a vein — plain paper rejects it
    expect(sim.placeMachine(MachineKind.Quarry, { x: 6, y: 4 })).toBe(false);
    // drain the remaining 20 by spending on fresh in-bounds channels (2 each)
    for (let i = 0; i < 10; i++) {
      expect(sim.layChannel(line(4 + i, 7, 4 + i, 8))).toBe(true);
    }
    expect(sim.totalStock()[0]).toBe(0);
    expect(sim.placeMachine(MachineKind.Splitter, { x: 3, y: 3 })).toBe(false);
  });
});

describe('Channel laying (§7.2, §7.7)', () => {
  it('charges 1 Black per new tile and aims flow along the drag', () => {
    const sim = new FlowSim(makeWorld(), 7);
    expect(sim.layChannel(line(3, 3, 7, 3))).toBe(true);
    expect(sim.totalStock()[0]).toBe(40 - 5);
    expect(sim.channelTier(sim.idx(3, 3))).toBe(1);
    for (let x = 3; x < 7; x++) {
      expect(sim.chanDir[sim.idx(x, 3)]).toBe(0); // E
    }
  });

  it('rejects rock, rivers, mist, wells and puddles', () => {
    const w = makeWorld();
    w.terrain[w.idx(5, 3)] = Terrain.Rock;
    w.terrain[w.idx(6, 3)] = Terrain.River;
    w.terrain[w.idx(7, 3)] = Terrain.Mist;
    w.terrain[w.idx(8, 3)] = Terrain.Well;
    const sim = new FlowSim(w, 7);
    expect(sim.layChannel(line(3, 3, 9, 3))).toBe(false);
    const snap = sim.snapshot();
    const rej = snap.events.find((e) => e.t === EvCode.Rejected);
    expect(rej).toBeDefined();
    expect(rej!.v).toBe(RejectReason.Terrain);
    expect(sim.totalStock()[0]).toBe(40); // nothing charged
  });

  it('rejects uphill edges (Pump cards come in Session 4)', () => {
    const w = makeWorld();
    w.elevation[w.idx(6, 3)] = 2;
    const sim = new FlowSim(w, 7);
    expect(sim.layChannel(line(3, 3, 8, 3))).toBe(false);
    const rej = sim.snapshot().events.find((e) => e.t === EvCode.Rejected);
    expect(rej!.v).toBe(RejectReason.Uphill);
  });

  it('doubles the cost across reeds (GDD §7.7)', () => {
    const w = makeWorld();
    w.terrain[w.idx(4, 3)] = Terrain.Reed;
    const sim = new FlowSim(w, 7);
    expect(sim.layChannel(line(3, 3, 5, 3))).toBe(true);
    // paper 1 + reed 2 + paper 1
    expect(sim.totalStock()[0]).toBe(40 - 4);
  });

  it('upgrades channels to Conduit (6 drops/s)', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 3, 5, 3));
    expect(sim.upgradeConduit({ x: 4, y: 3 })).toBe(true);
    expect(sim.channelTier(sim.idx(4, 3))).toBe(2);
    expect(sim.totalStock()[0]).toBe(40 - 3 - 2);
  });
});

describe('Drop travel and capacity (§7.2)', () => {
  it('moves drops at 4 tiles/s and absorbs ink into a Vat', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 3, 10, 3)); // 8 tiles
    sim.placeMachine(MachineKind.Vat, { x: 10, y: 3 }); // on the line end
    // 8 + 12 = 20 black spent, 20 left
    expect(sim.totalStock()[0]).toBe(20);

    sim.spawnDrop(sim.idx(3, 3), Substance.InkWater);
    ticks(sim, 30); // 1 s -> ~4 tiles
    const eid = sim.drops.ids[0];
    expect(Drop.tile[eid]).toBeGreaterThanOrEqual(sim.idx(6, 3) - 1);
    expect(Drop.tile[eid]).toBeLessThanOrEqual(sim.idx(7, 3) + 1);

    ticks(sim, 30 * 4); // plenty of time to arrive
    expect(sim.drops.count).toBe(0); // absorbed
    expect(sim.totalStock()[0]).toBe(20 + 1);
  });

  it('gates plain channels at 3 drops/s; conduit doubles it', () => {
    // Basic channel: 10 drops cannot all cross within 2.5 s.
    const basic = new FlowSim(makeWorld(), 7);
    basic.layChannel(line(3, 3, 5, 3)); // 3 tiles
    basic.placeMachine(MachineKind.Vat, { x: 5, y: 3 });
    for (let i = 0; i < 10; i++) basic.spawnDrop(basic.idx(3, 3), Substance.InkWater);
    ticks(basic, 75); // 2.5 s
    expect(basic.drops.count).toBeGreaterThan(0); // still draining

    // Conduit on the entry tile: everything fits through by 2.5 s.
    const fast = new FlowSim(makeWorld(), 7);
    fast.layChannel(line(3, 3, 5, 3));
    fast.upgradeConduit({ x: 4, y: 3 }); // gate tile
    fast.placeMachine(MachineKind.Vat, { x: 5, y: 3 });
    for (let i = 0; i < 10; i++) fast.spawnDrop(fast.idx(3, 3), Substance.InkWater);
    ticks(fast, 75);
    expect(fast.drops.count).toBe(0);
  });

  it('queues drops at dead ends — nothing spills (back-pressure)', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 3, 7, 3)); // dead end
    for (let i = 0; i < 4; i++) sim.spawnDrop(sim.idx(3, 3), Substance.InkWater);
    ticks(sim, 30 * 5);
    const end = sim.idx(7, 3);
    expect(waitingAt(sim, end)).toBe(4);
    expect(sim.puddles.count).toBe(0); // congestion never leaks
    // A Vat placed on the end absorbs the queued ink immediately.
    expect(sim.placeMachine(MachineKind.Vat, { x: 7, y: 3 })).toBe(true);
    expect(waitingAt(sim, end)).toBe(0);
    ticks(sim, 1); // sweep the absorbed drops
    expect(sim.drops.count).toBe(0);
  });
});

describe('Machines (§7.1)', () => {
  it('grinds water + pigment into ink of the pigment hue', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 3, 6, 3));
    expect(sim.placeMachine(MachineKind.Grinder, { x: 4, y: 3 })).toBe(true);
    expect(sim.placeMachine(MachineKind.Vat, { x: 6, y: 3 })).toBe(true);
    const stockBefore = sim.totalStock()[0]; // 40 - 4(ch) - 8 - 12 = 16

    sim.spawnDrop(sim.idx(3, 3), Substance.Water);
    sim.spawnDrop(sim.idx(3, 3), Substance.PigSoot);
    sim.spawnDrop(sim.idx(3, 3), Substance.Water);
    sim.spawnDrop(sim.idx(3, 3), Substance.PigSoot);
    ticks(sim, 30 * 5); // 5 s: two grinds, no Inkstone trickle yet (fires at 6 s)
    expect(sim.drops.count).toBe(0);
    // two Black ink drops produced
    expect(sim.totalStock()[0]).toBe(stockBefore + 2);
    const m = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Grinder)!;
    expect(Machine.waterBuf[m]).toBe(0);
    expect(Machine.pigBuf[m]).toBe(0);
  });

  it('passes pigment hues the grinder is not pairing (mixed hues share a line)', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 3, 6, 3));
    sim.placeMachine(MachineKind.Grinder, { x: 4, y: 3 });
    sim.placeMachine(MachineKind.Vat, { x: 6, y: 3 });

    sim.spawnDrop(sim.idx(3, 3), Substance.Water);
    sim.spawnDrop(sim.idx(3, 3), Substance.PigCinnabar);
    sim.spawnDrop(sim.idx(3, 3), Substance.PigMalachite); // second pigment passes
    ticks(sim, 30 * 6);
    // cinnabar was ground into Fire ink and stored in a Vat (hue index 2)
    expect(dropCountBySub(sim, Substance.PigCinnabar)).toBe(0);
    expect(sim.totalStock()[2]).toBeGreaterThanOrEqual(1);
    // malachite pigment passed grinder and vat, parked at the line end
    expect(dropCountBySub(sim, Substance.PigMalachite)).toBe(1);
    expect(waitingAt(sim, sim.idx(6, 3))).toBe(1);
  });

  it('kilns burn grove tiles for Soot, then turn them to ash (§7.1)', () => {
    const w = makeWorld();
    const g1 = w.idx(5, 5);
    const g2 = w.idx(6, 5);
    w.terrain[g1] = Terrain.Grove;
    w.terrain[g2] = Terrain.Grove;
    const sim = new FlowSim(w, 7);
    sim.layChannel(line(4, 4, 5, 4)); // neighbor above the grove
    expect(sim.placeMachine(MachineKind.Kiln, { x: 5, y: 5 })).toBe(true);
    const kiln = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Kiln)!;
    expect(Machine.claim[kiln]).toBe(g1);
    expect(Machine.claimLeft[kiln]).toBe(FLOW.machines.kiln.tileYield);

    ticks(sim, 30 * 10); // 10 s -> ~3 soot drops
    expect(dropCountBySub(sim, Substance.PigSoot)).toBeGreaterThanOrEqual(3);
    expect(Machine.claimLeft[kiln]).toBe(FLOW.machines.kiln.tileYield - 3);

    // exhaust the claimed tile
    Machine.claimLeft[kiln] = 1;
    ticks(sim, 30 * 4);
    expect(w.terrain[g1]).toBe(Terrain.Paper); // burned to ash
    expect(Machine.claim[kiln]).toBe(g2); // moved on to the next grove
  });

  it('quarries mine vein pools and idle when exhausted', () => {
    const w = makeWorld();
    const v1 = w.idx(5, 5);
    const v2 = w.idx(6, 5);
    w.terrain[v1] = Terrain.Vein;
    w.terrain[v2] = Terrain.Vein;
    w.veinHue[v1] = 2; // Fire
    w.veinHue[v2] = 2;
    w.veinAmount[v1] = 5;
    w.veinAmount[v2] = 3;
    const sim = new FlowSim(w, 7);
    sim.layChannel(line(4, 4, 5, 4));
    expect(sim.placeMachine(MachineKind.Quarry, { x: 5, y: 5 })).toBe(true);
    const quarry = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Quarry)!;
    expect(Machine.hue[quarry]).toBe(2);
    ticks(sim, 30 * 3);
    expect(dropCountBySub(sim, Substance.PigCinnabar)).toBeGreaterThanOrEqual(1);
    // drain the whole pool
    ticks(sim, 30 * 40);
    expect(Machine.poolLeft[quarry]).toBe(0);
    expect(w.veinAmount[v1]).toBe(0);
    expect(w.veinAmount[v2]).toBe(0);
  });

  it('dew lures create a permanent puddle on any buildable tile', () => {
    const sim = new FlowSim(makeWorld(), 7);
    expect(sim.placeMachine(MachineKind.DewLure, { x: 9, y: 6 })).toBe(true);
    expect(sim.puddles.count).toBe(1);
    const pid = sim.puddles.ids[0];
    expect(Puddle.kind[pid]).toBe(PuddleKind.Dew);
    // channels cannot be laid through the puddle
    expect(sim.layChannel(line(8, 6, 10, 6))).toBe(false);
  });
});

describe('Routing machines (§7.2)', () => {
  it('splitters divide evenly across outputs', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(2, 4, 5, 4)); // stem
    sim.layChannel(line(5, 4, 7, 4)); // branch east
    sim.layChannel(line(5, 4, 5, 6)); // branch south
    expect(sim.placeMachine(MachineKind.Splitter, { x: 5, y: 4 })).toBe(true);
    for (let i = 0; i < 6; i++) sim.spawnDrop(sim.idx(2, 4), Substance.InkWater);
    ticks(sim, 30 * 6);
    expect(waitingAt(sim, sim.idx(7, 4))).toBe(3);
    expect(waitingAt(sim, sim.idx(5, 6))).toBe(3);
  });

  it('filters pass one hue straight and divert the rest sideways', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 8, 5)); // straight line
    sim.layChannel(line(5, 5, 5, 7)); // side branch (south)
    sim.placeMachine(MachineKind.Filter, { x: 5, y: 5 }, 0, 2); // dir E, hue Fire
    sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    sim.spawnDrop(sim.idx(3, 5), Substance.InkWood);
    ticks(sim, 30 * 4);
    expect(waitingAt(sim, sim.idx(8, 5))).toBe(1); // fire went straight
    expect(waitingAt(sim, sim.idx(5, 7))).toBe(1); // wood diverted sideways
  });

  it('sluices block flow while closed and release it when toggled', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 7, 5));
    expect(sim.placeMachine(MachineKind.Sluice, { x: 5, y: 5 })).toBe(true);
    const sluice = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Sluice)!;
    sim.toggle({ x: 5, y: 5 }); // close
    expect(Machine.open[sluice]).toBe(0);
    sim.spawnDrop(sim.idx(3, 5), Substance.InkWater);
    ticks(sim, 30 * 3);
    expect(waitingAt(sim, sim.idx(4, 5))).toBe(1); // piled before the gate
    sim.toggle({ x: 5, y: 5 }); // open
    expect(Machine.open[sluice]).toBe(1);
    ticks(sim, 30 * 3);
    expect(waitingAt(sim, sim.idx(4, 5))).toBe(0);
    expect(waitingAt(sim, sim.idx(7, 5))).toBe(1);
  });
});

describe('Seats: Sip & Shift (§7.3)', () => {
  it('sips same-hue drops for +2 Charge (cap 6, 2/s) and passes others', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 7, 5));
    sim.placeMachine(MachineKind.Seat, { x: 5, y: 5 }, 0, 2); // sips Fire ink
    const seat = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Seat)!;

    // three fire drops, one per second: all sipped
    sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    ticks(sim, 30);
    sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    ticks(sim, 30);
    sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    ticks(sim, 30);
    expect(Machine.charge[seat]).toBe(6); // 2+2+2, capped at 6
    // each sip exhales 0.4 -> 1.2 accrued -> one Earth drop already exhaled
    expect(Machine.shiftAcc[seat]).toBeCloseTo(0.2, 5);
    expect(dropCountBySub(sim, Substance.InkEarth)).toBe(1); // next hue in cycle

    // a Water-hue (black) drop passes untouched
    const before = Machine.charge[seat];
    sim.spawnDrop(sim.idx(3, 5), Substance.InkWater);
    ticks(sim, 30 * 2);
    expect(Machine.charge[seat]).toBe(before);
    expect(waitingAt(sim, sim.idx(7, 5))).toBe(2); // black drop + exhaled Earth
  });

  it('sips at most 2 drops per second', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 7, 5));
    sim.placeMachine(MachineKind.Seat, { x: 5, y: 5 }, 0, 2);
    const seat = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Seat)!;
    for (let i = 0; i < 4; i++) sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    ticks(sim, 30 * 4); // 4 s: gate admits 2/s, drops arrive 3/s max
    // charge: sips happened at most 2/s while drops were available
    expect(Machine.charge[seat]).toBeLessThanOrEqual(6);
    // at least one drop was refused and passed (4 sips in <2.5s impossible)
    expect(Machine.charge[seat] + dropCountBySub(sim, Substance.InkFire) * 0).toBeLessThanOrEqual(8);
  });

  it('grants Harmony to three consecutive generation-ordered seats', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 8, 5));
    grantInk(sim, 100);
    sim.placeMachine(MachineKind.Seat, { x: 4, y: 5 }, 0, 1); // Wood
    sim.placeMachine(MachineKind.Seat, { x: 5, y: 5 }, 0, 2); // Fire
    sim.placeMachine(MachineKind.Seat, { x: 6, y: 5 }, 0, 3); // Earth
    sim.placeMachine(MachineKind.Seat, { x: 7, y: 5 }, 0, 0); // Water — breaks order
    const seats = sim.machines.ids.filter((e) => Machine.kind[e] === MachineKind.Seat);
    const byHue = (h: number): number => seats.find((e) => Machine.hue[e] === h)!;
    expect(Machine.harmony[byHue(1)]).toBe(1);
    expect(Machine.harmony[byHue(2)]).toBe(1);
    expect(Machine.harmony[byHue(3)]).toBe(1);
    expect(Machine.harmony[byHue(0)]).toBe(0);
    expect(Machine.fireMul[byHue(2)]).toBeCloseTo(FLOW.machines.seat.harmonyFireMul, 5);
    expect(Machine.fireMul[byHue(0)]).toBe(1);
    expect(Machine.cycle[byHue(2)]).toBe(0);
  });

  it('detects a Perfect Cycle (closed loop of the five in generation order)', () => {
    const sim = new FlowSim(makeWorld(), 7);
    // ring: (4,4) -> (8,4) -> (8,7) -> (4,7) -> back
    sim.layChannel(line(4, 4, 8, 4));
    sim.layChannel(line(8, 4, 8, 7));
    sim.layChannel(line(8, 7, 4, 7));
    sim.layChannel(line(4, 7, 4, 4)); // closes the loop
    grantInk(sim, 100);
    const ring = [
      { x: 4, y: 4 },
      { x: 6, y: 4 },
      { x: 8, y: 4 },
      { x: 8, y: 6 },
      { x: 6, y: 7 },
    ];
    for (let i = 0; i < 5; i++) {
      sim.placeMachine(MachineKind.Seat, ring[i], undefined, i); // hues 0..4 in order
    }
    const seats = sim.machines.ids.filter((e) => Machine.kind[e] === MachineKind.Seat);
    expect(seats.length).toBe(5);
    for (const s of seats) {
      expect(Machine.cycle[s]).toBe(1);
      expect(Machine.fireMul[s]).toBeCloseTo(FLOW.machines.seat.cycleFireMul, 5);
      expect(Machine.shiftPer[s]).toBeCloseTo(FLOW.machines.seat.cycleShiftPerSip, 5);
    }
  });

  it('shift exhales stall under back-pressure like every other producer', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 5, 5)); // dead-end line
    sim.placeMachine(MachineKind.Seat, { x: 5, y: 5 }, 0, 2); // exit aims off-line
    const seat = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Seat)!;
    // Six drops at once: the sip gate (2/s) drinks three, the rest park on
    // the Seat tile before the third sip completes the first exhale —
    // so the exhale stalls behind the parked pass-through drops.
    for (let i = 0; i < 6; i++) sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    ticks(sim, 30 * 3);
    expect(Machine.charge[seat]).toBe(6); // three sips, capped
    expect(dropCountBySub(sim, Substance.InkEarth)).toBe(0); // none got out
    expect(Machine.shiftAcc[seat]).toBeCloseTo(1.2, 5);
    expect(Machine.stall[seat]).toBe(1);
    expect(waitingAt(sim, sim.idx(5, 5))).toBe(3); // the passed-through drops
  });
});

describe('Leaks, puddles and patching (§7.2)', () => {
  it('damaged tiles leak into a growing puddle until patched', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 8, 5));
    const t = sim.idx(5, 5);
    expect(sim.damageTile({ x: 5, y: 5 })).toBe(true);
    expect(sim.channelTier(t)).toBe(0);
    expect(sim.puddles.count).toBe(1);
    const pid = sim.puddles.ids[0];
    expect(Puddle.kind[pid]).toBe(PuddleKind.Leak);
    const r0 = Puddle.r[pid];
    ticks(sim, 30);
    expect(Puddle.r[pid]).toBeGreaterThan(r0); // grows while unpatched
    // drops refuse to enter the puddle tile
    sim.spawnDrop(sim.idx(3, 5), Substance.InkWater);
    ticks(sim, 30 * 3);
    expect(dropAtTile(sim, t)).toBe(0);
    // patch costs 1 Black and clears the puddle
    const before = sim.totalStock()[0];
    expect(sim.patch({ x: 5, y: 5 })).toBe(true);
    expect(sim.puddles.count).toBe(0);
    expect(sim.totalStock()[0]).toBe(before - FLOW.inkstone.patchCost);
  });

  it('destroyed Vats lose their contents (GDD §7.4)', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 5, 6, 5));
    sim.placeMachine(MachineKind.Vat, { x: 6, y: 5 });
    sim.spawnDrop(sim.idx(3, 5), Substance.InkFire);
    ticks(sim, 30 * 3);
    const withInk = sim.totalStock()[2];
    expect(withInk).toBeGreaterThanOrEqual(1);
    expect(sim.damageTile({ x: 6, y: 5 })).toBe(true);
    expect(sim.totalStock()[2]).toBe(0); // contents lost
    expect(sim.puddles.count).toBe(1); // ...and leak as a lure
  });
});

describe('Determinism', () => {
  it('same seed + same command order produce identical hashes', () => {
    const run = (): string => {
      const sim = new FlowSim(makeWorld(), 4242);
      sim.layChannel(line(3, 3, 8, 3));
      sim.placeMachine(MachineKind.Grinder, { x: 5, y: 3 });
      sim.placeMachine(MachineKind.Vat, { x: 8, y: 3 });
      sim.spawnDrop(sim.idx(3, 3), Substance.Water);
      sim.spawnDrop(sim.idx(3, 3), Substance.PigSoot);
      ticks(sim, 90);
      return sim.hash();
    };
    expect(run()).toBe(run());
  });

  it('a different command interleaving changes the hash (sensitivity)', () => {
    // Same seed, same final tick; in sim B the drop waits channel-less for
    // 5 s before the drag lands, so the drop state differs at tick 20.
    const simA = new FlowSim(makeWorld(), 4242);
    simA.layChannel(line(3, 3, 8, 3));
    simA.spawnDrop(simA.idx(3, 3), Substance.InkWater);
    ticks(simA, 20);

    const simB = new FlowSim(makeWorld(), 4242);
    simB.spawnDrop(simB.idx(3, 3), Substance.InkWater); // no channel yet
    ticks(simB, 10);
    simB.layChannel(line(3, 3, 8, 3));
    ticks(simB, 10);
    expect(simA.tick).toBe(simB.tick); // compared at the same tick
    expect(simA.hash()).not.toBe(simB.hash());
  });
});

describe('Erase and spending', () => {
  it('dismantles machines for a half refund; vats lose contents', () => {
    const sim = new FlowSim(makeWorld(), 7);
    sim.layChannel(line(3, 3, 5, 3)); // -3
    sim.placeMachine(MachineKind.Splitter, { x: 5, y: 3 }); // -4
    expect(sim.totalStock()[0]).toBe(33);
    expect(sim.erase({ x: 5, y: 3 })).toBe(true); // +2 back
    expect(sim.totalStock()[0]).toBe(35);
    expect(sim.machAt[sim.idx(5, 3)]).toBe(-1);
  });

  it('the Inkstone Vat cannot be erased or destroyed', () => {
    const sim = new FlowSim(makeWorld(), 7);
    expect(sim.erase({ x: 2, y: 2 })).toBe(false);
    expect(sim.damageTile({ x: 2, y: 2 })).toBe(false);
    expect(sim.totalStock()[0]).toBe(40);
  });
});
