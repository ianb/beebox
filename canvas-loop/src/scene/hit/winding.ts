// Nonzero winding for the hit walk's fills and clips (areas.ts): one ring's
// winding number about a point, and a flattened outline's edges bucketed by
// y, so a grid of points sums only the edges that can cross each point's row.
import type { Vec2 } from "../../core/paint.js";
import type { Poly } from "../geometry/flatten.js";

/** Winding number of closed ring `r` (flat `[x0, y0, x1, y1, …]`) about `p`. */
export function winding(r: readonly number[], p: Vec2): number {
  const [px, py] = p;
  let w = 0;
  const n = r.length;
  for (let i = 0; i < n; i += 2) {
    const x0 = r[i] ?? 0;
    const y0 = r[i + 1] ?? 0;
    const x1 = r[(i + 2) % n] ?? 0;
    const y1 = r[(i + 3) % n] ?? 0;
    const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
    if (y0 <= py) {
      if (y1 > py && side > 0) w++;
    } else if (y1 <= py && side < 0) w--;
  }
  return w;
}

/**
 * A flattened outline's edges bucketed by y, for a grid's many points: a point's winding number adds only the edges
 * whose y range can hold it, the only ones `winding` counts, with the same arithmetic, so the sum is the same.
 */
export class Rows {
  readonly #edges: number[] = [];
  readonly #rows: number[][];
  readonly #base: number;
  readonly #size: number;

  constructor(polys: readonly Poly[]) {
    for (const { pts: r } of polys) {
      const n = r.length;
      for (let i = 0; i < n; i += 2) this.#edges.push(r[i] ?? 0, r[i + 1] ?? 0, r[(i + 2) % n] ?? 0, r[(i + 3) % n] ?? 0);
    }
    const count = this.#edges.length / 4;
    const ys = this.#edges.filter((_, k) => k % 2 === 1);
    this.#base = Math.min(...ys);
    const span = Math.max(...ys) - this.#base;
    const buckets = span > 0 && Number.isFinite(span) ? Math.min(4096, Math.max(1, count)) : 1;
    this.#size = span > 0 && Number.isFinite(span) ? span / buckets : 1;
    this.#rows = Array.from({ length: buckets }, () => []);
    for (let e = 0; e < count; e++) {
      const [ya, yb] = [this.#edges[4 * e + 1] ?? 0, this.#edges[4 * e + 3] ?? 0];
      const [lo, hi] = [this.#row(Math.min(ya, yb)), this.#row(Math.max(ya, yb))];
      for (let b = lo; b <= hi; b++) this.#rows[b]?.push(e);
    }
  }

  #row(y: number): number {
    return Math.max(0, Math.min(this.#rows.length - 1, Math.floor((y - this.#base) / this.#size)));
  }

  /** `winding` summed over every ring, from the edges in the point's row. */
  wind(p: Vec2): number {
    const [px, py] = p;
    if (!(py >= this.#base && py <= this.#base + this.#size * this.#rows.length)) return 0;
    let w = 0;
    for (const e of this.#rows[this.#row(py)] ?? []) {
      const [x0, y0, x1, y1] = [this.#edges[4 * e] ?? 0, this.#edges[4 * e + 1] ?? 0, this.#edges[4 * e + 2] ?? 0, this.#edges[4 * e + 3] ?? 0];
      const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
      if (y0 <= py) {
        if (y1 > py && side > 0) w++;
      } else if (y1 <= py && side < 0) w--;
    }
    return w;
  }
}
