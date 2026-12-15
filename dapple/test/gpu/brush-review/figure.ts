// Visual review: every drawing brush through the same situations.
import type { DrawTools, RootDrawing, Style, Drawing } from "@ianb/dapple";

export const size = { width: 1500, height: 1710 };

const BRUSHES = ["ink", "marker", "pencil", "chalk", "airbrush", "wash", "bristle", "oil", "acrylic", "gouache"] as const;
const WIDTH: Record<(typeof BRUSHES)[number], number> = { ink: 5, marker: 16, pencil: 4, chalk: 14, airbrush: 30, wash: 34, bristle: 22, oil: 14, acrylic: 14, gouache: 14 };
const COLS = ["falling pressure", "default taper, dabs", "curve", "sharp corners", "crossing loop", "circle"];
const INK = "#2a3550";
const PAINT = "#b0563a";
const ROW = 150;
const X0 = 120;
const CW = 228;

function row(d: DrawTools, name: (typeof BRUSHES)[number], i: number): Drawing {
  const y = 80 + i * ROW;
  const w = WIDTH[name];
  const color = i >= 6 ? PAINT : INK;
  const base: Style = { stroke: color, strokeWidth: w, brush: name };
  const col = (k: number) => X0 + k * CW;
  const g = (seed: number, pressure?: [number, number][]) => ({ gesture: pressure ? { seed, pressure } : { seed } });
  return d.group({}, [
    d.text(name, { x: 20, y: y + 5 }, { fontSize: 17, fill: "#5d5348" }),
    d.text(`width ${w}`, { x: 20, y: y + 26 }, { fontSize: 12, fill: "#8a7f72" }),
    // 1 falling pressure over the last 40%
    d.line(col(0), y, col(0) + 190, y, { ...base, ...g(1, [[0, 1], [0.6, 1], [1, 0]]) }),
    d.line(col(0), y + 38, col(0) + 190, y + 38, { ...base, strokeWidth: w / 2, ...g(2, [[0, 1], [0.6, 1], [1, 0]]) }),
    // 2 default taper: a long one and three short dabs
    d.line(col(1), y - 6, col(1) + 190, y - 6, { ...base, ...g(3) }),
    d.line(col(1), y + 36, col(1) + 40, y + 30, { ...base, ...g(4) }),
    d.line(col(1) + 70, y + 30, col(1) + 100, y + 40, { ...base, ...g(5) }),
    d.line(col(1) + 135, y + 40, col(1) + 190, y + 28, { ...base, ...g(6) }),
    // 3 curve
    d.curve([[col(2), y + 25], [col(2) + 50, y - 25], [col(2) + 100, y + 30], [col(2) + 150, y - 20], [col(2) + 190, y + 15]], false, { ...base, ...g(7) }),
    // 4 sharp corners
    d.path([["M", col(3), y + 30], ["L", col(3) + 45, y - 28], ["L", col(3) + 90, y + 30], ["L", col(3) + 135, y - 28], ["L", col(3) + 185, y + 30]], { ...base, ...g(8, [[0, 1], [1, 1]]) }),
    // 5 crossing loop
    d.curve([[col(4), y + 25], [col(4) + 90, y - 30], [col(4) + 150, y + 10], [col(4) + 100, y + 38], [col(4) + 60, y], [col(4) + 190, y - 25]], false, { ...base, ...g(9) }),
    // 6 circle
    d.circle(col(5) + 80, y + 6, 40, { ...base, ...g(10) }),
  ]);
}

// One supplementary row. Leave every earlier crop and seed unchanged.
function comparisons(d: DrawTools): Drawing {
  const y = 1596;
  const marker: Style = { brush: "marker", stroke: INK, strokeWidth: 16, gesture: { pressure: "even", seed: 11 } };
  const pencil: Style = { brush: "pencil", stroke: INK, strokeWidth: 14, gesture: { pressure: "even", seed: 12 } };
  const chalk = (pressure: number): Style => ({ brush: "chalk", stroke: INK, strokeWidth: 22, gesture: { pressure, seed: 13 } });
  const col = (k: number) => X0 + k * CW;
  return [
    ...["marker, two strokes", "marker, two colors", "pencil, width 14", "pencil, light to heavy", "chalk, 20% pressure", "chalk, 100% pressure"].map((label, k) =>
      d.text(label, { x: col(k), y: y - 47 }, { fontSize: 14, fill: "#5d5348" })),
    ...[0, 1].map((k) => [
      d.line(col(k), y - 21, col(k) + 190, y + 40, marker),
      d.line(col(k), y + 40, col(k) + 190, y - 21, { ...marker, stroke: k === 0 ? INK : PAINT }),
    ]),
    d.line(col(2), y + 10, col(2) + 190, y + 10, pencil),
    d.line(col(3), y + 10, col(3) + 190, y + 10, { ...pencil, gesture: { pressure: [[0, 0.1], [1, 1]], seed: 12 } }),
    ...[4, 5].map((k) => [
      d.rect(col(k) + 75, y - 17, 40, 54, { fill: "#d9975a" }),
      d.line(col(k), y + 10, col(k) + 190, y + 10, chalk(k === 4 ? 0.2 : 1)),
    ]),
  ];
}

export function draw(d: DrawTools): RootDrawing {
  return [
    d.background("#f4efe2"),
    ...COLS.map((c, k) => d.text(c, { x: X0 + k * CW, y: 28 }, { fontSize: 14, fill: "#5d5348" })),
    ...BRUSHES.map((b, i) => row(d, b, i)),
    comparisons(d),
  ];
}
