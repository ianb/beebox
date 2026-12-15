// Triangles for the mesh path (mesh-compile.ts), in a list's own coordinates.
// Simple rings use a fan when convex, else ear clipping. Compound fills
// and clips use ringsTris to bridge holes. A plain stroke is the
// renderer's own stroke pieces (stroke.ts: one quad per segment, a wedge per
// join, a cap per end, each convex), each point kept as an anchor on the
// outline plus an offset `hw·u`, so the vertex shader can widen a stroke
// thinner than a device pixel (the minimum drawn width) about the outline.
// The anchors come from making the pieces twice, at the stroke width and at twice
// the stroke width with half the flattening scale (round joins and caps get the
// same number of points): R₁ = P + hw·u, R₂ = P + 2hw·u.
import { polylines } from "../scene/geometry/flatten.js";
import { ringArea } from "../scene/geometry/ring.js";
import { maxScale, transformPoints } from "../scene/mat.js";
import { plainStrokeRings } from "../scene/geometry/stroke.js";
import type { Geom, Mat, ShapeStyle } from "../scene/nodes.js";
import { isSimpleRing } from "./rings.js";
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

/** A surviving point in the ear, excluding doubled bridge corners. Test the three sides
 * in place: on long flattened curves this loop dominates even offscreen clip checks. */
function blocked(...[r, left, corners, s]: [readonly number[], readonly number[], readonly [number, number, number], number]): boolean {
  const [a, b, c] = corners;
  const ax = r[2 * a] ?? 0, ay = r[2 * a + 1] ?? 0;
  const bx = r[2 * b] ?? 0, by = r[2 * b + 1] ?? 0;
  const cx = r[2 * c] ?? 0, cy = r[2 * c + 1] ?? 0;
  for (const p of left) {
    const x = r[2 * p] ?? 0, y = r[2 * p + 1] ?? 0;
    if ((x === ax && y === ay) || (x === bx && y === by) || (x === cx && y === cy)) continue;
    if (((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * s >= 0 &&
        ((cx - bx) * (y - by) - (cy - by) * (x - bx)) * s >= 0 &&
        ((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) * s >= 0) return true;
  }
  return false;
}

/** Triangles over one simple ring (indices into its points); undefined when ear clipping finds no ear. */
export function triangulate(r: readonly number[]): number[] | undefined {
  const n = r.length / 2;
  if (n < 3) return [];
  const s = Math.sign(ringArea(r));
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
      if (blocked(r, left, [a, b, c], s)) continue;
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

// A long outline can clip several layers, or recur in new versions with
// different paint. Keep one successful triangulation per renderer. Compare
// the actual list-space coordinates, including flattening and transforms.
// Skip small clips and bound storage to 8,192 points and 8,190 triangles.
export interface ClipMemo {
  last: Tris | undefined;
}

/** A clip member's triangles under `m` in list coordinates, flattened at `step` times `m`'s scale; compound members use the same faces as fills. */
export function clipTris(...[g, a]: [Geom, { m: Mat; step: number; clips: ClipMemo | undefined }]): Tris[] | undefined {
  const rings = polylines(g, a.step * maxScale(a.m)).map((p) => p.pts).filter((r) => r.length >= 6);
  const ring = rings.length === 1 ? rings[0] : undefined;
  if (ring === undefined) return ringsTris(rings.map((r) => transformPoints(a.m, r)), g.rule)?.map((t) => ({ ...t, off: undefined }));
  const pts = transformPoints(a.m, ring);
  const memo = pts.length >= 2 * 256 && pts.length <= 2 * 8192 ? a.clips : undefined;
  const hit = memo?.last;
  if (hit !== undefined && hit.pts.length === pts.length && pts.every((x, i) => Object.is(x, hit.pts[i]))) return [hit];
  if (!isSimpleRing(pts)) return undefined;
  const idx = triangulate(pts);
  if (idx === undefined) return undefined;
  const tris = { pts, off: undefined, idx };
  if (memo !== undefined) memo.last = tris;
  return [tris];
}

/**
 * A fill under `m` as triangles: a rect, ellipse or arc directly; any other outline through `ringsTris` (simple rings
 * that do not meet, by the fill rule, checked by area). Null when there is nothing to fill; undefined when the
 * outline is not such rings (a crossing, rings that touch), so the shape is left to the ordinary path.
 */
export function fillTris(g: Geom, a: { m: Mat; scale: number }): Tris[] | null | undefined {
  const rings = polylines(g, a.scale).map((p) => transformPoints(a.m, p.pts)).filter((r) => r.length >= 6);
  if (rings.length === 0) return null;
  const ring = rings[0];
  if (rings.length === 1 && ring !== undefined && (g.kind === "rect" || g.kind === "ellipse" || g.kind === "arc")) {
    const idx = triangulate(ring);
    return idx === undefined ? undefined : [{ pts: ring, off: undefined, idx }];
  }
  return ringsTris(rings, g.rule)?.map((t) => ({ ...t, off: undefined }));
}

/**
 * A plain stroke's pieces under `m` (flattened at `scale` in the shape's own units), each fanned, with anchors and
 * offsets. When the doubled pass does not match point for point, the stroke is drawn as is (offsets zero).
 */
export function strokeTris(...[g, a]: [Geom, { style: ShapeStyle; m: Mat; scale: number }]): Tris[] | undefined {
  const polys = polylines(g, a.scale);
  const one = plainStrokeRings(polys, { style: a.style, scale: a.scale });
  const two = plainStrokeRings(polys, { style: { ...a.style, strokeWidth: a.style.strokeWidth * 2 }, scale: a.scale / 2 });
  const same = one.length === two.length && one.every((r, i) => r.length === two[i]?.length);
  const out: Tris[] = [];
  const m = a.m;
  for (const [i, r] of one.entries()) {
    if (r.length < 6) continue;
    const idx: number[] = [];
    for (let k = 2; k < r.length / 2; k++) idx.push(0, k - 1, k);
    const r2 = two[i];
    if (!same || r2 === undefined) {
      out.push({ pts: transformPoints(m, r), off: undefined, idx });
      continue;
    }
    // Transform P = 2·R₁ − R₂ and hw·u = R₂ − R₁ in one pass. Only
    // the anchor takes the translation. Keep the arithmetic order of transformPoints.
    const pts: number[] = [];
    const off: number[] = [];
    for (let k = 0; k + 1 < r.length; k += 2) {
      const x1 = r[k] ?? 0, y1 = r[k + 1] ?? 0;
      const x2 = r2[k] ?? 0, y2 = r2[k + 1] ?? 0;
      const ax = 2 * x1 - x2, ay = 2 * y1 - y2;
      const dx = x2 - x1, dy = y2 - y1;
      const x = m[0] * dx + m[2] * dy + 0, y = m[1] * dx + m[3] * dy + 0;
      // An offset out of half-float range or too small to keep its direction needs the ordinary path.
      if (Math.abs(x) > 60_000 || Math.abs(y) > 60_000 || ((x !== 0 || y !== 0) && Math.hypot(x, y) < 1e-4)) return undefined;
      pts.push(m[0] * ax + m[2] * ay + m[4], m[1] * ax + m[3] * ay + m[5]);
      off.push(x, y);
    }
    out.push({ pts, off, idx });
  }
  return out;
}
