// The faint-mark warning (dev-loop row 42), the Canvas2D painter's rule, kept:
// a brushed mark whose strongest pixel lands under 8% opacity, after its
// brush, paint and paper grain, cannot be seen, and an agent would otherwise
// spend a render cycle finding that out. The opacity of the groups and
// placements around a mark is not counted, so a fade does not warn. The renderer
// measures each mark (gpu/peaks.ts); this decides which to warn about: each
// sketch line once per run, at most 8, then one line saying the rest are
// suppressed. `gesture({ faint: true })` marks are never measured. A warning
// says where the mark is: the center of its outline's box, in its picture's
// coordinates or the canvas's, since a helper's line does not say which of its
// marks is the faint one.
import { polylines } from "../../scene/geometry/flatten.js";
import { apply, maxScale } from "../../scene/mat.js";
import type { Geom, Mat } from "../../scene/nodes.js";

/** A mark whose strongest pixel is under this opacity counts as too faint to see. */
export const FAINT = 0.08;
export const MAX_FAINT_WARNINGS = 8;

/** One measured mark: its call, its strength, and the sketch line that drew it. */
export interface MeasuredMark {
  readonly call: string;
  readonly alpha: number;
  readonly line: string | undefined;
  /** The picture version whose body drew it, as `picture "tuft" [1]`; undefined at the top level. */
  readonly picture?: string | undefined;
  /** The center of the mark's outline box, in its picture's coordinates (or the canvas's at the top level). */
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

/** `line in picture "tuft" [1], centered at (12,30) in the picture's coordinates`: the call, and where its mark is. */
function where(m: MeasuredMark): string {
  const c = m.center;
  const at = c === undefined || !Number.isFinite(c[0]) ? "" : `centered at (${Math.round(c[0])},${Math.round(c[1])}) in ${m.picture === undefined ? "canvas" : "the picture's"} coordinates`;
  if (m.picture === undefined) return at === "" ? m.call : `${m.call} ${at}`;
  return `${m.call} in ${m.picture}${at === "" ? "" : `, ${at}`}`;
}

/** What a run has warned about so far. */
export interface FaintState {
  readonly lines: Set<string>;
  count: number;
}

export const faintState = (): FaintState => ({ lines: new Set(), count: 0 });

/** The warnings for one rendered frame's marks, given what the run warned about before (`state`, updated). */
export function faintWarnings(marks: readonly MeasuredMark[], state: FaintState): string[] {
  const out: string[] = [];
  for (const m of marks) {
    if (m.alpha >= FAINT || state.count > MAX_FAINT_WARNINGS) continue;
    const key = m.line ?? "";
    if (state.lines.has(key)) continue;
    state.lines.add(key);
    state.count++;
    if (state.count > MAX_FAINT_WARNINGS) {
      out.push("faint marks: more marks are too faint to see; further warnings suppressed");
      continue;
    }
    out.push(`faint mark (${where(m)}): its paint, brush and paper grain reach only ${Math.round(m.alpha * 100)}% opacity, so it will barely show; raise the paint's alpha or the brush's opacity, or add gesture({ faint: true }) if faint is intended (group and placement opacity are not counted, so fading with them does not warn)${m.line === undefined ? "" : ` (at ${m.line})`}`);
  }
  return out;
}
