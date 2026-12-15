// Which drawing lowering charges work to (work.ts): a group or shape with
// effects, or a brushed stroke. Its key is its name, else its call and index
// path in the scene; its label is its name, else its call and where it is.
import type { BrushExpander, Prepared } from "../scene/brush/expand.js";
import type { ShapeNode } from "../scene/nodes.js";
import type { ClipMask, Item, Job, R } from "./jobs.js";
import { drawnItems, heightOf, isEmpty, widthOf } from "./jobs.js";
import type { BrushDraw } from "./marks.js";
import type { NodePath } from "./node-path.js";
import type { Source, WorkTally } from "./work.js";

export type { WorkTally } from "./work.js";

/** Samples a prepared stroke draws (a dab, capsule or strip run each). */
const samplesOf = (p: Prepared): number => p.contours.reduce((n, c) => n + c.count, 0);

export class WorkSources {
  readonly #path: NodePath;
  readonly #ratio: number;
  readonly #work: WorkTally;
  readonly #expander: BrushExpander;

  constructor(a: { path: NodePath; ratio: number; work: WorkTally; expander: BrushExpander }) {
    this.#expander = a.expander;
    this.#path = a.path;
    this.#ratio = a.ratio;
    this.#work = a.work;
  }

  /**
   * The drawing being lowered: its key is its owning symbol, structural path, call and name (two drawings named
   * alike stay apart); its label, its name or else where it is. `box` (device px) places an unnamed one (inside a
   * symbol, in its raster). `clamped`: its effects were cut to the device-space ceiling, which the watch reports.
   */
  of(a: { name: string | undefined; call: string; box: R; clamped?: boolean }): Source {
    const symbol = this.#path.symbol;
    const inside = symbol === undefined ? "" : ` in symbol ${JSON.stringify(symbol)}`;
    const key = JSON.stringify([symbol ?? null, this.#path.indices, a.call, a.name ?? null]);
    const r = this.#ratio;
    const at = isEmpty(a.box) ? "" : ` at (${Math.round((a.box.x0 + a.box.x1) / 2 / r)}, ${Math.round((a.box.y0 + a.box.y1) / 2 / r)})`;
    const label = a.name !== undefined ? `${a.call} ${JSON.stringify(a.name)}${inside}` : `unnamed ${a.call}${at}${inside}`;
    return { key, label, symbol, symbols: this.#path.symbols, ...(a.clamped === true ? { clamped: true } : {}) };
  }

  /** A clip, with the drawing its edge tests are charged to when it is drawn from its rings (`chargeDrawn`). */
  clip(c: ClipMask): ClipMask {
    if (c.shapes.length > 0) c.src = this.of({ name: undefined, call: "clip", box: c.box });
    return c;
  }

  /** Brushed stroke `n`, lowered by `lower`: the preparations it made afresh are charged here; its dabs only if drawn (`chargeDrawn`). */
  brushed(...[n, lower]: [ShapeNode, () => BrushDraw | undefined]): (BrushDraw & { readonly src: Source }) | undefined {
    const before = this.#expander.stats.expanded;
    const d = lower();
    const missed = this.#expander.stats.expanded - before;
    if (d === undefined && missed === 0) return d;
    const src = this.of({ name: n.name, call: n.call, box: d?.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 } });
    this.#work.charge("brushMisses", missed, src);
    return d === undefined ? d : { ...d, src };
  }
}

/**
 * A bristle stroke lays a strip per bristle at each sample: per pixel of its width it costs about this many dabs per
 * bristle. Fitted 2026-11-22 at ratio 2: 150 changing strokes of weight 10 took 8 ms as chalk (36 M dab pixels) and
 * 76 ms as the 14-bristle default (43 M), about 8× per pixel, so 8/14.
 */
const PER_BRISTLE = 0.55;

/** A mark's or smear's dabs: each sample lays one about the stroke's width across, in device pixels (a bristle stroke, one per bristle, `PER_BRISTLE`). */
function dabArea(it: Item & { k: "mark" | "smear" }): number {
  if (it.k === "smear") return samplesOf(it.smear.prepared) * Math.max(1, it.smear.size) ** 2;
  const g = it.mark.gpu;
  const area = samplesOf(g.prepared) * Math.max(1, g.prepared.width * Math.sqrt(Math.abs(g.lin[0] * g.lin[3] - g.lin[1] * g.lin[2]))) ** 2;
  // The bristles the GPU lays: the count rounded as packing rounds it (brush-pack.ts).
  return g.brush.kind === "bristle" ? area * Math.max(1, Math.round(g.brush.bristles) * PER_BRISTLE) : area;
}

/** Test hook: the dabs charged for one drawn mark or smear item. */
export const dabAreaOf = (it: Item & { k: "mark" | "smear" }): number => dabArea(it);

/**
 * Charge the work only drawn jobs do (`jobs` as encoding takes them): brush dabs of the items encoding keeps (the
 * marks the atlas lays), ring clips' edge tests, and effects cut to the device-space ceiling (reported once drawn).
 */
export function chargeDrawn(...[jobs, work]: [readonly Job[], WorkTally]): void {
  for (const j of jobs) {
    if (j.src?.clamped === true && j.fx !== undefined) work.clamped.push(j.src);
    for (const it of drawnItems(j)) if (it.k === "mark" || it.k === "smear") work.charge("brushArea", dabArea(it), it.src);
    for (const c of j.clips) {
      const edges = c.shapes.reduce((total, rings) => rings.reduce((n, r) => n + r.length / 2, total), 0);
      if (edges > 0 && !isEmpty(c.box)) work.charge("clipEdges", widthOf(c.box) * heightOf(c.box) * edges, c.src);
    }
  }
}
