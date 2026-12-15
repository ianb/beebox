// Pickup (plan:dapple-oil-paint-effects, track 2): a paint body with `pickup` drags the color
// of the stroke under its start. Lowering walks a scope's drawings in draw order; before it lowers a
// brushed stroke it asks the scope's `PickupIndex` for the latest earlier source whose center line
// passes within that source's half width of the stroke's first point, then adds the stroke as a
// source if it leaves paint of its own color. Positions are device pixels. It does not model
// visibility: an eraser does not remove a source, and lowering leaves out what is inside clips and
// masks. Sources are flattened only when a stroke asks, so a scope without pickup costs one walk.
import { EMPTY } from "./box.js";
import type { Vec2 } from "../core/paint.js";
import type { ColorParser } from "./colors.js";
import { det } from "./mat.js";
import type { Geom, Mat, ShapeNode } from "./nodes.js";
import { geomContours } from "./geom-contours.js";

/** A stroke that leaves paint of its own color: its geometry under `matrix` (to device pixels), its half width there (device px), its color (`0xRRGGBB`). */
export interface PickupSource {
  readonly geom: Geom;
  readonly matrix: Mat;
  readonly half: number;
  readonly color: number;
}

interface Entry {
  readonly ord: number;
  readonly color: number;
  readonly half: number;
  /** Each contour's device points, closed contours with their first point again at the end. */
  readonly lines: readonly (readonly Vec2[])[];
  readonly box: { x0: number; y0: number; x1: number; y1: number };
}

const CELL = 32;
/** A source whose box spans more cells than this is tested directly by every query, not put in cells. */
const BROAD = 64;

/** One number per cell; cells far apart may share one, which only costs a box test. */
const cellKey = (cx: number, cy: number): number => cx * 1048576 + cy;
const apply = (m: Mat, [x, y]: Vec2): Vec2 => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const scaleOf = (m: Mat): number => Math.sqrt(Math.abs(det(m)));

/** `geom`'s contours under `m` in device pixels, flattened every `step` device pixels; closed ones closed. */
function deviceLines(geom: Geom, a: { m: Mat; step: number }): Vec2[][] {
  const { m } = a;
  return geomContours(geom, a.step / Math.max(scaleOf(m), 1e-9)).map((c) => {
    const pts = c.points.map((p) => apply(m, p));
    const first = pts[0];
    return c.closed && first !== undefined && pts.length > 2 ? [...pts, first] : pts;
  });
}

function segDist(p: Vec2, seg: { a: Vec2; b: Vec2 }): number {
  const { a, b } = seg;
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const l2 = ex * ex + ey * ey;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2));
  return Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ey * t);
}

function hits(e: Entry, p: Vec2): boolean {
  if (p[0] < e.box.x0 || p[0] > e.box.x1 || p[1] < e.box.y0 || p[1] > e.box.y1) return false;
  return e.lines.some((line) => line.some((a, i) => segDist(p, { a, b: line[i + 1] ?? a }) <= e.half));
}

/** The sources of one scope (the top level, or one symbol tile), in draw order. */
export class PickupIndex {
  #queued: { readonly source: PickupSource; readonly ord: number }[] = [];
  #ord = 0;
  readonly #cells = new Map<number, Entry[]>();
  readonly #broad: Entry[] = [];

  add(source: PickupSource): void {
    this.#queued.push({ source, ord: this.#ord++ });
  }

  /** The color of the latest source added so far whose center line passes within its half width of `p`, or undefined. */
  under(p: Vec2): number | undefined {
    this.#flush();
    let best: Entry | undefined;
    const cell = this.#cells.get(cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL))) ?? [];
    for (let i = cell.length - 1; i >= 0 && best === undefined; i--) {
      const e = cell[i];
      if (e !== undefined && hits(e, p)) best = e;
    }
    for (const e of this.#broad) if (e.ord > (best?.ord ?? -1) && hits(e, p)) best = e;
    return best?.color;
  }

  #flush(): void {
    for (const { source, ord } of this.#queued) {
      const r = source.half;
      // Flattened every half of the half width (at least half a pixel): the test is "within the half width", so finer adds little.
      const lines = deviceLines(source.geom, { m: source.matrix, step: Math.max(0.5, r / 2) });
      const box = { ...EMPTY };
      for (const line of lines) {
        for (const [x, y] of line) {
          box.x0 = Math.min(box.x0, x - r);
          box.y0 = Math.min(box.y0, y - r);
          box.x1 = Math.max(box.x1, x + r);
          box.y1 = Math.max(box.y1, y + r);
        }
      }
      const e: Entry = { ord, color: source.color, half: r, lines, box };
      const [cx0, cy0, cx1, cy1] = [box.x0, box.y0, box.x1, box.y1].map((v) => Math.floor(v / CELL));
      if (cx0 === undefined || cy0 === undefined || cx1 === undefined || cy1 === undefined || !Number.isFinite(cx0 + cy0 + cx1 + cy1)) continue;
      // Far from the origin, cell numbers stop being exact integers (a loop over them would not end): test such a source directly.
      const far = Math.max(Math.abs(cx0), Math.abs(cy0), Math.abs(cx1), Math.abs(cy1)) > 2 ** 30;
      if (far || (cx1 - cx0 + 1) * (cy1 - cy0 + 1) > BROAD) {
        this.#broad.push(e);
        continue;
      }
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const key = cellKey(cx, cy);
          const list = this.#cells.get(key);
          if (list === undefined) this.#cells.set(key, [e]);
          else list.push(e);
        }
      }
    }
    this.#queued = [];
  }
}

/** Whether brushed stroke `n` asks for pickup: a paint body with `pickup` above 0. */
export function wantsPickup(n: ShapeNode): boolean {
  const b = n.style.brush?.brush;
  return b?.kind === "bristle" && b.medium !== undefined && (b.pickup ?? 0) > 0;
}

/** Stroke `n`'s first point under `m` (device pixels), or undefined when it has none. */
export function startOf(n: ShapeNode, m: Mat): Vec2 | undefined {
  const g = n.geom;
  // A polygon or path starts at its first point; other shapes where their flattening starts.
  const head = g.kind === "poly" ? g.points[0] : g.kind === "path" && g.commands[0]?.[0] === "M" ? ([g.commands[0][1], g.commands[0][2]] as const) : undefined;
  const first = head ?? geomContours(g, Math.max(1, n.style.strokeWidth / 8) / Math.max(scaleOf(m), 1e-9))[0]?.points[0];
  return first === undefined ? undefined : apply(m, first);
}

/**
 * Stroke `n` under `m` as a pickup source, or undefined when it leaves no paint of its own color:
 * no brush, strokeWidth 0, a gradient or transparent color, a smear, an eraser, opacity 0, or (stamp and
 * bristle) flow 0.
 */
export function sourceOf(n: ShapeNode, a: { matrix: Mat; colors: ColorParser }): PickupSource | undefined {
  const { brush, stroke, strokeWidth, erase } = n.style;
  const b = brush?.brush;
  if (n.style.opacity === 0 || b === undefined || typeof stroke !== "string" || strokeWidth <= 0 || erase || b.kind === "smear" || b.opacity <= 0) return undefined;
  if ((b.kind === "stamp" || b.kind === "bristle") && b.flow <= 0) return undefined;
  const scale = scaleOf(a.matrix);
  if (!(scale > 0) || !Number.isFinite(scale)) return undefined;
  const [r, g, bl, alpha] = a.colors(stroke);
  if (alpha <= 0) return undefined;
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  return { geom: n.geom, matrix: a.matrix, half: (strokeWidth / 2) * scale, color: (byte(r) << 16) | (byte(g) << 8) | byte(bl) };
}
