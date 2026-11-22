// Helpers that make people and creatures move like living things rather than
// sine waves: a walk cycle driven by distance walked (feet planted while the
// body passes over them), irregular blinks, breathing that draws in faster than it lets out,
// an idle sway that never repeats, and a hammer blow with wind-up and recoil.
// All are pure functions of their arguments; time is in seconds.
import { type EaseName, ease } from "./ease.js";
import { SketchUsageError } from "./errors.js";
import { clamp, lerp, mod } from "./motion/math.js";
import { type Walk, type WalkPose, walkAt } from "./motion/walk.js";
import { hash, noise1 } from "./random.js";

/** The pose numbers of a walk at one moment. Draw limbs from them; they carry no drawing of their own. */
export interface Gait {
  /** Steps taken: distance over step length. A whole number at each foot's contact. */
  readonly phase: number;
  /** 0 standing .. 1 full stride. */
  readonly amp: number;
  /** Each leg's swing, -1 (back) .. 1 (forward), in opposite phase, scaled by `amp`. Widest at contact, 0 at passing. */
  readonly legs: readonly [number, number];
  /** Each arm's swing, opposite its leg, at 65% and a quarter-step behind. */
  readonly arms: readonly [number, number];
  /** Body rise 0..1: lowest just after each contact, highest at passing, two per stride; scaled by `amp`. */
  readonly bob: number;
  /** Forward lean 0..1, with `amp`. */
  readonly lean: number;
  /**
   * Each foot, relative to the hip along the direction of travel: `x` in px
   * (forward positive) and `lift` 0..1. A foot on the ground (`planted`) stays
   * put in the world while the body passes over it, so it never slides; a
   * swinging foot lifts in an arc to its next spot. Scaled by `amp`.
   */
  readonly feet: readonly [Foot, Foot];
}

/** One foot of a `Gait`. */
export interface Foot {
  readonly x: number;
  readonly lift: number;
  readonly planted: boolean;
}

/**
 * Where one foot is: each stride (two steps) it spends half planted, from
 * half a step ahead of the hip to half a step behind, then swings forward in
 * an arc. `u` is how far through the stride this foot is, 0..1.
 */
function foot(...args: [u: number, stepLength: number, amp: number]): Foot {
  const [u, L, amp] = args;
  if (u < 0.5) return { x: amp * L * (0.5 - 2 * u), lift: 0, planted: true };
  const v = (u - 0.5) / 0.5;
  return { x: amp * L * (-0.5 + ease("in-out-sine", v)), lift: amp * Math.sin(Math.PI * v), planted: false };
}

/**
 * A walk cycle from the distance walked. Each foot is planted for half its
 * stride, holding still on the ground while the body passes over it, then
 * swings forward in an arc to its next spot; the body dips just after each
 * foot lands and rises as the legs pass. Because it runs on distance, a
 * walker that slows down slows its legs and one that stops stops them. `amp`
 * (0..1) sets the stride's size: ramp it up when setting off and down when
 * stopping (`walkGait` does this for a `Walk`). Draw the legs from the hip to
 * `feet`, bending the knee with `twoBone` from `/geometry`.
 */
export function gait(a: { readonly distance: number; readonly stepLength: number; readonly amp: number }): Gait {
  if (!(a.stepLength > 0)) throw new SketchUsageError({ detail: `gait: stepLength must be a positive number of pixels (got ${a.stepLength})` });
  const amp = clamp(a.amp);
  const phase = a.distance / a.stepLength;
  const stride = mod(phase / 2, 1);
  const feet: [Foot, Foot] = [foot(stride, a.stepLength, amp), foot(mod(stride + 0.5, 1), a.stepLength, amp)];
  const swing = (f: Foot): number => (amp > 0 ? f.x / (0.5 * a.stepLength * amp) : 0);
  const legs: [number, number] = [amp * swing(feet[0]), amp * swing(feet[1])];
  const arm = -0.65 * Math.cos(Math.PI * (phase - 0.25));
  return {
    phase,
    amp,
    legs,
    arms: [amp * arm, -amp * arm],
    bob: (amp * (1 - Math.cos(2 * Math.PI * (phase - 0.1)))) / 2,
    lean: amp,
    feet,
  };
}

/**
 * `gait` for a walker on a `Walk` at `t`: distance from the walk, and a stride
 * that grows over `ease` seconds (default 0.25) after leaving a stop and
 * shrinks over the same before arriving, so starts and stops settle instead
 * of snapping. Also returns the walk's pose.
 */
export function walkGait(...args: [w: Walk, t: number, a: { readonly stepLength: number; readonly ease?: number }]): Gait & { readonly pose: WalkPose } {
  const [w, t, a] = args;
  const pose = walkAt(w, t);
  const settle = a.ease ?? 0.25;
  let amp = 0;
  if (pose.moving) {
    const t0 = w.leave[pose.stop] ?? t;
    const t1 = w.arrive[pose.stop + 1] ?? t;
    amp = settle > 0 ? ease("smooth", clamp(Math.min(t - t0, t1 - t) / settle)) : 1;
  }
  return { ...gait({ distance: pose.distance, stepLength: a.stepLength, amp }), pose };
}

/** How long one blink lasts, and the gap before the second of a double. */
const BLINK = 0.15;
const DOUBLE_GAP = 0.25;

/** How shut the eyes are `dt` seconds into a blink: quick to close, slower to open. */
function closure(dt: number): number {
  if (dt < 0 || dt >= BLINK) return 0;
  const u = dt / BLINK;
  return u < 0.4 ? ease("smooth", u / 0.4) : 1 - ease("smooth", (u - 0.4) / 0.6);
}

/**
 * How shut the eyes are at `t`: 0 open .. 1 shut. Roughly one blink every
 * `every` seconds (default 3.5, at least 1), at an irregular seeded moment,
 * and now and then a double blink (probability `doubles`, default 0.15). Give
 * each face its own `seed` so a crowd doesn't blink together.
 */
export function blink(...args: [t: number, a: { readonly seed: number; readonly every?: number; readonly doubles?: number }]): number {
  const [t, a] = args;
  const every = a.every ?? 3.5;
  if (!(every >= 1)) throw new SketchUsageError({ detail: `blink: every must be at least 1 second (got ${every})` });
  const doubles = a.doubles ?? 0.15;
  const k = Math.floor(t / every);
  let shut = 0;
  // A blink starts in the first 70% of its cell, and a double ends 0.4 s after, so only this cell and the one before can be shut at `t`.
  for (const cell of [k - 1, k]) {
    const onset = cell * every + hash(cell, 0, a.seed) * every * 0.7;
    shut = Math.max(shut, closure(t - onset));
    if (hash(cell, 1, a.seed) < doubles) shut = Math.max(shut, closure(t - onset - DOUBLE_GAP));
  }
  return shut;
}

/**
 * Breathing at `t`: 0 out .. 1 in, drawing in over the first 40% of each
 * breath and letting out over the rest. `period` defaults to 4 seconds; the
 * seed shifts where in the breath each creature is.
 */
export function breath(...args: [t: number, a: { readonly seed: number; readonly period?: number }]): number {
  const [t, a] = args;
  const period = a.period ?? 4;
  if (!(period > 0)) throw new SketchUsageError({ detail: `breath: period must be a positive number of seconds (got ${period})` });
  const u = mod(t / period + hash(a.seed, 3, 11), 1);
  return u < 0.4 ? ease("smooth", u / 0.4) : 1 - ease("smooth", (u - 0.4) / 0.6);
}

/**
 * An idle sway at `t`: -1..1, wandering smoothly and never repeating, so a
 * standing figure shifts its weight like a person rather than a metronome.
 * `rate` (default 0.4) is roughly how many slow swings a second.
 */
export function sway(...args: [t: number, a: { readonly seed: number; readonly rate?: number }]): number {
  const [t, a] = args;
  const rate = a.rate ?? 0.4;
  return noise1(t * rate, a.seed) * 0.65 + noise1(t * rate * 2.3 + 17, a.seed + 1) * 0.35;
}

/** The keyframes of one blow: [where in the blow 0..1, lift, ease into the next]. */
const STRIKE: readonly (readonly [number, number, EaseName])[] = [
  [0, 0, "out-quad"],
  [0.45, 1, "in-out-sine"],
  [0.55, 1.05, "in-quad"],
  [0.68, -0.08, "out-quad"],
  [0.8, 0.18, "in-out-sine"],
  [1, 0, "linear"],
];

/**
 * One hammer blow (or knock, or stamp) as `u` goes 0..1: `lift` rises in a
 * wind-up, hangs a moment at the top, comes down fast past the contact point,
 * recoils and settles. `impact` is 1 at contact and fades as the recoil ends:
 * use it for a squash, a shake or a sound. Drive `u` with
 * `cycle(t, period).u` for steady hammering.
 */
export function strike(u: number): { lift: number; impact: number } {
  const x = clamp(u);
  let lift = 0;
  for (let i = 0; i < STRIKE.length - 1; i++) {
    const [u0, v0, curve] = STRIKE[i] ?? [0, 0, "linear"];
    const [u1, v1] = STRIKE[i + 1] ?? [1, 0];
    if (x <= u1) {
      lift = lerp(v0, v1, ease(curve, (x - u0) / (u1 - u0)));
      break;
    }
  }
  const impact = x < 0.66 ? 0 : clamp(1 - (x - 0.66) / 0.14);
  return { lift, impact };
}

/**
 * A chain that trails behind a moving head: link `i` is where the head was
 * `i × lag` seconds earlier, so a tail, scarf, snake or line of ducklings
 * follows the head's path and swings out on its turns. Returns `links + 1`
 * points, the head first.
 */
export function trail(...args: [t: number, a: { readonly head: (t: number) => readonly [number, number]; readonly links: number; readonly lag: number }]): [number, number][] {
  const [t, a] = args;
  return Array.from({ length: a.links + 1 }, (_, i) => {
    const p = a.head(t - i * a.lag);
    return [p[0], p[1]];
  });
}
