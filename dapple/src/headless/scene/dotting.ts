// The dotting warning (research/aibrush/monotony-experiment.md, "Recommendation"
// 1): a painting made of brushed marks shorter than about 1.5 of their width
// reads as dots, not strokes. A tick warns when at least 30 of its brushed
// marks are on the canvas, 30% or more of them are that short, and those short
// marks cover at least 2% of the canvas, counted by the 4 px cells they touch,
// so stacked marks count once. The line states the numbers only; the run warns
// once. The walk reads the recorded scene, not pixels: each shape with a brush
// and a stroke paint is a mark, measured in canvas pixels under the transforms
// and placements around it. Mask artwork (a stencil), erasing marks and marks
// wholly off the canvas are left out, and a mark drawn again with the same
// geometry (a symbol placed over itself, a cross-fade) counts once. Clips are
// not read: a mark a clip hides counts. A group or placement at opacity 0 is
// left out, so a fade-in's first tick does not use up the run's warning.
// Coverage is estimated from each subpath's box grown by half the width.
import { polylines } from "../../scene/geometry/flatten.js";
import { IDENTITY, apply, det, maxScale, mul } from "../../scene/mat.js";
import type { Mat, Scene, SceneNode, ShapeNode } from "../../scene/nodes.js";

/** A mark shorter than this many of its widths is a dot. */
export const DOT_RATIO = 1.5;
/** The share of a tick's marks that are dots from which it warns. */
export const DOT_SHARE = 0.3;
/** Fewer marks than this never warn. */
export const DOT_MIN_MARKS = 30;
/** The share of the canvas the dots must cover. */
export const DOT_MIN_COVER = 0.02;
/** The side of a coverage cell, in canvas pixels. */
const CELL = 4;

/** One tick's brushed marks: how many, how many are dots, and the share of the canvas's cells the dots touch. */
export interface DotCount {
  readonly marks: number;
  readonly dots: number;
  readonly cover: number;
}

/** A box in canvas pixels: x0, y0, x1, y1. */
type Box4 = [number, number, number, number];

/** One mark's length along its outline, its width, and the box of each drawn subpath, in canvas pixels. */
function measure(n: ShapeNode, m: Mat): { length: number; width: number; boxes: Box4[]; start: readonly number[] } {
  let length = 0;
  const boxes: Box4[] = [];
  let start: readonly number[] = [];
  for (const poly of polylines(n.geom, maxScale(m))) {
    const p = poly.pts;
    let first: readonly [number, number] | undefined;
    let last: readonly [number, number] | undefined;
    const box: Box4 = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < p.length; i += 2) {
      const q = apply(m, [p[i] ?? 0, p[i + 1] ?? 0]);
      if (last !== undefined) length += Math.hypot(q[0] - last[0], q[1] - last[1]);
      if (first === undefined) {
        first = q;
        if (start.length === 0) start = q;
      }
      last = q;
      box[0] = Math.min(box[0], q[0]);
      box[1] = Math.min(box[1], q[1]);
      box[2] = Math.max(box[2], q[0]);
      box[3] = Math.max(box[3], q[1]);
    }
    if (poly.closed && first !== undefined && last !== undefined) length += Math.hypot(first[0] - last[0], first[1] - last[1]);
    if (box[0] <= box[2]) boxes.push(box);
  }
  return { length, width: n.style.strokeWidth * Math.sqrt(Math.abs(det(m))), boxes, start };
}

/** The brushed marks of `scene`, on a canvas of `size`: how many are dots and how much of the canvas the dots touch. */
export function countDots(scene: Scene, size: { width: number; height: number }): DotCount {
  const cols = Math.max(1, Math.ceil(size.width / CELL));
  const rows = Math.max(1, Math.ceil(size.height / CELL));
  const touched = new Uint8Array(cols * rows);
  const seen = new Set<string>();
  let marks = 0;
  let dots = 0;
  let cells = 0;
  const mark = (n: ShapeNode, m: Mat): void => {
    const s = n.style;
    if (s.brush === undefined || s.stroke === undefined || s.erase) return;
    const { length, width, boxes, start } = measure(n, m);
    // A singular transform leaves no width: the renderer draws nothing there.
    if (!(width > 0 && Number.isFinite(width))) return;
    const half = width / 2;
    // Only what can reach the canvas counts: a mark wholly off it is neither a dot nor a stroke there.
    const onCanvas = boxes.filter((b) => b[2] + half > 0 && b[0] - half < size.width && b[3] + half > 0 && b[1] - half < size.height);
    if (onCanvas.length === 0) return;
    // A copy is the same numbers again; distinct marks differ in some digit.
    const key = `${start.join(",")},${boxes.flat().join(",")},${length},${width}`;
    if (seen.has(key)) return;
    seen.add(key);
    marks++;
    if (length >= DOT_RATIO * width) return;
    dots++;
    for (const box of onCanvas) {
      const c0 = Math.max(0, Math.floor((box[0] - half) / CELL));
      const c1 = Math.min(cols - 1, Math.floor((box[2] + half) / CELL));
      const r0 = Math.max(0, Math.floor((box[1] - half) / CELL));
      const r1 = Math.min(rows - 1, Math.floor((box[3] + half) / CELL));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (touched[r * cols + c] === 1) continue;
          touched[r * cols + c] = 1;
          cells++;
        }
      }
    }
  };
  const visit = (nodes: readonly SceneNode[], m: Mat): void => {
    for (const n of nodes) {
      switch (n.kind) {
        case "shape":
          mark(n, m);
          break;
        case "at":
          visit(n.children, mul(m, n.matrix));
          break;
        case "group":
          // A group at opacity 0 (a fade's first tick) shows nothing.
          if (n.opacity > 0) visit(n.children, m);
          break;
        case "clip":
          visit(n.children, m);
          break;
        case "mask":
          visit(n.body, m);
          break;
        case "use":
          if (n.symbol.kind === "symbol" && !n.erase && n.opacity > 0) visit(n.symbol.children, mul(m, [1, 0, 0, 1, n.x, n.y]));
          break;
        case "text":
        case "light":
        case "background":
        case "debug":
          break;
      }
    }
  };
  visit(scene.children, IDENTITY);
  return { marks, dots, cover: cells / (cols * rows) };
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The warning for a tick's count, or undefined when it does not read as dotting. */
export function dottingWarning(c: DotCount): string | undefined {
  if (c.marks < DOT_MIN_MARKS || c.dots < DOT_SHARE * c.marks || c.cover < DOT_MIN_COVER) return undefined;
  return `dotting: ${pct(c.dots / c.marks)} of ${c.marks} brushed marks are shorter than ${DOT_RATIO}× their width and cover ${pct(c.cover)} of the canvas; lengthen the strokes or narrow the brush (docs/brush-strokes.md#oil-acrylic-and-gouache, docs/brush-gestures.md#gestures)`;
}
