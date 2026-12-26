// The faint-mark warning (dev-loop row 42), the Canvas2D painter's rule, kept:
// a brushed mark whose strongest pixel lands under 8% opacity, after its
// brush, paint and paper grain, may be hard to see, and an agent could
// spend a render cycle finding that out. Shape, group and placement
// fades are excluded. Rare faint bristles in a texture are expected. The renderer
// measures each mark (gpu/peaks.ts); this decides which to warn about: each
// figure line once per run, at most 8, then one line saying the rest are
// suppressed. `gesture: { faint: true }` marks are never measured. A warning
// says where the mark is: the center of its outline's box, in its symbol's
// coordinates or the canvas's, since a helper's line does not say which of its
// marks is the faint one.
import { polylines } from "../../scene/geometry/flatten.js";
import { apply, maxScale } from "../../scene/mat.js";
import type { Geom, Mat } from "../../scene/nodes.js";

/** A mark whose strongest pixel is under this opacity is a warning candidate. */
export const FAINT = 0.08;
export const MAX_FAINT_WARNINGS = 8;

/** One measured mark: its call, its strength, and the figure line that drew it. */
export interface MeasuredMark {
  readonly call: string;
  readonly alpha: number;
  readonly bristle?: boolean;
  /** The mark is inside a clip, and `alpha` is the peak of what the clip lets through. */
  readonly clipped?: boolean | undefined;
  readonly line: string | undefined;
  /** The symbol version whose body drew it, as `symbol "tuft" [1]`; undefined at the top level. */
  readonly symbol?: string | undefined;
  /** The center of the mark's outline box, in its symbol's coordinates (or the canvas's at the top level). */
  readonly center?: readonly [number, number] | undefined;
}

/** The box around `geom`'s drawn outline under `matrix` as [x0, y0, x1, y1] (a path's trailing `move` draws nothing and is left out); undefined when it draws no outline. */
export function markBox(geom: Geom, matrix: Mat): [number, number, number, number] | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  // Flattened fine enough for the coordinates the warning prints.
  for (const poly of polylines(geom, Math.max(1, maxScale(matrix)))) {
    for (let i = 0; i + 1 < poly.pts.length; i += 2) {
      const [x, y] = apply(matrix, [poly.pts[i] ?? 0, poly.pts[i + 1] ?? 0]);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return x0 <= x1 ? [x0, y0, x1, y1] : undefined;
}

/** The center of the box around `geom`'s drawn outline under `matrix`. */
export function markCenter(geom: Geom, matrix: Mat): [number, number] {
  const b = markBox(geom, matrix);
  return b === undefined ? [Number.NaN, Number.NaN] : [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
}

/** `line in symbol "tuft" [1], centered at (12,30) in the symbol's coordinates`: the call, and where its mark is. */
function where(m: MeasuredMark): string {
  const c = m.center;
  const at = c === undefined || !Number.isFinite(c[0]) ? "" : `centered at (${Math.round(c[0])},${Math.round(c[1])}) in ${m.symbol === undefined ? "canvas" : "the symbol's"} coordinates`;
  if (m.symbol === undefined) return at === "" ? m.call : `${m.call} ${at}`;
  return `${m.call} in ${m.symbol}${at === "" ? "" : `, ${at}`}`;
}

/** What a run has warned about so far. */
export interface FaintState {
  readonly lines: Set<string>;
  count: number;
}

export const faintState = (): FaintState => ({ lines: new Set(), count: 0 });

// A dry or tapering bristle stroke can leave a few flecks in a painted texture.
// Only compare strokes made at the same call site in the same symbol this frame.
function bristleCounts(marks: readonly MeasuredMark[]): Map<string, { total: number; faint: number }> {
  const counts = new Map<string, { total: number; faint: number }>();
  for (const m of marks) {
    if (!m.bristle || m.line === undefined) continue;
    const key = `${m.symbol ?? ""}|${m.line}`;
    const n = counts.get(key) ?? { total: 0, faint: 0 };
    n.total++;
    if (m.alpha < FAINT) n.faint++;
    counts.set(key, n);
  }
  return counts;
}

/** The warnings for one rendered tick's marks, given what the run warned about before (`state`, updated). */
export function faintWarnings(marks: readonly MeasuredMark[], state: FaintState): string[] {
  const out: string[] = [];
  let counts: ReturnType<typeof bristleCounts> | undefined;
  for (const m of marks) {
    if (m.alpha >= FAINT || state.count > MAX_FAINT_WARNINGS) continue;
    const key = m.line ?? "";
    if (state.lines.has(key)) continue;
    if (m.bristle && key && marks.length >= 30) {
      counts ??= bristleCounts(marks);
      const n = counts.get(`${m.symbol ?? ""}|${key}`);
      if (n && n.total >= 30 && n.faint * 10 < n.total) continue;
    }
    state.lines.add(key);
    state.count++;
    if (state.count > MAX_FAINT_WARNINGS) {
      out.push("faint marks: more marks have low peak opacity. Further warnings suppressed (docs/perf.md#faint-marks)");
      continue;
    }
    const peak = m.alpha > 0 && m.alpha < 0.01 ? "<1" : Math.floor(m.alpha * 100);
    out.push(`faint mark (${where(m)}): peak opacity ${peak}% after paint, brush and paper grain, before shape or group fades. ${m.clipped === true ? "The mark is inside a clip, which may show only its edge. " : ""}If the mark is hard to see, raise paint alpha or brush opacity. For intentional texture use gesture: { faint: true } (docs/perf.md#faint-marks)${m.line === undefined ? "" : ` (at ${m.line})`}`);
  }
  return out;
}
