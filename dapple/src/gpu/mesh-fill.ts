// A fill of several rings as triangles (mesh-geometry.ts). Under nonzero, rings all wound
// one way fill their union, each triangulated alone (one shape id keeps an
// overlap from blending twice). Otherwise the rings must each be simple and
// not touch or cross one another, so the selected rule
// fills the region inside a ring and outside the rings directly inside it
// when its winding passes the rule. Each such face is its outer ring with
// those inner rings bridged in as holes (a cut from each hole's leftmost
// point to a vertex of the outer ring it can see, as earcut does), then ear
// clipped. A triangulation whose area is not the faces' area is refused, so
// a fill is meshed exactly or left to the ordinary path.
import type { FillRule } from "../core/paint.js";
import { insideByRule } from "../core/point-tests.js";
import { ringArea } from "../scene/geometry/ring.js";
import { triangulate } from "./mesh-geometry.js";
import { isSimpleRing, withoutRepeats } from "./rings.js";

const at = (r: readonly number[], i: number): [number, number] => [r[2 * i] ?? 0, r[2 * i + 1] ?? 0];

const reversed = (r: readonly number[]): number[] => {
  const o: number[] = [];
  for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i] ?? 0, r[i + 1] ?? 0);
  return o;
};

function contains(r: readonly number[], p: readonly [number, number]): boolean {
  let inside = false;
  const n = r.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = at(r, i);
    const [xj, yj] = at(r, j);
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

type P = readonly [number, number];
const orient = (...[p, q, r]: [P, P, P]): number => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const within = (...[p, q, r]: [P, P, P]): boolean => Math.min(p[0], r[0]) <= q[0] && q[0] <= Math.max(p[0], r[0]) && Math.min(p[1], r[1]) <= q[1] && q[1] <= Math.max(p[1], r[1]);

/** Whether segments ab and cd touch or cross. */
function meet(...[a, b, c, d]: [P, P, P, P]): boolean {
  const [o1, o2, o3, o4] = [orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)];
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && within(a, c, b)) || (o2 === 0 && within(a, d, b)) || (o3 === 0 && within(c, a, d)) || (o4 === 0 && within(c, b, d));
}

const boxOf = (r: readonly number[]): [number, number, number, number] => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 1 < r.length; i += 2) {
    x0 = Math.min(x0, r[i] ?? 0);
    x1 = Math.max(x1, r[i] ?? 0);
    y0 = Math.min(y0, r[i + 1] ?? 0);
    y1 = Math.max(y1, r[i + 1] ?? 0);
  }
  return [x0, y0, x1, y1];
};

/**
 * Whether a ring is simple: no two non-adjacent edges touch or cross, a touch being a point of one on the other (not
 * merely on its line, as `isSimpleRing` counts it for clips). Rings of up to 256 points are tested pair by pair;
 * longer ones take `isSimpleRing`'s sweep.
 */
function simple(ring: readonly number[]): boolean {
  const r = withoutRepeats(ring);
  const n = r.length / 2;
  if (n > 256) return isSimpleRing(ring);
  if (n < 3) return false;
  // Reuse the endpoints across the quadratic pair check. Only edges
  // with overlapping closed boxes can touch, including at a vertex.
  const points = Array.from({ length: n }, (_, i) => at(r, i));
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    if (a === undefined || b === undefined) return false;
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
    const y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j], d = points[(j + 1) % n];
      if (c === undefined || d === undefined) return false;
      if (Math.max(c[0], d[0]) < x0 || Math.min(c[0], d[0]) > x1 || Math.max(c[1], d[1]) < y0 || Math.min(c[1], d[1]) > y1) continue;
      if (meet(a, b, c, d)) return false;
    }
  }
  return true;
}

/** Whether any two rings touch or cross. */
function anyMeet(rings: readonly (readonly number[])[]): boolean {
  const boxes = rings.map(boxOf);
  for (let a = 0; a < rings.length; a++) {
    for (let b = a + 1; b < rings.length; b++) {
      const [p, q] = [boxes[a], boxes[b]];
      const ra = rings[a];
      const rb = rings[b];
      if (p === undefined || q === undefined || ra === undefined || rb === undefined) continue;
      if (p[2] < q[0] || q[2] < p[0] || p[3] < q[1] || q[3] < p[1]) continue;
      const na = ra.length / 2;
      const nb = rb.length / 2;
      for (let i = 0; i < na; i++) {
        for (let j = 0; j < nb; j++) if (meet(at(ra, i), at(ra, (i + 1) % na), at(rb, j), at(rb, (j + 1) % nb))) return true;
      }
    }
  }
  return false;
}

/** `outer` (positive area) with `holes` (negative area) bridged in, as one ring. */
function bridged(...[outer, holes]: [readonly number[], readonly (readonly number[])[]]): number[] {
  let ring = [...outer];
  const ordered = holes.map((h) => {
    let left = 0;
    for (let i = 1; i < h.length / 2; i++) if ((h[2 * i] ?? 0) < (h[2 * left] ?? 0)) left = i;
    return { h, left };
  }).toSorted((p, q) => (p.h[2 * p.left] ?? 0) - (q.h[2 * q.left] ?? 0));
  for (const { h, left } of ordered) {
    const p = at(h, left);
    const n = ring.length / 2;
    // The nearest ring vertex to the left that p can see: the segment crosses no edge of the ring or of any hole
    // (edges ending at either end excepted).
    const others = ordered.map((o) => o.h);
    const sees = (q: P): boolean => {
      const blocked = (r: readonly number[]): boolean => {
        const m = r.length / 2;
        for (let k = 0; k < m; k++) {
          const e0 = at(r, k);
          const e1 = at(r, (k + 1) % m);
          const ends = (e: P): boolean => (e[0] === p[0] && e[1] === p[1]) || (e[0] === q[0] && e[1] === q[1]);
          if (ends(e0) || ends(e1)) continue;
          if (meet(p, q, e0, e1)) return true;
        }
        return false;
      };
      return !blocked(ring) && !others.some(blocked);
    };
    let pick = -1;
    let near = Infinity;
    for (let i = 0; i < n; i++) {
      const q = at(ring, i);
      if (q[0] > p[0]) continue;
      const dist = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (dist < near && sees(q)) {
        near = dist;
        pick = i;
      }
    }
    if (pick < 0) return [];
    const [qx, qy] = at(ring, pick);
    const hn = h.length / 2;
    const hole: number[] = [];
    for (let k = 0; k <= hn; k++) hole.push(...at(h, (left + k) % hn));
    ring = [...ring.slice(0, 2 * pick + 2), ...hole, qx, qy, ...ring.slice(2 * pick + 2)];
  }
  return ring;
}

/** Triangles for a fill of several simple rings that do not meet, by the fill rule; undefined when they meet or the result is not exact. */
export function ringsTris(rings: readonly (readonly number[])[], rule?: FillRule): { pts: number[]; idx: number[] }[] | undefined {
  if (!rings.every((r) => simple(r))) return undefined;
  const areas = rings.map(ringArea);
  // Rings all wound one way fill their union under nonzero, overlapping or not: each is triangulated alone and
  // drawn as one shape, whose single depth id keeps an overlap from blending twice.
  if (rule !== "evenodd" && (areas.every((a) => a > 0) || areas.every((a) => a < 0))) {
    const each = rings.map((r) => ({ pts: [...r], idx: triangulate(r) }));
    return each.every((t) => t.idx !== undefined) ? each.map((t) => ({ pts: t.pts, idx: t.idx ?? [] })) : undefined;
  }
  if (anyMeet(rings)) return undefined;
  // Each ring's parent: the smallest ring containing it.
  const parent = rings.map((r, i) => {
    let best = -1;
    for (const [j, q] of rings.entries()) {
      if (j === i || Math.abs(areas[j] ?? 0) <= Math.abs(areas[i] ?? 0) || !contains(q, at(r, 0))) continue;
      if (best < 0 || Math.abs(areas[j] ?? 0) < Math.abs(areas[best] ?? 0)) best = j;
    }
    return best;
  });
  const winding = new Map<number, number>();
  const windingOf = (i: number): number => {
    const hit = winding.get(i);
    if (hit !== undefined) return hit;
    const p = parent[i] ?? -1;
    const w = (p < 0 ? 0 : windingOf(p)) + Math.sign(areas[i] ?? 0);
    winding.set(i, w);
    return w;
  };
  const out: { pts: number[]; idx: number[] }[] = [];
  for (const [i, r] of rings.entries()) {
    if (!insideByRule(windingOf(i), rule)) continue;
    const outer = (areas[i] ?? 0) > 0 ? [...r] : reversed(r);
    const holes = rings.flatMap((h, k) => (parent[k] === i ? [(areas[k] ?? 0) < 0 ? [...h] : reversed(h)] : []));
    const pts = holes.length === 0 ? outer : bridged(outer, holes);
    const idx = triangulate(pts);
    if (idx === undefined || pts.length === 0) return undefined;
    let sum = 0;
    for (let t = 0; t + 2 < idx.length; t += 3) sum += Math.abs(ringArea([...at(pts, idx[t] ?? 0), ...at(pts, idx[t + 1] ?? 0), ...at(pts, idx[t + 2] ?? 0)]));
    const want = Math.abs(ringArea(outer)) - holes.reduce((a, h) => a + Math.abs(ringArea(h)), 0);
    if (Math.abs(sum - want) > 1e-6 * Math.max(1, Math.abs(want))) return undefined;
    out.push({ pts, idx });
  }
  return out;
}
