/**
 * Fixed-step deterministic simulation loop (GDD §18.1: custom deterministic
 * fixed-step at 30 Hz). Headless-safe: no DOM, no wall-clock reads — callers
 * feed `advance(dtMs)` from rAF (client) or a script (tests, nightly bots).
 *
 * Rendering interpolates between ticks using the returned alpha, so visuals
 * stay smooth while the sim remains reproducible.
 */

export interface FixedStepLoopOptions {
  /** Simulation frequency. Default 30 (GDD §18.1). */
  stepHz?: number;
  /** Max ticks per `advance` before the backlog is dropped. Default 5. */
  maxCatchUpSteps?: number;
  /** Called once per fixed tick. */
  onTick: () => void;
  /** Called after stepping with interpolation alpha in [0, 1). */
  onRender?: (alpha: number) => void;
}

export class FixedStepLoop {
  readonly stepMs: number;
  tickCount = 0;

  private readonly maxCatchUp: number;
  private readonly onTick: () => void;
  private readonly onRender?: (alpha: number) => void;
  private acc = 0;

  constructor(opts: FixedStepLoopOptions) {
    const hz = opts.stepHz ?? 30;
    if (hz <= 0) throw new Error(`FixedStepLoop: stepHz must be > 0, got ${hz}`);
    this.stepMs = 1000 / hz;
    this.maxCatchUp = opts.maxCatchUpSteps ?? 5;
    this.onTick = opts.onTick;
    this.onRender = opts.onRender;
  }

  /**
   * Feed elapsed wall time in ms. Executes 0..maxCatchUp fixed ticks and then
   * `onRender(alpha)`. Returns the number of ticks executed.
   */
  advance(dtMs: number): number {
    if (dtMs < 0) throw new Error(`FixedStepLoop: negative dt ${dtMs}`);
    let steps = 0;
    if (dtMs > 0) {
      this.acc += dtMs;
      steps = Math.floor(this.acc / this.stepMs);
      if (steps > this.maxCatchUp) {
        // Slow frame: drop the backlog instead of spiraling.
        steps = this.maxCatchUp;
        this.acc = 0;
      } else {
        this.acc -= steps * this.stepMs;
      }
      for (let s = 0; s < steps; s++) {
        this.onTick();
        this.tickCount++;
      }
    }
    this.onRender?.(this.acc / this.stepMs);
    return steps;
  }

  /** Drop pending time (e.g. after a load screen). */
  reset(): void {
    this.acc = 0;
  }

  /** Interpolation alpha in [0, 1). */
  get alpha(): number {
    return this.acc / this.stepMs;
  }
}
