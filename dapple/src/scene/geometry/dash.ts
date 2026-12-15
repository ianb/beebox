// `style.strokeDasharray` for plain strokes, with Canvas2D semantics (`setLineDash`,
// `lineDashOffset`): lengths on, off, on, … in the shape's own coordinates;
// an odd list is repeated to make it even; the pattern starts again at the
// start of each subpath, `offset` along it; a closed subpath is dashed along its
// closing segment too, and a dash running on through its start is one dash
// joined at the seam (Skia's dash effect, which Canvas2D uses). Each
// dash becomes an open polyline the stroke code outlines with its joins and
// caps; a dash of zero length is a point that draws only its caps (a dotted
// line with round caps).
import type { Poly } from "./flatten.js";

type V = readonly [number, number];

/** A dash of zero length: where it is and the direction of the path there. */
export interface Dot {
  readonly p: V;
  readonly d: V;
}

/** The dash list as Canvas2D uses it: an odd list repeated once. */
function pattern(strokeDasharray: readonly number[]): readonly number[] {
  return strokeDasharray.length % 2 === 1 ? [...strokeDasharray, ...strokeDasharray] : strokeDasharray;
}

/** The pattern entry `offset` lands in (modulo the pattern's length) and what is left of it. */
function startOf(pat: readonly number[], offset: number): { index: number; left: number } {
  const total = pat.reduce((a, b) => a + b, 0);
  let o = ((offset % total) + total) % total;
  for (const [index, len] of pat.entries()) {
    if (o < len || (len === 0 && o === 0)) return { index, left: len - o };
    o -= len;
  }
  return { index: 0, left: pat[0] ?? 0 };
}

/** Whether the pattern starts inside, or at the start of, an on entry of non-zero length: only then does a dash run through a closed subpath's seam. */
const startsInDash = (pat: readonly number[], index: number): boolean => index % 2 === 0 && (pat[index] ?? 0) > 0;

/**
 * Add the last dash of a subpath. A closed subpath whose last dash runs on through (or ends at) the seam, as Skia's
 * dash effect does: one dash over the whole loop is the closed outline (joined all round); otherwise the last dash
 * continues into the first, so the seam takes a join, not two caps.
 */
function addLast(last: number[], a: { pieces: Poly[]; dots: readonly Dot[]; seam: boolean }): void {
  const first = a.pieces[0];
  if (a.seam && first === undefined && a.dots.length === 0) a.pieces.push({ pts: last, closed: true });
  else if (a.seam && first !== undefined) a.pieces[0] = { pts: [...last, ...first.pts.slice(2)], closed: false };
  else a.pieces.push({ pts: last, closed: false });
}

/** The last segment with a length: the seam is at its end (a repeated closing vertex adds a segment with none). */
function lastWithLength(at: (k: number) => V, segs: number): number {
  let k = segs - 1;
  while (k >= 0 && at(k)[0] === at(k + 1)[0] && at(k)[1] === at(k + 1)[1]) k--;
  return k;
}

function collapsedDots(poly: Poly, index: number): Dot[] {
  const [x, y] = poly.pts;
  return poly.pts.length >= 4 && x !== undefined && y !== undefined && index % 2 === 0 ? [{ p: [x, y], d: [1, 0] }] : [];
}

/** One subpath split into dashes, the pattern starting `offset` along it (Canvas2D `lineDashOffset`). */
export function dashPolys(poly: Poly, along: { strokeDasharray: readonly number[]; offset: number }): { pieces: Poly[]; dots: Dot[] } {
  const pat = pattern(along.strokeDasharray);
  const start = startOf(pat, along.offset);
  const pts = poly.pts;
  const n = pts.length / 2;
  const at = (k: number): V => [pts[2 * (k % n)] ?? 0, pts[2 * (k % n) + 1] ?? 0];
  const pieces: Poly[] = [];
  const dots: Dot[] = [];
  let { index, left } = start;
  let cur: number[] | undefined = index % 2 === 0 ? [...at(0)] : undefined;
  // A closed subpath's last dash that ends exactly at the seam: held, to join the first dash as one that runs on would.
  let held: number[] | undefined;
  const segs = poly.closed ? n : n - 1;
  const lastSeg = lastWithLength(at, segs);
  if (lastSeg < 0) return { pieces, dots: collapsedDots(poly, index) };
  for (let s = 0; s < segs; s++) {
    const a = at(s);
    const b = at(s + 1);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    const d: V = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const point = (t: number): V => [a[0] + d[0] * t, a[1] + d[1] * t];
    let t = 0;
    for (;;) {
      const step = Math.min(left, len - t);
      t += step;
      left -= step;
      if (cur !== undefined && step > 0) cur.push(...point(t));
      if (left > 0) break;
      // The current entry is used up: an on entry ends its dash here, an off entry starts one.
      const here = point(t);
      if (index % 2 === 0) {
        const atSeam = poly.closed && s === lastSeg && t >= len;
        if (cur !== undefined && cur.length >= 4 && atSeam) held = cur;
        else if (cur !== undefined && cur.length >= 4) pieces.push({ pts: cur, closed: false });
        else dots.push({ p: here, d });
        cur = undefined;
      } else {
        cur = [...here];
      }
      index = (index + 1) % pat.length;
      left = pat[index] ?? 0;
      if (t >= len && left > 0) break;
    }
  }
  const last = cur !== undefined && cur.length >= 4 ? cur : held;
  if (last !== undefined) addLast(last, { pieces, dots, seam: poly.closed && startsInDash(pat, start.index) });
  return { pieces, dots };
}
