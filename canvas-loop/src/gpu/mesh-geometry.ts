// Triangles for the mesh path (mesh-compile.ts), in a list's own coordinates.
// A fill is one simple ring (proven by `isSimpleRing`), a fan when convex,
// else ear clipping; anything else is not meshed. A plain stroke is the
// renderer's own stroke pieces (stroke.ts: one quad per segment, a wedge per
// join, a cap per end, each convex), each point kept as an anchor on the
// outline plus an offset `hw·u`, so the vertex shader can widen a stroke
// thinner than a device pixel (the minimum drawn width) about the outline.
// The anchors come from making the pieces twice, at the weight and at twice
// the weight with half the flattening scale (round joins and caps get the
// same number of points): R₁ = P + hw·u, R₂ = P + 2hw·u.
import { dashPolys } from "../scene/geometry/dash.js";
import type { Poly } from "../scene/geometry/flatten.js";
import { polylines } from "../scene/geometry/flatten.js";
import { dotRings, strokeRings } from "../scene/geometry/stroke.js";
import type { Geom, Mat, ShapeStyle } from "../scene/nodes.js";
import { ringsTris } from "./mesh-fill.js";

/** Triangles over points `pts` (x, y pairs) with offsets `off` (zero for fills): indices into the points. */
export interface Tris {
  readonly pts: readonly number[];
  readonly off: readonly number[] | undefined;
  readonly idx: readonly number[];
}

const cross = (r: readonly number[], [a, b, c]: readonly [number, number, number]): number => {
  const ax = r[2 * a] ?? 0;
  const ay = r[2 * a + 1] ?? 0;
  return ((r[2 * b] ?? 0) - ax) * ((r[2 * c + 1] ?? 0) - ay) - ((r[2 * b + 1] ?? 0) - ay) * ((r[2 * c] ?? 0) - ax);
};

function signedArea(r: readonly number[]): number {
  let a = 0;
  const n = r.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += (r[2 * i] ?? 0) * (r[2 * j + 1] ?? 0) - (r[2 * j] ?? 0) * (r[2 * i + 1] ?? 0);
  }
  return a / 2;
}

function inside(r: readonly number[], a: { p: number; t: readonly [number, number, number]; s: number }): boolean {
  const [i, j, k] = a.t;
  return cross(r, [i, j, a.p]) * a.s >= 0 && cross(r, [j, k, a.p]) * a.s >= 0 && cross(r, [k, i, a.p]) * a.s >= 0;
}

/** Triangles over one simple ring (indices into its points); undefined when ear clipping finds no ear. */
export function triangulate(r: readonly number[]): number[] | undefined {
  const n = r.length / 2;
  if (n < 3) return [];
  const s = Math.sign(signedArea(r));
  if (s === 0) return [];
  let convex = true;
  for (let i = 0; i < n && convex; i++) if (cross(r, [i, (i + 1) % n, (i + 2) % n]) * s < 0) convex = false;
  const out: number[] = [];
  if (convex) {
    for (let i = 1; i + 1 < n; i++) out.push(0, i, i + 1);
    return out;
  }
  const left = Array.from({ length: n }, (_, i) => i);
  let guard = 0;
  while (left.length > 3) {
    let cut = false;
    for (let k = 0; k < left.length; k++) {
      const a = left[(k + left.length - 1) % left.length] ?? 0;
      const b = left[k] ?? 0;
      const c = left[(k + 1) % left.length] ?? 0;
      const turn = cross(r, [a, b, c]) * s;
      if (turn === 0) {
        // A straight or doubled point: drop it.
        left.splice(k, 1);
        cut = true;
        break;
      }
      if (turn < 0) continue;
      // A point at a corner's position (a bridge's doubled vertex) does not block the ear.
      const same = (p: number, q: number): boolean => r[2 * p] === r[2 * q] && r[2 * p + 1] === r[2 * q + 1];
      if (left.some((p) => p !== a && p !== b && p !== c && !same(p, a) && !same(p, b) && !same(p, c) && inside(r, { p, t: [a, b, c], s }))) continue;
      out.push(a, b, c);
      left.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut || ++guard > 4 * n) return undefined;
  }
  out.push(left[0] ?? 0, left[1] ?? 0, left[2] ?? 0);
  return out;
}

/** Points under `m`. */
export function under(m: Mat, r: readonly number[]): number[] {
  const o: number[] = [];
  for (let i = 0; i + 1 < r.length; i += 2) {
    const x = r[i] ?? 0;
    const y = r[i + 1] ?? 0;
    o.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
  }
  return o;
}

/**
 * A fill under `m` as triangles: a rect, ellipse or arc directly; any other outline through `ringsTris` (simple rings
 * that do not meet, by the nonzero rule, checked by area). Null when there is nothing to fill; undefined when the
 * outline is not such rings (a crossing, rings that touch), so the shape is left to the ordinary path.
 */
export function fillTris(g: Geom, a: { m: Mat; scale: number }): Tris[] | null | undefined {
  const rings = polylines(g, a.scale).map((p) => under(a.m, p.pts)).filter((r) => r.length >= 6);
  if (rings.length === 0) return null;
  const ring = rings[0];
  if (rings.length === 1 && ring !== undefined && (g.kind === "rect" || g.kind === "ellipse" || g.kind === "arc")) {
    const idx = triangulate(ring);
    return idx === undefined ? undefined : [{ pts: ring, off: undefined, idx }];
  }
  return ringsTris(rings)?.map((t) => ({ ...t, off: undefined }));
}

function pieces(polys: readonly Poly[], at: { style: ShapeStyle; scale: number }): number[][] {
  const s = at.style;
  return polys.flatMap((p) => {
    if (s.dash === undefined) return strokeRings(p, at);
    const { pieces: ps, dots } = dashPolys(p, { dash: s.dash, offset: s.dashOffset });
    return [...ps.flatMap((q) => strokeRings(q, at)), ...dots.flatMap((d) => dotRings(d, at))];
  });
}

/**
 * A plain stroke's pieces under `m` (flattened at `scale` in the shape's own units), each fanned, with anchors and
 * offsets. When the doubled pass does not match point for point, the stroke is drawn as is (offsets zero).
 */
export function strokeTris(...[g, a]: [Geom, { style: ShapeStyle; m: Mat; scale: number }]): Tris[] | undefined {
  const polys = polylines(g, a.scale);
  const one = pieces(polys, { style: a.style, scale: a.scale });
  const two = pieces(polys, { style: { ...a.style, weight: a.style.weight * 2 }, scale: a.scale / 2 });
  const same = one.length === two.length && one.every((r, i) => r.length === two[i]?.length);
  const lin: Mat = [a.m[0], a.m[1], a.m[2], a.m[3], 0, 0];
  const packable = { ok: true };
  const out = one.flatMap((r, i): Tris[] => {
    if (r.length < 6) return [];
    const idx = Array.from({ length: r.length / 2 - 2 }, (_, k) => [0, k + 1, k + 2]).flat();
    const r2 = two[i];
    if (!same || r2 === undefined) return [{ pts: under(a.m, r), off: undefined, idx }];
    // P = 2·R₁ − R₂, hw·u = R₂ − R₁, both under m (the offset under its linear part).
    const anchor = r.map((v, k) => 2 * v - (r2[k] ?? 0));
    const off = r.map((v, k) => (r2[k] ?? 0) - v);
    // Offsets are packed as half floats, as transformed here: one past their range, or a nonzero one too small for its
    // direction to survive, leaves the stroke to the ordinary path.
    const packed = under(lin, off);
    for (let k = 0; k + 1 < packed.length; k += 2) {
      const [x, y] = [packed[k] ?? 0, packed[k + 1] ?? 0];
      if (Math.abs(x) > 60_000 || Math.abs(y) > 60_000 || ((x !== 0 || y !== 0) && Math.hypot(x, y) < 1e-4)) packable.ok = false;
    }
    return [{ pts: under(a.m, anchor), off: packed, idx }];
  });
  return packable.ok ? out : undefined;
}
