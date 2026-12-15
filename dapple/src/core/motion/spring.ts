// A spring from 0 to 1 as a closed-form function of seconds, so `draw` can
// ask where it is at any moment without stepping it: start one at a click by
// recording the click's time, then `spring(t - clickedAt)`. Tuned by feel
// with `bounce` and `visualDuration`, as Motion and SwiftUI do: stiffness
// `(2π / (1.2 · visualDuration))²`, damping ratio `1 - bounce` (or
// `1 / (1 + bounce)` when `bounce` is negative), mass 1.
import { SketchUsageError } from "../errors.js";

/** How a spring feels. `bounce` in (-1, 1): 0 is critically damped, higher overshoots more, negative is sluggish. */
export interface SpringConfig {
  readonly bounce?: number;
  /** Seconds until it looks like it has arrived; the bounce settles after. */
  readonly visualDuration?: number;
  /** Starting speed, in progress units (the 0..1 distance) per second. */
  readonly velocity?: number;
}

const DEFAULT_BOUNCE = 0.25;
const DEFAULT_VISUAL = 0.4;
/** Settled: within this of 1 ... */
const SETTLE_POS = 0.001;
/** ... and slower than this, per second. */
const SETTLE_VEL = 0.01;

interface Solved {
  /** Displacement from rest (x - 1) and its rate, at `t`. */
  readonly at: (t: number) => { y: number; v: number };
  /** An upper bound on |y| and on |v| at `t`, nonincreasing from `peak` on. */
  readonly bound: (t: number) => { y: number; v: number };
  /** When the bound starts falling for good. */
  readonly peak: number;
  /** For an underdamped spring the bound is one exponential: its decay rate and the two amplitudes, for an exact answer. */
  readonly envelope?: { readonly rate: number; readonly y: number; readonly v: number };
}

function solve(cfg: SpringConfig): Solved {
  return solveFrom(cfg, { y0: -1, v0: cfg.velocity ?? 0 });
}

/** The spring's motion from displacement `y0` (position minus target) and velocity `v0`. */
function solveFrom(cfg: SpringConfig, start: { readonly y0: number; readonly v0: number }): Solved {
  const bounce = cfg.bounce ?? DEFAULT_BOUNCE;
  const visual = cfg.visualDuration ?? DEFAULT_VISUAL;
  if (!(bounce > -1 && bounce < 1)) throw new SketchUsageError({ detail: `spring: bounce must be between -1 and 1, not including them (got ${bounce})` });
  if (!(visual > 0) || !Number.isFinite(visual)) throw new SketchUsageError({ detail: `spring: visualDuration must be a positive number of seconds (got ${visual})` });
  const w0 = (2 * Math.PI) / (1.2 * visual);
  const zeta = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce);
  const { y0, v0 } = start;
  if (!Number.isFinite(v0) || !Number.isFinite(y0)) throw new SketchUsageError({ detail: `spring: velocity and position must be finite numbers (got ${v0}, ${y0})` });
  if (Math.abs(zeta - 1) < 1e-9) {
    // Critically damped: y = (y0 + k t) e^(-w0 t).
    const k = v0 + w0 * y0;
    return {
      at: (t) => {
        const e = Math.exp(-w0 * t);
        return { y: (y0 + k * t) * e, v: (k - w0 * (y0 + k * t)) * e };
      },
      bound: (t) => {
        const e = Math.exp(-w0 * t);
        return { y: (Math.abs(y0) + Math.abs(k) * t) * e, v: (Math.abs(k) + w0 * Math.abs(y0) + w0 * Math.abs(k) * t) * e };
      },
      // (a + b t) e^(-w0 t) peaks at t = 1/w0 - a/b; both bounds have that form.
      peak: Math.max(0, k === 0 ? 0 : 1 / w0 - Math.abs(y0) / Math.abs(k), k === 0 ? 0 : 1 / w0 - (Math.abs(k) + w0 * Math.abs(y0)) / (w0 * Math.abs(k))),
    };
  }
  if (zeta < 1) {
    // Underdamped: y = e^(-zeta w0 t) (y0 cos(wd t) + B sin(wd t)).
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const decay = zeta * w0;
    const b = (v0 + decay * y0) / wd;
    const amp = Math.hypot(y0, b);
    return {
      at: (t) => {
        const e = Math.exp(-decay * t);
        const c = Math.cos(wd * t);
        const s = Math.sin(wd * t);
        return { y: e * (y0 * c + b * s), v: e * (-decay * (y0 * c + b * s) + wd * (-y0 * s + b * c)) };
      },
      bound: (t) => {
        const e = Math.exp(-decay * t);
        return { y: amp * e, v: amp * (decay + wd) * e };
      },
      peak: 0,
      envelope: { rate: decay, y: amp, v: amp * (decay + wd) },
    };
  }
  // Overdamped: y = c1 e^(r1 t) + c2 e^(r2 t).
  const root = Math.sqrt(zeta * zeta - 1);
  // The slow root as -w0 / (zeta + root): the same value as -w0 (zeta - root) without cancelling to 0 when zeta is large.
  const r1 = -w0 / (zeta + root);
  const r2 = -w0 * (zeta + root);
  const c2 = (v0 - r1 * y0) / (r2 - r1);
  const c1 = y0 - c2;
  return {
    at: (t) => ({ y: c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t), v: c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t) }),
    bound: (t) => ({ y: Math.abs(c1) * Math.exp(r1 * t) + Math.abs(c2) * Math.exp(r2 * t), v: Math.abs(c1 * r1) * Math.exp(r1 * t) + Math.abs(c2 * r2) * Math.exp(r2 * t) }),
    // Sums of falling exponentials: falling from the start.
    peak: 0,
  };
}

/** A spring's progress from 0 toward 1, `t` seconds after it started; 0 before. It may overshoot past 1 and come back. */
export function spring(...args: [t: number, cfg?: SpringConfig]): number {
  const [t, cfg] = args;
  const s = solve(cfg ?? {});
  if (t <= 0) return 0;
  return 1 + s.at(t).y;
}

/**
 * Seconds after which the spring stays within 0.001 of 1 and moves slower
 * than 0.01 per second: a safe time to start what comes next. It is an upper
 * bound from the decay envelope, so it can be a little late, never early.
 */
export function springSettle(cfg?: SpringConfig): number {
  const s = solve(cfg ?? {});
  if (s.envelope !== undefined) {
    // One exponential: solve for when it drops under each threshold.
    const { rate, y, v } = s.envelope;
    return Math.max(0, Math.log(y / SETTLE_POS) / rate, Math.log(v / SETTLE_VEL) / rate);
  }
  const ok = (t: number): boolean => {
    const b = s.bound(t);
    return b.y < SETTLE_POS && b.v < SETTLE_VEL;
  };
  // Past its peak the bound only falls, so `ok` turns true once and stays true:
  // double until it holds, then bisect to the first moment it does.
  let lo = s.peak;
  if (ok(lo)) return lo;
  let hi = Math.max(lo * 2, 1);
  while (!ok(hi)) {
    lo = hi;
    hi *= 2;
    if (!Number.isFinite(hi)) throw new SketchUsageError({ detail: "springSettle: this spring never settles" });
  }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** A spring's state in a `Model`: where it is and how fast it is moving (units per second). */
export interface SpringState {
  readonly x: number;
  readonly v: number;
}

/**
 * One step of a spring that keeps its state in the model, for targets that
 * move: something following the pointer, a card let go mid-fling, a value
 * re-aimed before it settles. Call it on each tick with the step's length in
 * seconds (`1 / TICKS_PER_SECOND` in the browser, `1 / tickRate` for a run
 * with `--tick-rate`). The velocity comes from `s.v`, so a
 * change of target never jolts. Each step is the spring's exact motion over
 * `dt`, so the result does not drift with the step size.
 */
export function springStep(...args: [s: SpringState, a: SpringConfig & { readonly target: number }, dt: number]): SpringState {
  const [s, a, dt] = args;
  const motion = solveFrom(a, { y0: s.x - a.target, v0: s.v });
  const { y, v } = motion.at(dt);
  return { x: a.target + y, v };
}
