// Point tests, rectangles and segment intersection on plain numbers, for the
// hit and collision maths a figure does in `update` (the "./geometry" export).
// Arguments follow the `DrawTools` call of the same shape, with the point first;
// a negative `w` or `h` means the box from `x` to `x + w`, as `d.rect` draws it.
import { parsePath } from "./svg-path.js";
import { pathContours } from "./contours.js";
import type { FillRule, PathCommand, Vec2 } from "./paint.js";
import { cross, dot, sub } from "./vector.js";

/** A rectangle; a `d.bounds` result is one. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** `r` with a non-negative width and height. */
function normal(r: Rect): Rect {
  return { x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) };
}

/** Whether `p` is in the box `x..x+w × y..y+h`, edges included. */
export function inRect(...args: [p: Vec2, x: number, y: number, w: number, h: number]): boolean {
  const [p, ...box] = args;
  const r = normal({ x: box[0], y: box[1], w: box[2], h: box[3] });
  return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
}

/** Whether `p` is within `r` of `(x, y)`, the edge included. */
export function inCircle(...args: [p: Vec2, x: number, y: number, r: number]): boolean {
  const [p, x, y, r] = args;
  return Math.hypot(p[0] - x, p[1] - y) <= r;
}

/** Whether `p` is in the ellipse at `(x, y)` with radii `rx`, `ry`, the edge included; a zero radius holds nothing. */
export function inEllipse(...args: [p: Vec2, x: number, y: number, rx: number, ry: number]): boolean {
  const [p, x, y, rx, ry] = args;
  if (rx === 0 || ry === 0) return false;
  return ((p[0] - x) / rx) ** 2 + ((p[1] - y) / ry) ** 2 <= 1;
}

/** Whether `p` is in a rounded box with one corner `radius`, clamped as `d.roundRect` clamps it; corners are quadratic curves. */
export function inRoundRect(...args: [p: Vec2, x: number, y: number, w: number, h: number, radius: number]): boolean {
  const [p, x, y, w, h, radius] = args;
  if (!inRect(p, x, y, w, h)) return false;
  const b = normal({ x, y, w, h });
  const r = Math.max(0, Math.min(radius, b.w / 2, b.h / 2));
  // Measured from the corner, the quadratic has offsets r*t² and r*(1-t)².
  const dx = Math.min(p[0] - b.x, b.x + b.w - p[0]);
  const dy = Math.min(p[1] - b.y, b.y + b.h - p[1]);
  return dx >= r || dy >= r || Math.sqrt(dx) + Math.sqrt(dy) >= Math.sqrt(r);
}

/** The winding number of the closed outline `points` about `p`. */
function winding(p: Vec2, points: readonly Vec2[]): number {
  let w = 0;
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length] ?? a;
    const side = cross(sub(b, a), sub(p, a));
    if (a[1] <= p[1]) {
      if (b[1] > p[1] && side > 0) w++;
    } else if (b[1] <= p[1] && side < 0) w--;
  }
  return w;
}

/** Whether a signed crossing count is inside, for either direction around the outline. */
export function insideByRule(w: number, rule?: FillRule): boolean {
  return rule === "evenodd" ? w % 2 !== 0 : w !== 0;
}

/** Whether `p` is inside the outline, taken closed as for a polygon fill. */
export function inPolygon(...[p, points, rule]: [Vec2, readonly Vec2[], FillRule?]): boolean {
  return insideByRule(winding(p, points), rule);
}

/** Whether `p` is inside a path's fill: sum winding over all implicitly closed subpaths, then apply the rule. */
export function inPath(...[p, path, rule]: [Vec2, string | readonly PathCommand[], FillRule?]): boolean {
  const commands = typeof path === "string" ? parsePath(path, "inPath") : path;
  let w = 0;
  for (const c of pathContours(commands, 0.5)) w += winding(p, c.points);
  return insideByRule(w, rule);
}

/** The distance from `p` to the segment `a`–`b`. */
function toSegment(...[p, a, b]: [Vec2, Vec2, Vec2]): number {
  const d = sub(b, a);
  const n = dot(d, d);
  const u = n === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / n));
  return Math.hypot(p[0] - (a[0] + d[0] * u), p[1] - (a[1] + d[1] * u));
}

/** Whether `p` is within `strokeWidth / 2` of the line through `points` (closed: back to the first), so its ends are round. */
export function onStroke(p: Vec2, line: { readonly points: readonly Vec2[]; readonly strokeWidth: number; readonly closed?: boolean }): boolean {
  const { points, strokeWidth } = line;
  const first = points[0];
  if (first === undefined) return false;
  const reach = strokeWidth / 2;
  if (points.length === 1) return toSegment(p, first, first) <= reach;
  const last = line.closed === true ? points.length : points.length - 1;
  for (let i = 0; i < last; i++) {
    if (toSegment(p, points[i] ?? first, points[(i + 1) % points.length] ?? first) <= reach) return true;
  }
  return false;
}

/** The smallest rectangle holding both. */
export function rectUnion(a: Rect, b: Rect): Rect {
  const [p, q] = [normal(a), normal(b)];
  const x = Math.min(p.x, q.x);
  const y = Math.min(p.y, q.y);
  return { x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y };
}

/** Where the two overlap; rectangles that touch give a zero-width (or zero-height) rectangle, apart ones `undefined`. */
export function rectOverlap(a: Rect, b: Rect): Rect | undefined {
  const [p, q] = [normal(a), normal(b)];
  const x = Math.max(p.x, q.x);
  const y = Math.max(p.y, q.y);
  const w = Math.min(p.x + p.w, q.x + q.w) - x;
  const h = Math.min(p.y + p.h, q.y + q.h) - y;
  return w < 0 || h < 0 ? undefined : { x, y, w, h };
}

/** Where segment `a1`–`a2` crosses segment `b1`–`b2`, ends included; parallel or collinear segments give `undefined`. */
export function segmentIntersection(...args: [a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2]): Vec2 | undefined {
  const [a1, a2, b1, b2] = args;
  const da = sub(a2, a1);
  const db = sub(b2, b1);
  const denom = cross(da, db);
  if (denom === 0) return undefined;
  const ab = sub(b1, a1);
  const t = cross(ab, db) / denom;
  const u = cross(ab, da) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return undefined;
  return [a1[0] + da[0] * t, a1[1] + da[1] * t];
}
