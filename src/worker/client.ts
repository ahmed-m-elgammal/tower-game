/**
 * Sim client: talks to the flow-sim Web Worker when available and falls back
 * to an inline FlowSim (same class, same tick order — identical hashes) when
 * workers are unavailable (tests, headless bots, exotic browsers).
 *
 * Presentation interpolates between the last two snapshots: `interp(alpha)`
 * returns smoothed drop positions for the renderer.
 */

import { FixedStepLoop } from '../sim/loop';
import { FlowSim, type Command, type FlowSnapshot } from '../sim/flow';
import type { World } from '../sim/world';

export interface SimClient {
  /** Queue a build command (applied at the next tick boundary). */
  send(command: Command): void;
  /** Latest snapshot from the sim. */
  readonly latest: FlowSnapshot | null;
  /** Previous snapshot for interpolation. */
  readonly previous: FlowSnapshot | null;
  /** Latest channel arrays (shipped on structure change, cached here). */
  readonly channels: Uint8Array | null;
  /** Drop positions interpolated at alpha — world tile-space xy pairs. */
  interpolatedXY(alpha: number): Float32Array;
  /** Direct access for the inline fallback (tests, debug hooks). */
  readonly inline: FlowSim | null;
  dispose(): void;
}

function makeWorkerInit(world: World, seed: number): {
  type: 'init';
  seed: number;
  width: number;
  height: number;
  terrain: Uint8Array;
  elevation: Uint8Array;
  veinHue: Uint8Array;
  veinAmount: Uint16Array;
  groveAmount: Uint16Array;
} {
  return {
    type: 'init',
    seed,
    width: world.width,
    height: world.height,
    terrain: world.terrain.slice(),
    elevation: world.elevation.slice(),
    veinHue: world.veinHue.slice(),
    veinAmount: world.veinAmount.slice(),
    groveAmount: world.groveAmount.slice(),
  };
}

export function createSimClient(world: World, seed: number, onWorkerError?: () => void): SimClient {
  let worker: Worker | null = null;
  let inline: FlowSim | null = null;
  let inlineLoop: FixedStepLoop | null = null;
  let latest: FlowSnapshot | null = null;
  let previous: FlowSnapshot | null = null;
  let channels: Uint8Array | null = null;
  const pending: Command[] = [];
  let raf = 0;
  let lastInline = 0;

  /** Snapshot pipeline: merge channel arrays into a stable cache. */
  function adopt(snapshot: FlowSnapshot): void {
    previous = latest;
    latest = snapshot;
    if (snapshot.chan && snapshot.chanDir) channels = snapshot.chan;
    else if (snapshot.chan) channels = snapshot.chan;
    for (const cmd of pending.splice(0, pending.length)) {
      if (worker) worker.postMessage({ type: 'command', command: cmd });
      else if (inline) inline.enqueue(cmd);
    }
  }

  const init = makeWorkerInit(world, seed);

  // Try the worker; on any failure fall back to the inline sim permanently.
  try {
    worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = () => {
      worker = null;
      onWorkerError?.();
      startInline();
    };
    worker.onmessage = (e: MessageEvent) => {
      const msg = e.data as { type: string; snapshot?: FlowSnapshot };
      if (msg.type === 'snapshot' && msg.snapshot) {
        adopt(msg.snapshot);
      }
    };
    worker.postMessage(init);
  } catch {
    worker = null;
    startInline();
  }

  function startInline(): void {
    if (inline) return;
    inline = new FlowSim(world, seed);
    inlineLoop = new FixedStepLoop({
      stepHz: 30,
      maxCatchUpSteps: 5,
      onTick() {
        inline!.step();
      },
    });
    lastInline = performance.now();
    const pump = (now: number): void => {
      const dt = Math.min(200, now - lastInline);
      lastInline = now;
      inlineLoop!.advance(dt);
      // Inline mode snapshots once per frame after ticking.
      adopt(inline!.snapshot());
      raf = requestAnimationFrame(pump);
    };
    raf = requestAnimationFrame(pump);
  }

  return {
    send(command: Command): void {
      if (worker) {
        // Commands queue until the first snapshot confirms the worker lives;
        // afterwards they forward immediately.
        if (latest) worker.postMessage({ type: 'command', command });
        else pending.push(command);
      } else if (inline) {
        inline.enqueue(command);
      } else {
        pending.push(command);
      }
    },
    get latest(): FlowSnapshot | null {
      return latest;
    },
    get previous(): FlowSnapshot | null {
      return previous;
    },
    get channels(): Uint8Array | null {
      return channels;
    },
    interpolatedXY(alpha: number): Float32Array {
      if (!latest) return new Float32Array(0);
      const cur = latest.dropXY;
      const prev = previous && previous.tick === latest.tick - 1 ? previous.dropXY : null;
      if (!prev || prev.length !== cur.length) return cur;
      const out = new Float32Array(cur.length);
      for (let i = 0; i < cur.length; i++) out[i] = prev[i] + (cur[i] - prev[i]) * alpha;
      return out;
    },
    get inline(): FlowSim | null {
      return inline;
    },
    dispose(): void {
      if (worker) worker.terminate();
      if (raf) cancelAnimationFrame(raf);
      worker = null;
      inline = null;
      inlineLoop = null;
      latest = null;
      previous = null;
    },
  };
}
