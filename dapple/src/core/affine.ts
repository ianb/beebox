// Pure group transforms shared by drawing, hit testing and rig attachments.
import { radians } from "./angles.js";
import type { AtOptions, Vec2 } from "./paint.js";

export type Mat = NonNullable<AtOptions["matrix"]>;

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

export function apply(m: Mat, p: Vec2): Vec2 {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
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
