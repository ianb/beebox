// Fit dense points (a traced outline, sampled data) with few smooth curves, the way an illustrator would
// ink them: split at the real corners, then fit each stretch between corners with cubic Béziers, splitting
// a stretch where its error is worst until every point is within a tolerance (after Schneider, "An
// Algorithm for Automatically Fitting Digitized Curves", Graphics Gems, 1990). Small bumps fall under the
// tolerance and never become lines.
import { radians } from "./angles.js";
import type { PathCommand, Vec2 } from "./paint.js";

type Cubic = readonly [Vec2, Vec2, Vec2, Vec2];
const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s];
const dot = (a: Vec2, b: Vec2): number => a[0] * b[0] + a[1] * b[1];
const len = (a: Vec2): number => Math.hypot(a[0], a[1]);
const unit = (a: Vec2): Vec2 => {
  const l = len(a);
  return l === 0 ? [0, 0] : [a[0] / l, a[1] / l];
};
/** Point i of a list; every index used here is in range by construction. */
const pt = (p: readonly Vec2[], i: number): Vec2 => p[i] ?? [0, 0];
const num = (u: readonly number[], i: number): number => u[i] ?? 0;

function bez(c: Cubic, t: number): Vec2 {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t] as const;
  return [w[0] * c[0][0] + w[1] * c[1][0] + w[2] * c[2][0] + w[3] * c[3][0], w[0] * c[0][1] + w[1] * c[1][1] + w[2] * c[2][1] + w[3] * c[3][1]];
}
function bezD(c: Cubic, t: number): Vec2 {
  const u = 1 - t;
  return add(add(mul(sub(c[1], c[0]), 3 * u * u), mul(sub(c[2], c[1]), 6 * u * t)), mul(sub(c[3], c[2]), 3 * t * t));
}
function bezDD(c: Cubic, t: number): Vec2 {
  return add(mul(add(sub(c[2], mul(c[1], 2)), c[0]), 6 * (1 - t)), mul(add(sub(c[3], mul(c[2], 2)), c[1]), 6 * t));
}

/** Parameters by chord length, 0..1. */
function chordParams(p: readonly Vec2[]): number[] {
  const u = [0];
  for (let i = 1; i < p.length; i++) u.push(num(u, i - 1) + len(sub(pt(p, i), pt(p, i - 1))));
  const total = num(u, u.length - 1) || 1;
  return u.map((x) => x / total);
}

/** The least-squares cubic from the first point to the last with the given end tangents. */
function generate(...args: [p: readonly Vec2[], u: readonly number[], t1: Vec2, t2: Vec2]): Cubic {
  const [p, u, t1, t2] = args;
  const a = pt(p, 0), b = pt(p, p.length - 1);
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (const [i, t] of u.entries()) {
    const b1 = 3 * t * (1 - t) ** 2, b2 = 3 * t * t * (1 - t), a1 = mul(t1, b1), a2 = mul(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const rest = sub(pt(p, i), add(mul(a, (1 - t) ** 3 + b1), mul(b, b2 + t ** 3)));
    x0 += dot(a1, rest);
    x1 += dot(a2, rest);
  }
  const det = c00 * c11 - c01 * c01, seg = len(sub(b, a));
  let al = det === 0 ? 0 : (x0 * c11 - x1 * c01) / det, ar = det === 0 ? 0 : (c00 * x1 - c01 * x0) / det;
  if (!(al > 1e-6 * seg) || !(ar > 1e-6 * seg)) al = ar = seg / 3;
  return [a, add(a, mul(t1, al)), add(b, mul(t2, ar)), b];
}

/** The worst distance from a point to the curve at its parameter, and which point. */
function maxError(...args: [p: readonly Vec2[], c: Cubic, u: readonly number[]]): { err: number; at: number } {
  const [p, c, u] = args;
  let err = 0, at = Math.floor(p.length / 2);
  for (const [i, t] of u.entries()) {
    const d = len(sub(bez(c, t), pt(p, i)));
    if (d > err) { err = d; at = i; }
  }
  return { err, at };
}

/** Newton steps that move each parameter to the nearest point of the curve. */
function reparam(...args: [p: readonly Vec2[], c: Cubic, u: readonly number[]]): number[] {
  const [p, c, u] = args;
  return u.map((t, i) => {
    const d = sub(bez(c, t), pt(p, i)), d1 = bezD(c, t), d2 = bezDD(c, t), den = dot(d1, d1) + dot(d, d2);
    return den === 0 ? t : Math.min(1, Math.max(0, t - dot(d, d1) / den));
  });
}

/** Whether parameters only go up (repeated points were dropped, so equal neighbors mean a step went wrong). */
const increasing = (u: readonly number[]): boolean => u.every((t, i) => i === 0 || t > num(u, i - 1));

/** Cubics through a run of points, split where the error is worst until every point is within `tol`. */
function fitRun(...args: [p: readonly Vec2[], tol: number, t1In?: Vec2, t2In?: Vec2]): Cubic[] {
  const [p, tol, t1In, t2In] = args;
  if (p.length < 2) return [];
  const first = pt(p, 0), last = pt(p, p.length - 1);
  const t1 = t1In ?? unit(sub(pt(p, Math.min(2, p.length - 1)), first)), t2 = t2In ?? unit(sub(pt(p, Math.max(0, p.length - 3)), last));
  if (p.length === 2) {
    const d = len(sub(last, first)) / 3;
    return [[first, add(first, mul(t1, d)), add(last, mul(t2, d)), last]];
  }
  let u = chordParams(p), c = generate(p, u, t1, t2), e = maxError(p, c, u);
  for (let it = 0; e.err >= tol && it < 6 && e.err < tol * 4; it++) {
    const nu = reparam(p, c, u);
    // a Newton step that puts the points out of order describes a different curve (one that can loop far
    // away and still pass near each point at its own parameter): keep the last fit and split instead
    if (!increasing(nu)) break;
    u = nu;
    c = generate(p, u, t1, t2);
    e = maxError(p, c, u);
  }
  if (e.err < tol && increasing(u)) return [c];
  const s = Math.max(1, Math.min(p.length - 2, e.at)), tc = unit(sub(pt(p, s - 1), pt(p, s + 1)));
  return [...fitRun(p.slice(0, s + 1), tol, t1, tc), ...fitRun(p.slice(s), tol, mul(tc, -1), t2)];
}

/** Steps along an outline from `i` until `reach` pixels are covered: the point reached, or none at an open end. */
function walk(...args: [p: readonly Vec2[], closed: boolean, i: number, dir: 1 | -1, reach: number]): Vec2 | undefined {
  const [p, closed, i, dir, reach] = args;
  const n = p.length;
  let d = 0, j = i;
  for (let k = 0; k < n; k++) {
    const nj = j + dir;
    if (!closed && (nj < 0 || nj >= n)) return undefined;
    d += len(sub(pt(p, ((nj % n) + n) % n), pt(p, ((j % n) + n) % n)));
    j = nj;
    if (d >= reach) return pt(p, ((j % n) + n) % n);
  }
  return undefined;
}

/** Whether turn[i] is the largest within `reach` pixels on both sides (the first of equal neighbors wins). */
function isPeak(...args: [p: readonly Vec2[], closed: boolean, turn: readonly number[], i: number, reach: number]): boolean {
  const [p, closed, turn, i, reach] = args;
  const n = p.length, wrap = (j: number): number => ((j % n) + n) % n;
  for (const dir of [1, -1] as const) {
    let d = 0;
    for (let j = i + dir; d < reach && (closed || (j >= 0 && j < n)) && Math.abs(j - i) < n; j += dir) {
      d += len(sub(pt(p, wrap(j)), pt(p, wrap(j - dir))));
      const other = num(turn, wrap(j));
      if (dir === 1 ? other > num(turn, i) : other >= num(turn, i)) return false;
    }
  }
  return true;
}

/** The indices where the outline really turns: the turn between `reach` pixels before and after exceeds `cornerAngle`, at a local peak. */
function corners(...args: [p: readonly Vec2[], closed: boolean, reach: number, cornerAngle: number]): number[] {
  const [p, closed, reach, cornerAngle] = args;
  const turn = p.map((q, i) => {
    const back = walk(p, closed, i, -1, reach), fwd = walk(p, closed, i, 1, reach);
    if (back === undefined || fwd === undefined) return 0;
    return Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(q, back)), unit(sub(fwd, q))))));
  });
  return p.map((_, i) => i).filter((i) => num(turn, i) >= cornerAngle && isPeak(p, closed, turn, i, reach));
}

/** The input without unusable or repeated points (and, closed, without a last point equal to the first). */
function cleanPoints(points: readonly Vec2[], closed: boolean): Vec2[] {
  const p: Vec2[] = [];
  for (const q of points) if (Number.isFinite(q[0]) && Number.isFinite(q[1]) && (p.length === 0 || len(sub(q, pt(p, p.length - 1))) > 1e-9)) p.push([q[0], q[1]]);
  if (closed && p.length > 1 && len(sub(pt(p, 0), pt(p, p.length - 1))) <= 1e-9) p.pop();
  return p;
}

/** The stretches between corners: for a closed outline they wrap, and with a single corner one stretch goes all the way round. */
function runsBetween(...args: [p: readonly Vec2[], closed: boolean, cs: readonly number[]]): Vec2[][] {
  const [p, closed, cs] = args;
  if (!closed) {
    const cuts = [0, ...cs.filter((c) => c > 0 && c < p.length - 1), p.length - 1];
    return cuts.slice(1).map((b, r) => p.slice(num(cuts, r), b + 1));
  }
  if (cs.length === 0) return [[...p, pt(p, 0)]];
  return cs.map((a, r) => {
    const b = num(cs, (r + 1) % cs.length), run: Vec2[] = [];
    for (let i = a, k = 0; k <= p.length; i = (i + 1) % p.length, k++) {
      run.push(pt(p, i));
      if (i === b && k > 0) break;
    }
    return run;
  });
}

export interface FitCurveOptions {
  /** The points form a loop: the last joins the first. Default false. */
  readonly closed?: boolean;
  /** The furthest any input point may be from the fitted curve, in pixels. Default 2.5. */
  readonly tolerance?: number;
  /** How far before and after a point to look when judging whether it is a corner, in pixels along the outline. Default 14. */
  readonly reach?: number;
  /** The least turn, in degrees, that makes a corner. Default about 51.57°. */
  readonly cornerAngle?: number;
}

/**
 * Few smooth cubic curves through dense points, as path commands for `d.path` or a clip: an `M`, then
 * `C`s, then `Z` for a closed outline. Every input point ends within `tolerance` of the curve.
 * Unusable and repeated points are dropped first; fewer than two points left give no commands, two give a
 * straight segment.
 */
export function fitCurve(points: readonly Vec2[], options?: FitCurveOptions): PathCommand[] {
  const closed = options?.closed ?? false, tol = options?.tolerance ?? 2.5, reach = options?.reach ?? 14, cornerAngle = options?.cornerAngle === undefined ? 0.9 : radians(options.cornerAngle);
  const p = cleanPoints(points, closed);
  if (p.length < 2) return [];
  const a = pt(p, 0), b = pt(p, 1);
  if (p.length === 2) return closed ? [["M", a[0], a[1]], ["L", b[0], b[1]], ["Z"]] : [["M", a[0], a[1]], ["L", b[0], b[1]]];
  const cs = corners(p, closed, reach, cornerAngle);
  // a closed outline with no corner has a seam where it starts: give both ends the same tangent so it stays smooth there
  const seam = unit(sub(pt(p, 1), pt(p, p.length - 1)));
  const cubics = closed && cs.length === 0 ? fitRun([...p, a], tol, seam, mul(seam, -1)) : runsBetween(p, closed, cs).flatMap((r) => fitRun(r, tol));
  const start = cubics[0]?.[0] ?? a;
  const cmds: PathCommand[] = [["M", start[0], start[1]]];
  for (const c of cubics) cmds.push(["C", c[1][0], c[1][1], c[2][0], c[2][1], c[3][0], c[3][1]]);
  if (closed) cmds.push(["Z"]);
  return cmds;
}
