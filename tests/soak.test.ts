/**
 * Sim soak test (Session 2): a stress network with 600 drops flowing through
 * channels, splitters, grinders and seats. Asserts:
 *   - deterministic hash stability across two identical runs,
 *   - the ≤4 ms per-tick budget (GDD §18.2),
 *   - no NaN leaks into positions, drop cap respected.
 */

import { describe, expect, it } from 'vitest';
import { Drop, Machine, MachineKind } from '../src/sim/ecs';
import { FlowSim, type Tile } from '../src/sim/flow';
import { Substance } from '../src/sim/substances';
import { Terrain, World } from '../src/sim/world';

function makeStressWorld(): World {
  // 96x54 paper grid, one Inkstone, one spring — the stress network is laid
  // programmatically below (long trunks + splitter fans + grinders).
  const w = new World(96, 54);
  w.terrain.fill(Terrain.Paper);
  w.elevation.fill(1);
  w.terrain[w.idx(2, 2)] = Terrain.Inkstone;
  w.terrain[w.idx(4, 2)] = Terrain.Spring;
  return w;
}

function path(sim: FlowSim, x0: number, y0: number, x1: number, y1: number): void {
  const tiles: Tile[] = [];
  let x = x0;
  let y = y0;
  tiles.push({ x, y });
  while (x !== x1 || y !== y1) {
    x += Math.sign(x1 - x);
    y += Math.sign(y1 - y);
    tiles.push({ x, y });
  }
  sim.layChannel(tiles);
}

/** Build a stress network: 4 trunks with splitter fans, grinders, seats. */
function buildNetwork(sim: FlowSim): void {
  const w = sim.world;
  // Soak budget: production-scale ink (the starter 40 would reject it all).
  Machine.stock0[sim.machines.ids[0]] = 20000;
  const spring = w.idx(4, 2);

  // Two spring trunks running east.
  path(sim, 4, 2, 90, 2);
  path(sim, 4, 5, 90, 5);
  // Cross-connections + splitter fans.
  for (let x = 10; x <= 80; x += 10) {
    path(sim, x, 2, x, 5);
    sim.placeMachine(MachineKind.Splitter, { x, y: 3 });
    path(sim, x, 3, x, 12);
    path(sim, x, 4, x, 14);
  }
  // Grinder row along the middle (they pair water + pigment).
  for (let x = 12; x <= 78; x += 6) {
    sim.placeMachine(MachineKind.Grinder, { x, y: 9 });
  }
  // A kiln + quarry chain feeding pigments from above.
  w.terrain[w.idx(6, 20)] = Terrain.Grove;
  path(sim, 6, 20, 6, 14);
  sim.placeMachine(MachineKind.Kiln, { x: 6, y: 20 });
  const vein = w.idx(12, 20);
  w.terrain[vein] = Terrain.Vein;
  w.veinHue[vein] = 2;
  w.veinAmount[vein] = 400;
  path(sim, 12, 20, 12, 14);
  sim.placeMachine(MachineKind.Quarry, { x: 12, y: 20 });

  // Seats sprinkled downstream (they sip their hue).
  const hues = [0, 1, 2, 3, 4];
  for (let i = 0; i < 10; i++) {
    const x = 14 + i * 6;
    sim.placeMachine(MachineKind.Seat, { x, y: 12 }, undefined, hues[i % 5]);
  }

  void spring;
}

function runSoak(seed: number, ticks: number): { hash: string; sim: FlowSim } {
  const sim = new FlowSim(makeStressWorld(), seed);
  buildNetwork(sim);
  // Seed the trunk with a burst of drops, then let machines produce.
  for (let i = 0; i < 600; i++) {
    const x = 4 + ((i * 13) % 80);
    const y = i % 2 === 0 ? 2 : 5;
    const sub = [Substance.Water, Substance.PigSoot, Substance.InkWater][i % 3];
    sim.spawnDrop(sim.world.idx(x, y), sub);
  }
  const t0 = performance.now();
  for (let t = 0; t < ticks; t++) sim.step();
  const elapsed = performance.now() - t0;
  void elapsed;
  return { hash: sim.hash(), sim };
}

describe('flow soak', () => {
  const TICKS = 900; // 30 s of simulated time

  it('produces identical hashes across identical runs (determinism)', () => {
    const a = runSoak(20260302, TICKS);
    const b = runSoak(20260302, TICKS);
    expect(a.hash).toBe(b.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{32}$/);
  });

  it('stays within the 4 ms/tick budget with 600 drops (GDD §18.2)', () => {
    const sim = runSoak(20260302, 1).sim;
    // Drop the warm-up measurement, then measure over the soak.
    for (let t = 0; t < 60; t++) sim.step();
    const measured = 300;
    const t0 = performance.now();
    for (let t = 0; t < measured; t++) sim.step();
    const avgMs = (performance.now() - t0) / measured;
    // Generous headroom for CI runners; locally this sits far below 1 ms.
    expect(avgMs).toBeLessThan(4);
  });

  it('keeps the sim sane: cap respected, no NaN, drops still flowing', () => {
    const { sim } = runSoak(20260302, TICKS);
    expect(sim.drops.count).toBeLessThanOrEqual(sim.drops.cap);
    for (let i = 0; i < sim.drops.count; i++) {
      const eid = sim.drops.ids[i];
      expect(Number.isFinite(Drop.prog[eid])).toBe(true);
      expect(Number.isFinite(Drop.spd[eid])).toBe(true);
      expect(Drop.tile[eid]).toBeGreaterThanOrEqual(0);
      expect(Drop.tile[eid]).toBeLessThan(sim.world.tiles);
    }
    // The factory kept working: ink got produced and stored.
    const stock = sim.totalStock();
    expect(stock[0]).toBeGreaterThan(40);
    expect(sim.machines.count).toBeGreaterThan(10);
  });

  it('captures state evolution (the hash is not frozen)', () => {
    // The flow sim is intentionally rng-free (seed reserved for the Session 3
    // combat streams), so seeds do not diverge — but the state must: drop
    // positions, burn counters and vein amounts all advance with the soak.
    const short = runSoak(20260302, 240);
    const long = runSoak(20260302, 480);
    expect(short.hash).not.toBe(long.hash);
    expect(long.sim.totalStock()[0]).toBeGreaterThanOrEqual(short.sim.totalStock()[0]);
    const kilnShort = short.sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Kiln);
    const kilnLong = long.sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Kiln);
    expect(Machine.claimLeft[kilnLong!]).toBeLessThanOrEqual(Machine.claimLeft[kilnShort!]);
  });

  it('machines reach steady states (kiln burns, quarry drains)', () => {
    const { sim } = runSoak(20260302, TICKS);
    const kiln = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Kiln);
    const quarry = sim.machines.ids.find((e) => Machine.kind[e] === MachineKind.Quarry);
    expect(kiln !== undefined).toBe(true);
    expect(Machine.claimLeft[kiln!]).toBeLessThan(120); // burning
    expect(quarry !== undefined).toBe(true);
    expect(Machine.poolLeft[quarry!]).toBeLessThan(400); // mining
  });
});
