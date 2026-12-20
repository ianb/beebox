// Projected cloth. Bodies and cloth are piecewise-linear horizontal spans.
// The common knot set makes the containment check hold between rows too.
import { assertUnit, SketchUsageError } from "./errors.js";
import type { Vec2 } from "./paint.js";
import type { Point3 } from "./body.js";

export type FabricRow = readonly [y: number, left: number, right: number];
export type FabricGrid = readonly (readonly (Vec2 | Point3)[])[];

function check(rows: readonly FabricRow[]) {
  let prev = -Infinity;
  for (const [y, left, right] of rows) {
    if (!Number.isFinite(y) || y <= prev || !Number.isFinite(left) || !Number.isFinite(right) || left > right) {
      throw new SketchUsageError({ detail: "Fabric rows need finite [y, left, right] with increasing y and left <= right" });
    }
    prev = y;
  }
  if (rows.length < 2) throw new SketchUsageError({ detail: "A fabric profile needs at least two rows" });
}

function reader(rows: readonly FabricRow[]) {
  check(rows);
  let i = 1;
  return (y: number): FabricRow | undefined => {
    while ((rows[i]?.[0] ?? Infinity) < y) i++;
    const a = rows[i - 1], b = rows[i];
    if (!a || !b || a[0] > y) return undefined;
    const t = (y - a[0]) / (b[0] - a[0]);
    return [y, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };
}

// Preserve the cloth grid for material coordinates. A peak between two
// rows pushes both endpoints out by the shortfall. Earlier bounds still hold.
function onClothGrid(cloth: readonly FabricRow[], fitted: FabricRow[]): FabricRow[] {
  const heights = new Set(cloth.map(row => row[0]));
  const rows = fitted.filter(row => heights.has(row[0])).map(([y, l, r]): [number, number, number] => [y, l, r]);
  let i = 1;
  for (const row of fitted) {
    while ((rows[i]?.[0] ?? Infinity) < row[0]) i++;
    const a = rows[i - 1], b = rows[i];
    if (!a || !b || row[0] === a[0] || row[0] === b[0]) continue;
    const t = (row[0] - a[0]) / (b[0] - a[0]);
    for (const side of [1, 2] as const) {
      const delta = row[side] - (a[side] + (b[side] - a[side]) * t);
      if (side === 1 ? delta < 0 : delta > 0) {
        a[side] += delta;
        b[side] += delta;
      }
    }
  }
  return rows;
}

/** Expand a garment to contain every body span over its covered height.
 * Join rows with straight lines. keepRows preserves the cloth's row count. */
export function coverRows(
  cloth: readonly FabricRow[],
  options: { readonly body: readonly (readonly FabricRow[])[]; readonly clearance?: number; readonly keepRows?: boolean },
): FabricRow[] {
  const pad = options.clearance ?? 0;
  if (!Number.isFinite(pad) || pad < 0) throw new SketchUsageError({ detail: "Fabric clearance must be finite and nonnegative" });
  const desired = reader(cloth);
  const bodies = options.body.map(reader);
  const first = cloth[0], last = cloth.at(-1);
  if (!first || !last) throw new SketchUsageError({ detail: "Missing garment rows" });
  const ys = new Set(cloth.map(row => row[0]));
  for (const body of options.body) for (const [y] of body) {
    if (y > first[0] && y < last[0]) ys.add(y);
  }
  const fitted = [...ys].toSorted((a, b) => a - b).map((y): FabricRow => {
    const base = desired(y);
    if (!base) throw new SketchUsageError({ detail: "Row outside garment" });
    let left = base[1], right = base[2];
    for (const at of bodies) {
      const row = at(y);
      if (row) {
        left = Math.min(left, row[1] - pad);
        right = Math.max(right, row[2] + pad);
      }
    }
    return [y, left, right];
  });
  return options.keepRows ? onClothGrid(cloth, fitted) : fitted;
}

/** Locate a normalized fabric coordinate in a column-major grid. Depth is
 * ignored here. Order overlapping panels in the painter. */
export function fabricPoint(grid: FabricGrid, uv: Vec2): Vec2 {
  const [u, v] = uv;
  assertUnit(u, "fabric u");
  assertUnit(v, "fabric v");
  const w = grid.length - 1, h = (grid[0]?.length ?? 0) - 1;
  const x = u * w, y = v * h;
  const i = Math.min(w - 1, Math.floor(x)), j = Math.min(h - 1, Math.floor(y));
  const l = grid[i], r = grid[i + 1];
  if (w < 1 || h < 1 || l?.length !== h + 1 || r?.length !== h + 1) {
    throw new SketchUsageError({ detail: "Fabric needs a rectangular grid of at least two columns and two rows" });
  }
  const tl = l[j], bl = l[j + 1], tr = r[j], br = r[j + 1];
  if (!tl || !bl || !tr || !br) throw new SketchUsageError({ detail: "Missing fabric point" });
  const a = x - i, b = y - j;
  const at = (k: 0 | 1) => (1 - a) * ((1 - b) * tl[k] + b * bl[k])
    + a * ((1 - b) * tr[k] + b * br[k]);
  return [at(0), at(1)];
}
