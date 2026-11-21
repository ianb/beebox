// Points and outlines: distances and angles, points on circles and boxes, and
// the hand-drawn wobble the canvas-loop pieces copied between folders (kept
// exactly, so a piece that switches to it draws the same pixels).
import { SketchUsageError } from "./errors.js";
import type { Vec2 } from "./paint.js";
import { noise1 } from "./random.js";

/** The distance between two points. */
export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/** The direction from `a` to `b`, in radians (`atan2`; y points down, so positive turns clockwise on screen). */
export function angle(a: Vec2, b: Vec2): number {
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

/** The point `u` of the way from `a` to `b`; `u` is not clamped. */
export function lerpPoint(...args: [a: Vec2, b: Vec2, u: number]): Vec2 {
  const [a, b, u] = args;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/** The point `r` from `center` in direction `a` (radians). */
export function polar(...args: [center: Vec2, r: number, a: number]): Vec2 {
  const [c, r, a] = args;
  return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r];
}

/** `n` points evenly round a circle (or an ellipse, with `ry`), starting at angle `start` (radians, default 0). */
export function ring(center: Vec2, a: { readonly r: number; readonly n: number; readonly start?: number; readonly ry?: number }): Vec2[] {
  return Array.from({ length: a.n }, (_, i): Vec2 => {
    const th = (a.start ?? 0) + (i / a.n) * Math.PI * 2;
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
