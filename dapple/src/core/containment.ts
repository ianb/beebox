// A chain is a union of the convex hulls of consecutive disks. Local
// containment at corresponding disks implies containment on each link.
import { SketchUsageError } from "./errors.js";
import type { Vec2 } from "./paint.js";

export type Section = readonly [x: number, y: number, radius: number];
export interface CoverChainOptions {
  readonly body: readonly (readonly Section[])[];
  readonly clearance?: number;
  readonly maxGrowth?: number;
}

function check(chain: readonly Section[]): void {
  if (chain.length === 0) throw new SketchUsageError({ detail: "A chain needs at least one section" });
  for (const [x, y, r] of chain) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) {
      throw new SketchUsageError({ detail: "Each section needs a finite center and a positive finite radius" });
    }
  }
}

/** Grow around corresponding sections. maxGrowth is a diagnostic, never
 * a clamp. Use withinBudget to reject a pose before drawing the result. */
export function coverChain(cut: readonly Section[], options: CoverChainOptions) {
  check(cut);
  const pad = options.clearance ?? 0, budget = options.maxGrowth;
  if (!(Number.isFinite(pad) && pad >= 0) || (budget !== undefined && !(Number.isFinite(budget) && budget >= 0))) {
    throw new SketchUsageError({ detail: "Chain clearance and maxGrowth must be finite and nonnegative" });
  }
  for (const layer of options.body) {
    check(layer);
    if (layer.length !== cut.length) throw new SketchUsageError({ detail: "Match chain sections one for one" });
  }
  const growth: number[] = [];
  let peak = 0;
  const chain = cut.map(([x, y, r], i): Section => {
    let radius = r;
    for (const layer of options.body) {
      const disk = layer[i];
      if (!disk) throw new SketchUsageError({ detail: "Missing body section" });
      radius = Math.max(radius, Math.hypot(disk[0] - x, disk[1] - y) + disk[2] + pad);
    }
    if (!Number.isFinite(radius)) throw new SketchUsageError({ detail: "Chain radius overflow" });
    growth.push(radius - r);
    peak = Math.max(peak, radius - r);
    return [x, y, radius];
  });
  return { chain, growth, peak, withinBudget: budget === undefined || peak <= budget };
}

// Each support plane touches the larger of the two projected disks along
// its normal. Intersect consecutive planes. The resulting polygon surrounds
// the entire link, even for coincident centers or a nested pair of disks.
const sides = 32;
const turn = Math.PI * 2 / sides;
const normals = Array.from({ length: sides }, (_, i): Vec2 => [Math.cos(i * turn), Math.sin(i * turn)]);

function panel(a: Section, b: Section): Vec2[] {
  const support = normals.map(([x, y]) => Math.max(
    a[2], (b[0] - a[0]) * x + (b[1] - a[1]) * y + b[2],
  ));
  return normals.map(([x, y], i) => {
    const h = support[i] ?? 0, next = support[(i + 1) % sides] ?? 0;
    const tangent = (next - h * Math.cos(turn)) / Math.sin(turn);
    return [a[0] + h * x - tangent * y, a[1] + h * y + tangent * x];
  });
}

/** One opaque polygon per link, or one disk for a one-section chain.
 * Keep the same orientation of the sampled normals for all layers. */
export function chainPanels(chain: readonly Section[]): Vec2[][] {
  check(chain);
  const first = chain[0];
  if (chain.length === 1 && first) return [panel(first, first)];
  return chain.slice(1).map((end, i) => panel(chain[i] ?? end, end));
}
