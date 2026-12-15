// Walks: someone going from stop to stop at a speed, waiting at some, with
// the times they arrive and leave known in advance, so a story can be timed
// off them (`arrival(w, 3).start`). Plain data: a walk can live in a Model.
import { degrees } from "../angles.js";
import type { Vec2 } from "../paint.js";
import { SketchUsageError } from "../errors.js";
import { type Span, before, span } from "./span.js";

/** A stop on a walk: where, how long to wait there (seconds), and the speed (px/s) of the leg that arrives at it. */
export interface Stop {
  readonly at: Vec2;
  readonly wait?: number;
  readonly speed?: number;
}

/** A timed walk through stops. Make one with `walk`; read it with `walkAt` and `arrival`. */
export interface Walk {
  readonly points: readonly Vec2[];
  /** Seconds at which the walker reaches each stop. */
  readonly arrive: readonly number[];
  /** Seconds at which the walker leaves each stop. */
  readonly leave: readonly number[];
  /** Distance walked (px) on reaching each stop. */
  readonly distance: readonly number[];
  /** The heading (degrees) of the leg into each stop; the first stop takes the first leg that moves. */
  readonly heading: readonly number[];
  /** From reaching the first stop to leaving the last. */
  readonly span: Span;
}

/** Where a walker is at a moment. `distance` grows only while moving: drive a gait from it, so feet don't skate. */
export interface WalkPose {
  readonly p: Vec2;
  /** Degrees, `atan2` of the direction of travel; held while standing. */
  readonly heading: number;
  /** px/s; 0 while standing. */
  readonly speed: number;
  readonly moving: boolean;
  readonly distance: number;
  /** The stop the walker is at, or last left. */
  readonly stop: number;
}

/** A walk through `stops` starting at `start` seconds, at `speed` px/s unless a stop sets the speed of its own leg. */
export function walk(stops: readonly Stop[], a: { readonly start: number; readonly speed: number }): Walk {
  const first = stops[0];
  if (first === undefined) throw new SketchUsageError({ detail: "walk: give at least one stop" });
  const points: Vec2[] = [];
  const arrive: number[] = [];
  const leave: number[] = [];
  const distance: number[] = [];
  const heading: number[] = [];
  let t = a.start;
  let d = 0;
  let h: number | undefined;
  for (const [i, s] of stops.entries()) {
    const wait = s.wait ?? 0;
    if (wait < 0) throw new SketchUsageError({ detail: `walk: stop ${i} has a negative wait` });
    if (i > 0) {
      const p = points[i - 1] ?? s.at;
      const len = Math.hypot(s.at[0] - p[0], s.at[1] - p[1]);
      const speed = s.speed ?? a.speed;
      if (len > 0) {
        if (!(speed > 0)) throw new SketchUsageError({ detail: `walk: the leg into stop ${i} needs a positive speed (got ${speed})` });
        t += len / speed;
        d += len;
        h = degrees(Math.atan2(s.at[1] - p[1], s.at[0] - p[0]));
      }
    }
    points.push(s.at);
    arrive.push(t);
    t += wait;
    leave.push(t);
    distance.push(d);
    heading.push(h ?? Number.NaN);
  }
  // Stops before the first leg that moves take its heading.
  const firstHeading = heading.find((x) => !Number.isNaN(x)) ?? 0;
  const filled = heading.map((x) => (Number.isNaN(x) ? firstHeading : x));
  return { points, arrive, leave, distance, heading: filled, span: span(arrive[0] ?? a.start, t - (arrive[0] ?? a.start)) };
}

/** Where the walker is at `t`. Before the walk, at the first stop; after it, at the last. */
export function walkAt(w: Walk, t: number): WalkPose {
  const n = w.points.length;
  for (let i = 0; i < n; i++) {
    const p = w.points[i] ?? [0, 0];
    const stand = (): WalkPose => ({ p, heading: w.heading[i] ?? 0, speed: 0, moving: false, distance: w.distance[i] ?? 0, stop: i });
    if (before(t, w.leave[i] ?? 0) || i === n - 1) return stand();
    const t0 = w.leave[i] ?? 0;
    const t1 = w.arrive[i + 1] ?? t0;
    // The same boundary as `arrival` and `within`: from the arrival instant on, the walker is at the next stop.
    if (before(t, t1)) {
      const q = w.points[i + 1] ?? p;
      const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
      const len = (w.distance[i + 1] ?? 0) - (w.distance[i] ?? 0);
      return {
        p: [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u],
        heading: w.heading[i + 1] ?? 0,
        speed: len / (t1 - t0),
        moving: true,
        distance: (w.distance[i] ?? 0) + len * u,
        stop: i,
      };
    }
  }
  return { p: w.points[n - 1] ?? [0, 0], heading: w.heading[n - 1] ?? 0, speed: 0, moving: false, distance: w.distance[n - 1] ?? 0, stop: n - 1 };
}

/** The stay at stop `i`: from arriving to leaving. */
export function arrival(w: Walk, i: number): Span {
  const a = w.arrive[i];
  const l = w.leave[i];
  if (a === undefined || l === undefined) throw new SketchUsageError({ detail: `arrival: the walk has no stop ${i} (it has ${w.points.length})` });
  return span(a, l - a);
}
