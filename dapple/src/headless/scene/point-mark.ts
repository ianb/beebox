// `teaRun`'s `mark`: an open ring with four ticks around a point, red over a white edge. Its middle is clear, so what is
// pointed at shows.
import type { Vec2 } from "../../core/paint.js";
import type { DrawTools, Drawing } from "../../core/tea.js";

const TICKS: readonly Vec2[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function pointMark(d: Pick<DrawTools, "circle" | "line">, a: { mark?: Vec2 | undefined; width: number; height: number }): Drawing {
  if (a.mark === undefined) return null;
  const [x, y] = a.mark;
  // About the same size on any canvas: 14 px on a 600 px one.
  const r = Math.max(8, Math.min(a.width, a.height) * 0.024);
  const strokes = [{ stroke: "#ffffff", strokeWidth: r * 0.42 }, { stroke: "#e0102a", strokeWidth: r * 0.2 }];
  return strokes.map((style) => [
    d.circle(x, y, r, style),
    ...TICKS.map(([dx, dy]) => d.line(x + dx * r, y + dy * r, x + dx * r * 1.7, y + dy * r * 1.7, style)),
  ]);
}
