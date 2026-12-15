// A 640×600 sheet of plain shapes for the parity test: fills, strokes with
// caps, joins and dashes, arcs, curves, gradients, and shapes under rotation,
// non-uniform scale, skew and a full matrix. The Skia painter's render of the
// same cells is frozen in test/fixtures/scene-parity/shapes.png.
import type { PathCommand, Vec2 } from "../../src/core/paint.js";
import type { Drawing, DrawTools as DraftView } from "../../src/core/tea.js";
import { matrixOf, mul } from "../../src/scene/mat.js";
import type { Mat } from "../../src/scene/nodes.js";

type Common = Pick<DraftView, "rect" | "roundRect" | "circle" | "ellipse" | "arc" | "polygon" | "path" | "curve" | "line" | "linearGradient" | "radialGradient">;
interface Pen {
  readonly strokeLinecap?: "butt" | "round" | "square";
  readonly strokeLinejoin?: "miter" | "round" | "bevel";
}
interface Cell {
  readonly name: string;
  readonly pen?: Pen;
  readonly matrix?: Mat;
  readonly body: (d: Common, pen: Pen) => Drawing;
}

const zigzag: Vec2[] = [[15, 95], [45, 25], [75, 95], [105, 25], [140, 90]];
const sharp: PathCommand[] = [["M", 20, 100], ["L", 80, 20], ["L", 95, 100], ["L", 110, 30], ["L", 140, 34]];
const pentagram: Vec2[] = Array.from({ length: 5 }, (_, i): Vec2 => [80 + 50 * Math.cos(-Math.PI / 2 + (i * 4 * Math.PI) / 5), 62 + 50 * Math.sin(-Math.PI / 2 + (i * 4 * Math.PI) / 5)]);
const loop: Vec2[] = [[20, 30], [140, 95], [140, 30], [20, 95]];

const CELLS: readonly Cell[] = [
  { name: "rect-stroke", body: (d) => d.rect(22, 22, 116, 76, { fill: "#2a9d8f", stroke: "#264653", strokeWidth: 8 }) },
  { name: "round-rect", body: (d) => d.roundRect(15, 15, 130, 90, 22, { fill: "#f4a261", stroke: "#000000", strokeWidth: 3 }) },
  { name: "circles", body: (d) => {
    return [
      d.circle(48, 60, 35, { fill: "#e63946" }),
      d.circle(115, 60, 32, { stroke: "#1d3557", strokeWidth: 1 }),
      d.circle(115, 60, 14, { stroke: "#1d3557", strokeWidth: 2.5 }),
    ];
  } },
  { name: "ellipse-gradient", body: (d) => d.ellipse(80, 60, 70, 40, { fill: d.radialGradient(80, 60, 70, 40, [[0, "#ffd166"], [1, "#8338ec"]]) }) },
  { name: "arc", body: (d) => d.arc(80, 60, 45, 0.3 * (180 / Math.PI), 4 * (180 / Math.PI), { fill: "rgba(42,157,143,0.6)", stroke: "#000000", strokeWidth: 4 }) },
  { name: "pentagram", body: (d) => d.polygon(pentagram, { fill: "#3a86ff", stroke: "#03045e", strokeWidth: 2 }) },
  { name: "curve-closed", body: (d) => d.curve(loop, true, { fill: "#ff006e", stroke: "#000000", strokeWidth: 2 }) },
  { name: "miter-sharp", body: (d, pen) => d.path(sharp, { stroke: "#6d597a", strokeWidth: 10, strokeMiterlimit: 10, ...pen }) },
  { name: "cap-round", pen: { strokeLinecap: "round" }, body: (d, pen) => {
    return [
      d.line(25, 30, 135, 30, { stroke: "#e76f51", strokeWidth: 16, ...pen }),
      d.line(25, 85, 135, 70, { stroke: "#264653", strokeWidth: 9, ...pen }),
    ];
  } },
  { name: "cap-square", pen: { strokeLinecap: "square" }, body: (d, pen) => {
    return [
      d.line(25, 30, 135, 30, { stroke: "#e76f51", strokeWidth: 16, ...pen }),
      d.line(25, 85, 135, 70, { stroke: "#264653", strokeWidth: 9, ...pen }),
    ];
  } },
  { name: "join-round", pen: { strokeLinejoin: "round" }, body: (d, pen) => d.polygon(zigzag.slice(0, 4), { stroke: "#2a9d8f", strokeWidth: 12, ...pen }) },
  { name: "join-bevel", pen: { strokeLinejoin: "bevel" }, body: (d, pen) => d.path(zigzag.map(([x, y], i): PathCommand => [i === 0 ? "M" : "L", x, y]), { stroke: "#9b2226", strokeWidth: 12, ...pen }) },
  { name: "gradient-stroke", body: (d) => d.curve(zigzag, false, { stroke: d.linearGradient(15, 0, 140, 0, [[0, "#3a86ff"], [0.5, "rgba(255,0,110,0.5)"], [1, "#ffbe0b"]]), strokeWidth: 10 }) },
  { name: "radial", body: (d) => d.rect(10, 10, 140, 100, { fill: d.radialGradient(70, 55, 60, [[0, "#ffffff"], [0.4, "#ffd166"], [1, "rgba(6,214,160,0.2)"]]) }) },
  { name: "rotate-scale", matrix: matrixOf({ translate: [80, 60], rotate: 0.4 * (180 / Math.PI), scale: [1.6, 0.6] }), body: (d) => {
    return [
      d.rect(-35, -40, 70, 80, { fill: "#90e0ef", stroke: "#03045e", strokeWidth: 6 }),
      d.circle(0, 0, 18, { stroke: "#d00000", strokeWidth: 4 }),
    ];
  } },
  { name: "skew-matrix", matrix: mul([0.9, 0.15, -0.2, 1.1, 10, 4], matrixOf({ skew: [0.5 * (180 / Math.PI), 0.1 * (180 / Math.PI)] })), body: (d) => {
    return [
      d.rect(20, 20, 80, 70, { fill: "#cdb4db", stroke: "#3c096c", strokeWidth: 5 }),
      d.curve(loop, false, { stroke: "rgba(0,0,0,0.5)", strokeWidth: 6 }),
    ];
  } },
  // Dashes (drawing-round finding 1): Canvas2D's setLineDash, so today's renderer is the reference.
  { name: "dash-open", body: (d) => {
    return [
      d.line(20, 25, 140, 25, { stroke: "#264653", strokeWidth: 6, strokeDasharray: [12, 6] }),
      d.curve(zigzag, false, { stroke: "#9b2226", strokeWidth: 3, strokeDasharray: [10, 4, 2] }),
    ];
  } },
  { name: "dash-dots", pen: { strokeLinecap: "round", strokeLinejoin: "round" }, body: (d, pen) => {
    return [
      d.line(20, 30, 140, 30, { stroke: "#e76f51", strokeWidth: 8, strokeDasharray: [0, 14], ...pen }),
      d.path(sharp, { stroke: "#2a9d8f", strokeWidth: 5, strokeMiterlimit: 10, strokeDasharray: [18, 7], ...pen }),
    ];
  } },
  { name: "dash-closed", body: (d) => {
    return [
      d.rect(20, 18, 80, 50, { fill: "#cdb4db", stroke: "#3c096c", strokeWidth: 5, strokeDasharray: [16, 8] }),
      d.circle(115, 78, 30, { stroke: "#1d3557", strokeWidth: 3, strokeDasharray: [9, 5] }),
      // A dash over the whole loop, and one that wraps through the start corner: both mitered there.
      d.rect(108, 8, 20, 20, { stroke: "#9b2226", strokeWidth: 5, strokeDasharray: [150, 10] }),
      d.rect(135, 8, 20, 20, { stroke: "#9b2226", strokeWidth: 5, strokeDasharray: [64, 6] }),
    ];
  } },
  { name: "dash-scaled", matrix: matrixOf({ translate: [10, 20], scale: [2, 0.8] }), body: (d) => {
    return [
      d.line(5, 20, 65, 20, { stroke: "#6d597a", strokeWidth: 6, strokeDasharray: [8, 4] }),
      d.rect(10, 50, 50, 50, { stroke: "#000000", strokeWidth: 4, strokeDasharray: [6, 3] }),
    ];
  } },
];

/** Each cell's rectangle on the sheet, 4 across. */
export const SHAPE_CELLS = CELLS.map((c, i) => ({ name: c.name, rect: [(i % 4) * 160, Math.floor(i / 4) * 120, 160, 120] as const }));

const origin = (i: number): Mat => [1, 0, 0, 1, (i % 4) * 160, Math.floor(i / 4) * 120];

export function drawShapesDraft(d: DraftView): Drawing {
  const out: Drawing[] = [];
  out.push(d.background("#fdfcf8"));
  for (const [i, c] of CELLS.entries()) out.push(d.group({ matrix: mul(origin(i), c.matrix ?? [1, 0, 0, 1, 0, 0]) }, c.body(d, c.pen ?? {})));
  return out;
}
