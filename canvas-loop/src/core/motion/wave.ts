// Things that repeat: which pass of a loop `t` is in, and waves for bobbing,
// swaying, flickering and hopping. Periods and phases are in seconds and
// periods; give each item its own phase so a crowd doesn't move in step.
import { SketchUsageError } from "../errors.js";
import { mod } from "./math.js";
import { EPS, before } from "./span.js";

/** Where `t` falls in a repeating loop: the pass `i` (from 0), seconds `t` into it, and the phase `u` in 0..1. */
export interface Cycle {
  readonly i: number;
  readonly t: number;
  readonly u: number;
}


function checkPeriod(period: number, what: string): void {
  if (!(period > 0) || !Number.isFinite(period)) throw new SketchUsageError({ detail: `${what}: period must be a positive number of seconds (got ${period})` });
}

/** `t` in a loop of `period` seconds, shifted by `offset` periods (0..1, one per item: `offset: i / n`). */
export function cycle(...args: [t: number, period: number, offset?: number]): Cycle {
  const [t, period, offset] = args;
  checkPeriod(period, "cycle");
  const off = offset ?? 0;
  // Find the pass, then settle its edges in seconds with the same test spans use,
  // so `cycle` and `within` agree on which side of a boundary a moment falls.
  // A period shorter than the tolerance would snap every moment forward: compare exactly then.
  const ahead = (x: number, edge: number): boolean => (period > 4 * EPS ? before(x, edge) : x < edge);
  let i = Math.floor(t / period + off);
  if (ahead(t, (i - off) * period)) i -= 1;
  else if (!ahead(t, (i + 1 - off) * period)) i += 1;
  const u = Math.min(1, Math.max(0, (t - (i - off) * period) / period));
  return { i, t: u * period, u };
}

/** The shape of a wave: its low and high values and its phase in periods. */
export interface WaveShape {
  readonly lo?: number;
  readonly hi?: number;
  readonly phase?: number;
}

/** A sine wave with `period` seconds, between `lo` and `hi` (default -1..1), starting halfway up and rising. */
export function wave(...args: [t: number, period: number, shape?: WaveShape]): number {
  const [t, period] = args;
  const shape = args[2] ?? {};
  checkPeriod(period, "wave");
  const lo = shape.lo ?? -1;
  const hi = shape.hi ?? 1;
  return lo + ((hi - lo) * (1 + Math.sin(2 * Math.PI * (t / period + (shape.phase ?? 0))))) / 2;
}

/** A triangle wave with `period` seconds, from `lo` up to `hi` and back (default -1..1), starting at `lo`. */
export function zigzag(...args: [t: number, period: number, shape?: WaveShape]): number {
  const [t, period] = args;
  const shape = args[2] ?? {};
  checkPeriod(period, "zigzag");
  const lo = shape.lo ?? -1;
  const hi = shape.hi ?? 1;
  const u = mod(t / period + (shape.phase ?? 0), 1);
  return lo + (hi - lo) * (u < 0.5 ? 2 * u : 2 - 2 * u);
}

/** A hop every `period` seconds: 0 on the ground, up to 1 at the top, |sin|-shaped, for bobbing walks and bouncing things. */
export function hop(...args: [t: number, period: number, shape?: { readonly phase?: number }]): number {
  const [t, period, shape] = args;
  checkPeriod(period, "hop");
  return Math.abs(Math.sin(Math.PI * (t / period + (shape?.phase ?? 0))));
}

/**
 * A struck, shaken or plucked thing settling: a sine of `period` seconds
 * that starts at 0, swings to about ±1 and halves every `halfLife` seconds.
 * 0 before `t` = 0. For a bell, a shake, a wobble on landing:
 * `angle = 0.4 * jiggle(t - struckAt, 0.8, 0.5)`.
 */
export function jiggle(...args: [t: number, period: number, halfLife: number]): number {
  const [t, period, halfLife] = args;
  checkPeriod(period, "jiggle");
  if (!(halfLife > 0)) throw new SketchUsageError({ detail: `jiggle: halfLife must be a positive number of seconds (got ${halfLife})` });
  if (t <= 0) return 0;
  return Math.exp((-Math.LN2 * t) / halfLife) * Math.sin((2 * Math.PI * t) / period);
}
