// Which drawing lowering charges work to (work.ts): a group or shape with
// effects, or a brushed stroke. Its key is its name, else its call and index
// path in the scene; its label is its name, else its call and where it is.
import type { BrushExpander, Prepared } from "../scene/brush/expand.js";
import type { ShapeNode } from "../scene/nodes.js";
import type { ClipMask, R } from "./jobs.js";
import { heightOf, isEmpty, widthOf } from "./jobs.js";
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

  /** The drawing being lowered; `box` (device px) places an unnamed one (inside a picture, in its raster). */
  of(a: { name: string | undefined; call: string; box: R }): Source {
    const picture = this.#path.picture;
    const inside = picture === undefined ? "" : ` in picture ${JSON.stringify(picture)}`;
    if (a.name !== undefined) return { key: `${a.call} ${JSON.stringify(a.name)}`, label: `${a.call} ${JSON.stringify(a.name)}${inside}` };
    const r = this.#ratio;
    const at = isEmpty(a.box) ? "" : ` at (${Math.round((a.box.x0 + a.box.x1) / 2 / r)}, ${Math.round((a.box.y0 + a.box.y1) / 2 / r)})`;
    return { key: `${a.call}@${this.#path.indices}`, label: `unnamed ${a.call}${at}${inside}` };
  }

  /** A clip drawn from its outline's rings (not one simple shape's coverage): each pixel of its box tests every edge. */
  clip(c: ClipMask): ClipMask {
    const edges = c.rings.reduce((n, r) => n + r.length / 2, 0);
    if (edges > 0 && !isEmpty(c.box)) this.#work.charge("clipEdges", widthOf(c.box) * heightOf(c.box) * edges, this.of({ name: undefined, call: "clip", box: c.box }));
    return c;
  }

  /** Brushed stroke `n`, lowered by `lower`: the preparations it made afresh, and its dabs (each about the stroke's width across, in device px). */
  brushed(...[n, lower]: [ShapeNode, () => BrushDraw | undefined]): BrushDraw | undefined {
    const before = this.#expander.stats.expanded;
    const d = lower();
    const missed = this.#expander.stats.expanded - before;
    if (d === undefined && missed === 0) return d;
    const src = this.of({ name: n.name, call: n.call, box: d?.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 } });
    this.#work.charge("brushMisses", missed, src);
    if (d === undefined) return d;
    const g = d.k === "mark" ? d.mark.gpu : d.smear;
    const across = d.k === "mark" ? g.prepared.width * Math.sqrt(Math.abs(g.lin[0] * g.lin[3] - g.lin[1] * g.lin[2])) : d.smear.size;
    this.#work.charge("brushArea", samplesOf(g.prepared) * Math.max(1, across) ** 2, src);
    return d;
  }
}
