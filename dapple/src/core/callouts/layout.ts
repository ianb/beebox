import { SketchUsageError } from "../errors.js";
import type { TextOptions, Vec2 } from "../paint.js";
import type { Rect } from "../point-tests.js";
import { conflicts, expand, type Space } from "./conflicts.js";
import type { Label, LabelLayout, LabelOptions, PlacedLabel } from "./types.js";

type Side = PlacedLabel["side"];
type Style = LabelLayout["style"];
interface Row {
  item: Label;
  index: number;
  w: number;
  h: number;
  side: Side;
  y: number;
}
interface Plan {
  space: Space;
  style: Style;
  columns: Record<Side, number>;
}

function checkRect(r: Rect): void {
  if (![r.x, r.y, r.w, r.h].every(Number.isFinite) || r.w < 0 || r.h < 0) {
    throw new SketchUsageError({ detail: "placeLabels: bounds and avoid boxes need finite x, y and nonnegative w, h" });
  }
}

function styleOf(options: LabelOptions): Style {
  const { fontSize = 15, fontWeight = "bold", fontStyle = "normal", fontFamily = "sans-serif",
    fill = "#202832", halo = "#ffffff", leader = "elbow", marker = "dot", box } = options;
  const radius = box?.radius ?? 4;
  if (!Number.isFinite(fontSize) || fontSize <= 0 || (radius !== "pill" && (!Number.isFinite(radius) || radius < 0))) {
    throw new SketchUsageError({ detail: "placeLabels: expected positive fontSize and nonnegative box radius" });
  }
  return { fontSize, fontWeight, fontStyle, fontFamily, fill, halo, leader, marker, ...(box && { box: { ...box } }) };
}

/** Both measurement and painting use these exact text options. */
export function labelText(style: Style): TextOptions {
  const { fontSize, fontWeight, fontStyle, fontFamily, fill, halo } = style;
  return { fontSize, fontWeight, fontStyle, fontFamily, fill, halo, align: "center", valign: "middle" };
}

function sideOf(item: Label, mid: number): Side | undefined {
  if (item.position) return item.position[0] < item.anchor[0] ? "left" : "right";
  if (item.side || item.anchor[0] === mid) return item.side;
  return item.anchor[0] < mid ? "left" : "right";
}

// Balance ties on the center line. Gently pull rows toward an even distribution
// while keeping the order and some of the height of each part.
function columns(rows: Row[], space: Space): Plan["columns"] {
  const { bounds: b, gap } = space;
  const mid = b.x + b.w / 2;
  const groups: Record<Side, Row[]> = { left: [], right: [] };
  for (const row of rows) {
    const side = sideOf(row.item, mid);
    if (side) groups[side].push(row);
  }
  for (const row of rows) {
    if (sideOf(row.item, mid) === undefined) groups[groups.left.length <= groups.right.length ? "left" : "right"].push(row);
  }
  function column(side: Side): number {
    const group = groups[side].toSorted((first, second) => first.item.anchor[1] - second.item.anchor[1]);
    let width = 0;
    for (const [i, row] of group.entries()) {
      row.side = side;
      const even = b.y + b.h * (i + 0.5) / group.length;
      row.y = group.length === 1 ? row.item.anchor[1] : 0.65 * even + 0.35 * row.item.anchor[1];
      // Leave room for all the remaining rows, even for a tight cluster.
      const step = row.h + gap;
      const first = b.y + gap + row.h / 2;
      const last = b.y + b.h - gap - row.h / 2;
      const spare = last - first - step * (group.length - 1);
      if (spare >= 0) row.y = clamp(row.y, first + step * i, first + step * i + spare);
      if (!row.item.position) width = Math.max(width, row.w);
    }
    const left = side === "left";
    const edge = left ? b.x : b.x + b.w;
    let depth = b.w * 0.21;
    for (const r of [...space.avoid, ...space.ends]) {
      const limit = (left ? r.x - edge : edge - r.x - r.w) - gap;
      if (limit >= width + gap) depth = Math.min(depth, limit);
    }
    return edge + (left ? 1 : -1) * Math.max(width + gap, depth);
  }
  return { left: column("left"), right: column("right") };
}

function place(row: Row, at: { center: Vec2; side: Side; style: Style }): PlacedLabel {
  const { center, side, style } = at;
  const { w, h, item: { text, anchor, name } } = row;
  const [x, y] = center;
  const bounds = { x: x - w / 2, y: y - h / 2, w, h };
  const dir = side === "left" ? 1 : -1;
  // A pin directly above or below its part needs a vertical attachment.
  if (Math.abs(anchor[0] - x) < w / 2) {
    const foot = y + Math.sign(anchor[1] - y) * (h / 2 + 5);
    return { text, ...(name !== undefined && { name }), anchor, side, center, bounds, leader: [[x, foot], anchor] };
  }
  const edge = x + dir * w / 2;
  const start = edge + dir * Math.min(5, Math.max(0, (anchor[0] - edge) * dir / 3));
  const leader: Vec2[] = [[start, y]];
  if (style.leader === "elbow" && (anchor[0] - start) * dir > 2) {
    leader.push([start + dir * Math.min(18, Math.abs(anchor[0] - start) / 3), y]);
  }
  leader.push(anchor);
  return { text, ...(name !== undefined && { name }), anchor, side, center, bounds, leader };
}

const clamp = (...[x, lo, hi]: [number, number, number]) => Math.max(lo, Math.min(x, hi));

// Slide vertically first. Also try the outer margin and the edges of keep-outs
// so a short label can still fit where the widest label in its column cannot.
function candidates(row: Row, a: { plan: Plan; side: Side; others: PlacedLabel[] }): PlacedLabel[] {
  const { plan, side, others } = a;
  const { bounds: b, gap, avoid, ends } = plan.space;
  const { w, h, item: { anchor } } = row;
  const left = side === "left";
  const minX = b.x + gap + w / 2, maxX = b.x + b.w - gap - w / 2;
  const minY = b.y + gap + h / 2, maxY = b.y + b.h - gap - h / 2;
  const col = plan.columns[side] + (left ? -1 : 1) * w / 2;
  const xs = new Set([clamp(col, minX, maxX), left ? minX : maxX]);
  for (const r of avoid) {
    xs.add(clamp(r.x - gap - w / 2, minX, maxX));
    xs.add(clamp(r.x + r.w + gap + w / 2, minX, maxX));
  }
  const boxes = [...avoid, ...ends, ...others.map(o => o.bounds)].map(r => expand(r, gap));
  const result: PlacedLabel[] = [];
  // When neither margin can hold the text, try above and below its part.
  const fitsSide = anchor[0] - minX >= w / 2 || maxX - anchor[0] >= w / 2;
  for (const x of xs) {
    if (fitsSide && (left ? anchor[0] - x : x - anchor[0]) < w / 2) continue;
    const ys = new Set([clamp(row.y, minY, maxY), clamp(anchor[1], minY, maxY), minY, maxY]);
    for (const r of boxes) {
      if (r.x >= x + w / 2 || r.x + r.w <= x - w / 2) continue;
      ys.add(clamp(r.y - h / 2, minY, maxY));
      ys.add(clamp(r.y + r.h + h / 2, minY, maxY));
    }
    for (const y of ys) result.push(place(row, { center: [x, y], side, style: plan.style }));
  }
  return result;
}

function choose(row: Row, a: { plan: Plan; others: PlacedLabel[] }): PlacedLabel {
  const { plan, others } = a;
  const { space, style } = plan;
  const { item, side } = row;
  if (item.position) return place(row, { center: item.position, side, style });
  let best: PlacedLabel | undefined;
  let fewestBoxes = Infinity, fewestLines = Infinity, nearest = Infinity;
  const sides: Side[] = [side, side === "left" ? "right" : "left"];
  for (const s of sides) {
    for (const p of candidates(row, { plan, others, side: s })) {
      const { boxes, lines } = conflicts(p, { space, others });
      const inner = p.bounds.x + (s === "left" ? p.bounds.w : 0);
      const distance = Math.abs(p.center[1] - row.y) + 2 * Math.abs(plan.columns[s] - inner) + (s === side ? 0 : space.bounds.w);
      if (boxes === 0 && lines === 0 && distance < 1e-7) return p;
      if (boxes > fewestBoxes || (boxes === fewestBoxes && (lines > fewestLines || (lines === fewestLines && distance >= nearest)))) continue;
      best = p;
      fewestBoxes = boxes;
      fewestLines = lines;
      nearest = distance;
    }
    if (fewestBoxes === 0 && fewestLines === 0) break;
  }
  if (!best) throw new SketchUsageError({ detail: "placeLabels: no candidate with finite coordinates" });
  return best;
}

export function placeLabels(this: { textBounds(text: string, box: { x: number; y: number }, options: TextOptions): Rect },
  ...[items, options]: [readonly Label[], LabelOptions]): LabelLayout {
  const { bounds, avoid = [], gap = 8 } = options;
  checkRect(bounds);
  for (const r of avoid) checkRect(r);
  if (!Number.isFinite(gap) || gap < 0) throw new SketchUsageError({ detail: "placeLabels: gap must be finite and nonnegative" });
  const style = styleOf(options);
  const font = labelText(style);
  const rows = items.map((item, index): Row => {
    if (item.text.includes("\n") || !item.anchor.every(Number.isFinite) || (item.position && !item.position.every(Number.isFinite))) {
      throw new SketchUsageError({ detail: "placeLabels: each label needs one line of text and finite coordinates" });
    }
    const r = this.textBounds(item.text, { x: 0, y: 0 }, font);
    return { item, index, w: r.w + (style.box ? 12 : 0), h: r.h + (style.box ? 4 : 0), side: "left", y: 0 };
  });
  const radius = style.marker === "arrow" ? 9 : style.marker === "dot" ? 4 : 1;
  const ends = items.map(({ text, anchor: [x, y] }) => ({ ...expand({ x, y, w: 0, h: 0 }, radius), text }));
  const space = { bounds, gap, avoid, ends, fontSize: style.fontSize };
  const plan = { space, style, columns: columns(rows, space) };
  // Reserve pins on every pass. If a short label took the only wide slot,
  // or a route blocked the next leader, give those labels first choice.
  const pinned = rows.filter(row => row.item.position);
  const free = rows.filter(row => !row.item.position).toSorted((a, b) => a.item.anchor[1] - b.item.anchor[1]);
  let best = arrange(plan, [...pinned, ...free]);
  if (best.boxes || best.lines || best.flips) {
    for (const order of [free.toSorted((a, b) => b.w - a.w), free.toReversed()]) {
      const next = arrange(plan, [...pinned, ...order]);
      if ((next.boxes - best.boxes || next.lines - best.lines || next.flips - best.flips) < 0) best = next;
      if (!best.boxes && !best.lines && !best.flips) break;
    }
  }
  return { labels: best.labels, problems: best.problems, style };
}

function arrange(plan: Plan, order: Row[]) {
  const placed: PlacedLabel[] = [], labels: PlacedLabel[] = [];
  const problems: string[] = [];
  let boxes = 0, lines = 0, flips = 0;
  for (const row of order) {
    const label = choose(row, { plan, others: placed });
    if (label.side !== row.side) flips++;
    placed.push(label);
    labels[row.index] = label;
  }
  // Report pairs only once, in the author's order.
  for (const [i, p] of labels.entries()) {
    const counts = conflicts(p, { space: plan.space, others: labels.slice(0, i), report: problems });
    boxes += counts.boxes;
    lines += counts.lines;
  }
  return { labels, problems, boxes, lines, flips };
}
