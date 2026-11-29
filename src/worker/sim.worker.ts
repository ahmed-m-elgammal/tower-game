/**
 * Drop-flow Web Worker (GDD §18.2): the whole flow economy ticks off the main
 * thread. The worker owns a FlowSim + FixedStepLoop, applies build commands
 * at tick boundaries, and posts a snapshot after every fixed step.
 *
 * Determinism is preserved because the sim never reads wall clocks for
 * gameplay: the loop only batches `advance(dtMs)` calls; tick content is a
 * pure function of (seed, command log). Tests and nightly bots run the same
 * FlowSim inline (see simClient's fallback) and must produce identical hashes.
 */

import { FixedStepLoop } from '../sim/loop';
import { FlowSim, type Command } from '../sim/flow';
import { World } from '../sim/world';

export interface WorkerInit {
  type: 'init';
  seed: number;
  width: number;
  height: number;
  terrain: Uint8Array;
  elevation: Uint8Array;
  veinHue: Uint8Array;
  veinAmount: Uint16Array;
  groveAmount: Uint16Array;
}

export interface WorkerRequest {
  type: 'command';
  command: Command;
}

export interface WorkerReset {
  type: 'reset';
  init: WorkerInit;
}

type Incoming = WorkerRequest | WorkerReset | WorkerInit;

let sim: FlowSim | null = null;
let loop: FixedStepLoop | null = null;
let last = 0;
let interval: ReturnType<typeof setInterval> | null = null;

function startLoop(): void {
  last = performance.now();
  // Pump at ~60 Hz; the fixed-step loop batches into 30 Hz ticks.
  interval = setInterval(() => {
    if (!loop) return;
    const now = performance.now();
    loop.advance(Math.min(200, now - last));
    last = now;
  }, 1000 / 60);
}

function stopLoop(): void {
  if (interval) clearInterval(interval);
  interval = null;
}

function bootstrap(init: WorkerInit): void {
  const world = new World(init.width, init.height);
  // Copy the generated Panel arrays (typed-array clone from postMessage).
  world.terrain.set(init.terrain);
  world.elevation.set(init.elevation);
  world.veinHue.set(init.veinHue);
  world.veinAmount.set(init.veinAmount);
  world.groveAmount.set(init.groveAmount);

  sim = new FlowSim(world, init.seed);
  loop = new FixedStepLoop({
    stepHz: 30,
    maxCatchUpSteps: 5,
    onTick() {
      sim!.step();
      const snapshot = sim!.snapshot();
      (self as unknown as Worker).postMessage({ type: 'snapshot', snapshot });
    },
  });
  startLoop();
}

self.onmessage = (e: MessageEvent<Incoming>): void => {
  const msg = e.data;
  if (msg.type === 'init') {
    bootstrap(msg);
  } else if (msg.type === 'reset') {
    stopLoop();
    loop = null;
    sim = null;
    bootstrap(msg.init);
  } else if (msg.type === 'command') {
    sim?.enqueue(msg.command);
  }
};
