// Testing mode's checks over what the recorder records, made together when a
// recorder audits: drawings off the canvas (off-canvas.ts), text checks
// (text-checks.ts), and the call site of each brushed mark the renderer may
// find too faint to see (its readback happens after the frame's render).
import type { RegionAudit } from "../../core/regions.js";
import type { Children } from "./children.js";
import type { RecorderNotes } from "./notes/record.js";
import { inkBox } from "../bounds.js";
import { CallSites } from "../call-site.js";
import type { CallSite } from "../call-site.js";
import type { Style } from "../../core/tea.js";
import { brushedEnds } from "./style.js";
import type { Mat, ShapeNode, ShapeStyle } from "../nodes.js";
import { OffCanvas } from "./off-canvas.js";
import { TextChecks } from "./text-checks.js";
import type { GlyphMissing } from "./text-checks.js";

export type { RegionAudit };

/** A brushed mark's call, the symbol version whose body drew it (undefined at the top level), and the transform to that symbol's coordinates (or the canvas's). */
export interface MarkSite {
  readonly line: CallSite;
  readonly symbol: string | undefined;
  readonly matrix: Mat;
}

export class Audit {
  readonly offCanvas: OffCanvas;
  readonly text: TextChecks;
  /** The run's call sites: one stack per place the figure draws from. */
  readonly sites = new CallSites();
  /** Brushed marks whose strength the faint-mark check judges, with where the figure drew them. */
  readonly #marks = new WeakMap<ShapeNode, MarkSite>();

  /** Brushes and line-end keys warned about this run: one style is often shared by many calls. */
  readonly #ends = new Set<string>();

  constructor(canvas: { width: number; height: number }, o: { glyphMissing: GlyphMissing | undefined; fontKnown: ((family: string) => boolean) | undefined; warn: (once: string, a: { message: string; line: string | undefined }) => void }) {
    this.offCanvas = new OffCanvas(canvas);
    this.text = new TextChecks(o);
  }

  begin(): void {
    this.offCanvas.begin();
    this.text.begin();
  }

  /** The frame's draw returned. */
  end(): void {
    this.offCanvas.end();
    this.text.end();
  }

  /** The warning for a brushed stroke given line ends or corners, which only a plain stroke has: once per run for each brush and set of keys. */
  brushEnds(style: Style, at: { call: string; resolved: ShapeStyle }): string | undefined {
    const found = brushedEnds(style, at.resolved);
    if (found === undefined) return undefined;
    const { keys, brush } = found;
    if (this.#ends.has(`${brush} ${keys}`)) return undefined;
    this.#ends.add(`${brush} ${keys}`);
    return `${at.call}: a brushed stroke ignores ${keys}: the brush (${brush}) shapes its own ends and corners. Leave ${keys.includes("/") ? "them" : "it"} out, or leave out the brush for a plain stroke (docs/draw-styles.md#style)`;
  }

  /**
   * The walk reached a shape made at `site`; `seen` is false in mask artwork (a
   * stencil). A brushed stroke that is drawn, not erased and not marked
   * `gesture({ faint: true })` keeps its call site for the faint-mark check.
   */
  shape(node: ShapeNode, a: { seen: boolean; site: CallSite; symbol: string | undefined; matrix: Mat }): void {
    const s = node.style;
    if (a.seen && s.brush !== undefined && s.stroke !== undefined && !s.erase && s.brush.gesture.faint !== true) this.#marks.set(node, { line: a.site, symbol: a.symbol, matrix: a.matrix });
  }

  /** Where the figure drew brushed mark `node`, the symbol version whose body drew it, and its transform, when its strength is judged. */
  markSite(node: ShapeNode): MarkSite | undefined {
    return this.#marks.get(node);
  }
}

// Check individual regions even when several share one symbol. Layout
// bounds would miss the reach of a shadow, brush or wide stroke.
export function regionCheck(children: Children, notes: RecorderNotes): RegionAudit {
  return (drawing, { key, cullBox }) => {
    const ink = inkBox(children.look("regions", drawing));
    if (ink === null) return;
    const eps = 1e-8;
    if (ink.x0 < cullBox.x - eps || ink.y0 < cullBox.y - eps || ink.x1 > cullBox.x + cullBox.w + eps || ink.y1 > cullBox.y + cullBox.h + eps) {
      notes.warn(key, `${key} ink may extend outside its cullBox ${JSON.stringify(cullBox)}. Include the full ink bounds ${JSON.stringify(ink)} so panning and grouping cannot hide it. (docs/regions.md#checks)`);
    }
  };
}
