// 2D affine matrices in Canvas2D order, `[a, b, c, d, e, f]`.
import { radians } from "../core/angles.js";
import type { Vec2 } from "../core/paint.js";
import type { AtOptions } from "../core/tea.js";
import type { Mat } from "./nodes.js";
import { UnsupportedCallError } from "./errors.js";

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/** `m · n`: apply `n` first, then `m` (as `ctx.transform(n)` after `m`). */
export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * A placement's device matrix `here · translate(x, y)` with its translation snapped to whole device pixels (draft
 * 2.6). Omit the offset for an already composed transform. SVG supplies its device ratio in logical space.
 */
export function snapPlacement(...[here, at, ratio = 1]: [Mat, { x: number; y: number; fitted?: true }?, number?]): Mat {
  if (at?.fitted === true) return here; // Fitted images carry the full transform on the enclosing at.
  const u = at === undefined ? here : mul(here, [1, 0, 0, 1, at.x, at.y]);
  return [u[0], u[1], u[2], u[3], Math.round(u[4] * ratio) / ratio, Math.round(u[5] * ratio) / ratio];
}

/** Points under `m`. */
export function transformPoints(m: Mat, r: readonly number[]): number[] {
  const o: number[] = [];
  for (let i = 0; i + 1 < r.length; i += 2) {
    const x = r[i] ?? 0;
    const y = r[i + 1] ?? 0;
    o.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
  }
  return o;
}

export function apply(m: Mat, p: Vec2): Vec2 {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
}

/** Apply only the linear part (directions and offsets). */
export function applyLinear(m: Mat, p: Vec2): Vec2 {
  return [m[0] * p[0] + m[2] * p[1], m[1] * p[0] + m[3] * p[1]];
}

export function det(m: Mat): number {
  return m[0] * m[3] - m[1] * m[2];
}

/** The inverse, or undefined for a singular matrix (a scale of 0 draws nothing). */
export function invert(m: Mat): Mat | undefined {
  const d = det(m);
  if (d === 0 || !Number.isFinite(d)) return undefined;
  const a = m[3] / d;
  const b = -m[1] / d;
  const c = -m[2] / d;
  const e = m[0] / d;
  return [a, b, c, e, -(a * m[4] + c * m[5]), -(b * m[4] + e * m[5])];
}

/** The largest singular value: how much a unit length can grow. */
export function maxScale(m: Mat): number {
  const p = m[0] * m[0] + m[1] * m[1];
  const q = m[2] * m[2] + m[3] * m[3];
  const r = m[0] * m[2] + m[1] * m[3];
  return Math.sqrt((p + q) / 2 + Math.hypot((p - q) / 2, r));
}

/** An `at` scope as one matrix: matrix, then translate, rotate, skew, scale (draft 2.2 `AtOptions`), the last three about `pivot`. */
export function matrixOf(at: AtOptions): Mat {
  let m: Mat = at.matrix === undefined ? IDENTITY : [...at.matrix];
  if (at.translate !== undefined) m = mul(m, [1, 0, 0, 1, at.translate[0], at.translate[1]]);
  const pivot = at.pivot;
  if (pivot !== undefined) m = mul(m, [1, 0, 0, 1, pivot[0], pivot[1]]);
  if (at.rotate !== undefined) {
    const c = Math.cos(radians(at.rotate));
    const s = Math.sin(radians(at.rotate));
    m = mul(m, [c, s, -s, c, 0, 0]);
  }
  if (at.skew !== undefined) m = mul(m, [1, Math.tan(radians(at.skew[1])), Math.tan(radians(at.skew[0])), 1, 0, 0]);
  if (at.scale !== undefined) {
    const [sx, sy] = typeof at.scale === "number" ? [at.scale, at.scale] : at.scale;
    m = mul(m, [sx, 0, 0, sy, 0, 0]);
  }
  if (pivot !== undefined) m = mul(m, [1, 0, 0, 1, -pivot[0], -pivot[1]]);
  return m;
}

/**
 * Device pixels per unit along each device axis, for a round blur in the effect's own coordinates.
 * The recorder calls it at the call too, so an unsupported transform fails at the figure's line.
 */
export function axisScales(m: Mat, where: string): { readonly x: number; readonly y: number } {
  const [a, b, c, d] = m;
  const p = a * a + b * b;
  const q = c * c + d * d;
  const eps = 1e-9 * Math.max(p, q, 1);
  if (b * b <= eps && c * c <= eps) return { x: Math.abs(a), y: Math.abs(d) };
  // A quarter turn: the effect's y axis lies along the device's x axis.
  if (a * a <= eps && d * d <= eps) return { x: Math.abs(c), y: Math.abs(b) };
  const r = a * c + b * d;
  if (Math.abs(p - q) <= 1e-6 * Math.max(p, q) && Math.abs(r) <= 1e-6 * Math.max(p, q)) {
    const s = Math.sqrt(p);
    return { x: s, y: s };
  }
  throw new UnsupportedCallError({ call: `${where} effects under a rotated non-uniform scale or a skew`, detail: "effects follow axis-aligned scales and rotations with a uniform scale only" });
}

/** The two standard deviations of `blur: [x, y]` are equal, so it is a round blur. */
export const roundBlur = (blur: number | readonly [number, number]): number | undefined => (typeof blur === "number" ? blur : blur[0] === blur[1] ? blur[0] : undefined);

/**
 * Device pixels per unit along each device axis for a blur with two standard deviations, and whether the effect's axes lie across
 * the device's (a quarter turn). Only an axis-aligned transform or a quarter turn has one; the test is relative to
 * the transform's own scale with no floor, so the recorder (canvas units) and lowering (device pixels) agree.
 */
export function axisMap(m: Mat, where: string): { readonly x: number; readonly y: number; readonly swapped: boolean } {
  const [a, b, c, d] = m;
  // Each column against its own length: a long x column must not hide a skewed y column.
  const p = 1e-9 * (a * a + b * b);
  const q = 1e-9 * (c * c + d * d);
  if (b * b <= p && c * c <= q) return { x: Math.abs(a), y: Math.abs(d), swapped: false };
  if (a * a <= p && d * d <= q) return { x: Math.abs(c), y: Math.abs(b), swapped: true };
  throw new UnsupportedCallError({ call: `${where} blur: [x, y] with two standard deviations under a turn or skew`, detail: "a blur with two standard deviations follows axis-aligned transforms and quarter turns only" });
}
