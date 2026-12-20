// Points and outlines: distances and angles, points on circles and boxes, and
// the hand-drawn wobble the dapple figures copied between folders (kept
// exactly, so a figure that switches to it draws the same pixels).
import { degrees, radians } from "./angles.js";
import { SketchUsageError } from "./errors.js";
import type { Vec2 } from "./paint.js";
import { noise1 } from "./random.js";

/** The distance between two points. */
export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** The direction from `a` to `b`, in degrees (`atan2`; y points down, so positive turns clockwise on screen). */
export function angle(a: Vec2, b: Vec2): number {
  return degrees(Math.atan2(b[1] - a[1], b[0] - a[0]));
}

/** The point `u` of the way from `a` to `b`; `u` is not clamped. */
export function lerpPoint(...args: [a: Vec2, b: Vec2, u: number]): Vec2 {
  const [a, b, u] = args;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/**
 * The point `u` of the way from `a` to `b` along a circular arc, at an even
 * pace; `u` is not clamped, so ease it first. `bend` is how far the arc's
 * middle stands off the straight line, as a fraction of the distance: 0 is
 * `lerpPoint`, 0.5 a half circle. A positive bend bows to the left of the
 * direction of travel (up, for a move to the right; y points down).
 */
export function arcPoint(...args: [a: Vec2, b: Vec2, u: number, bend: number]): Vec2 {
  const [a, b, u, bend] = args;
  if (!Number.isFinite(bend)) throw new SketchUsageError({ detail: `arcPoint: bend must be a finite number (got ${bend})` });
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.hypot(dx, dy);
  if (bend === 0 || d === 0) return lerpPoint(a, b, u);
  // The arc's sagitta s and radius r (both signed by the bend), and its
  // center: from the chord's middle, along the left normal [dy, -dx] / d.
  const s = bend * d;
  const r = (d * d / 4 + s * s) / (2 * s);
  const k = (s - r) / d;
  const cx = (a[0] + b[0]) / 2 + dy * k;
  const cy = (a[1] + b[1]) / 2 - dx * k;
  // The central angle is 4·atan(2·bend); positive turns clockwise on screen.
  const th = 4 * Math.atan(2 * bend) * u;
  const ox = a[0] - cx;
  const oy = a[1] - cy;
  return [cx + ox * Math.cos(th) - oy * Math.sin(th), cy + ox * Math.sin(th) + oy * Math.cos(th)];
}

/** The point `r` from `center` in direction `a` (degrees). */
export function polar(...args: [center: Vec2, r: number, a: number]): Vec2 {
  const [c, r, direction] = args;
  const a = radians(direction);
  return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
}

/** `n` points evenly round a circle (or an ellipse, with `ry`), starting at angle `start` (degrees, default 0). */
export function ring(center: Vec2, a: { readonly r: number; readonly n: number; readonly start?: number; readonly ry?: number }): Vec2[] {
  return Array.from({ length: a.n }, (_, i): Vec2 => {
    const th = radians(a.start ?? 0) + (i / a.n) * Math.PI * 2;
    return [center[0] + Math.cos(th) * a.r, center[1] + Math.sin(th) * (a.ry ?? a.r)];
  });
}

/** A rectangle's corners, clockwise from the top left: for `wobble` or a polygon. */
export function box(...args: [x: number, y: number, w: number, h: number]): Vec2[] {
  const [x, y, w, h] = args;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

/** More points than this along one edge is a mistake, not an outline. */
const MAX_SAMPLES = 100_000;

/**
 * An outline resampled every `step` px (default 10) with each point pushed in
 * or out along the edge's normal by smooth noise, up to `amp` px (default
 * 1.2): edges that waver like a hand's. `seed` picks the waver; `closed`
 * (default true) joins the last point to the first.
 */
export function wobble(pts: readonly Vec2[], a: { readonly seed: number; readonly amp?: number; readonly step?: number; readonly closed?: boolean }): Vec2[] {
  const amp = a.amp ?? 1.2;
  const step = a.step ?? 10;
  if (!(step > 0) || !Number.isFinite(step)) throw new SketchUsageError({ detail: `wobble: step must be a positive number of pixels (got ${step})` });
  const closed = a.closed ?? true;
  const out: Vec2[] = [];
  const n = pts.length;
  if (n === 0) return out;
  let along = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = pts[i] ?? [0, 0];
    const q = pts[(i + 1) % n] ?? p;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const nx = -(q[1] - p[1]) / (len || 1);
    const ny = (q[0] - p[0]) / (len || 1);
    const steps = Math.max(1, Math.round(len / step));
    if (steps > MAX_SAMPLES) throw new SketchUsageError({ detail: `wobble: a ${len.toFixed(1)} px edge at step ${step} would need ${steps} points; use a larger step` });
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const off = noise1((along + t * len) / 30, a.seed) * amp;
      out.push([p[0] + (q[0] - p[0]) * t + nx * off, p[1] + (q[1] - p[1]) * t + ny * off]);
    }
    along += len;
  }
  if (!closed) out.push(pts[n - 1] ?? [0, 0]);
  return out;
}

/**
 * A two-bone limb (thigh and shin, upper arm and forearm) from `root`
 * reaching for `target`: where the middle joint goes and where the end lands.
 * `bend` picks which way the joint bends: 1 turns it clockwise on screen
 * (y points down) from the line root to target, -1 anticlockwise. For a leg
 * of a walker facing right, the knee points forward with `bend: -1`. A target
 * out of reach is reached as far as the limb goes (`reached: false`); a
 * target on top of the root is taken as straight down.
 */
export function twoBone(...args: [root: Vec2, target: Vec2, a: { readonly upper: number; readonly lower: number; readonly bend: 1 | -1 }]): { joint: Vec2; end: Vec2; reached: boolean } {
  const [root, target, a] = args;
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const d = Math.hypot(dx, dy);
  const base = d > 0 ? Math.atan2(dy, dx) : Math.PI / 2;
  const longest = a.upper + a.lower;
  const shortest = Math.abs(a.upper - a.lower);
  const reach = Math.min(longest, Math.max(shortest, d));
  const cos = reach > 0 ? (a.upper * a.upper + reach * reach - a.lower * a.lower) / (2 * a.upper * reach) : 1;
  const bendAngle = Math.acos(Math.min(1, Math.max(-1, cos)));
  const at = base + a.bend * bendAngle;
  return {
    joint: [root[0] + Math.cos(at) * a.upper, root[1] + Math.sin(at) * a.upper],
    end: [root[0] + Math.cos(base) * reach, root[1] + Math.sin(base) * reach],
    reached: Math.abs(reach - d) < 1e-9,
  };
}

/** Trace equal steps from a root. Sample absolute screen headings in degrees
 * at segment midpoints, so a bend changes the shape without stretching it. */
export function traceGuide(
  root: Vec2,
  options: {
    readonly length: number;
    readonly segments: number;
    readonly heading: (fraction: number) => number;
  },
): Vec2[] {
  const { length, segments, heading } = options;
  let [x, y] = root;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(length) || length <= 0
    || !Number.isSafeInteger(segments) || segments < 1) {
    throw new SketchUsageError({ detail: "traceGuide needs a finite root, positive finite length and positive integer segment count" });
  }
  const points: Vec2[] = [[x, y]];
  const step = length / segments;
  for (let i = 0; i < segments; i++) {
    const theta = radians(heading((i + 0.5) / segments));
    if (!Number.isFinite(theta)) throw new SketchUsageError({ detail: "traceGuide needs finite headings in degrees" });
    x += step * Math.cos(theta);
    y += step * Math.sin(theta);
    points.push([x, y]);
  }
  return points;
}
