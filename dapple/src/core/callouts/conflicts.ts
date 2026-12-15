import type { Rect } from "../point-tests.js";
import { segmentIntersection, onStroke } from "../point-tests.js";
import type { Vec2 } from "../paint.js";
import type { PlacedLabel } from "./types.js";

export interface Space {
  bounds: Rect;
  gap: number;
  avoid: readonly Rect[];
  ends: readonly (Rect & { text: string })[];
  fontSize: number;
}

const EPS = 1e-7;

export function expand(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x + a.w > b.x + EPS && b.x + b.w > a.x + EPS && a.y + a.h > b.y + EPS && b.y + b.h > a.y + EPS;
}

function crosses(a: readonly Vec2[], b: readonly Vec2[]): boolean {
  let prev: Vec2 | undefined;
  for (const end of a) {
    let start: Vec2 | undefined;
    for (const point of b) {
      if (prev && start && segmentIntersection(prev, end, start, point)) return true;
      start = point;
    }
    prev = end;
  }
  return false;
}

function through(line: readonly Vec2[], r: Rect): boolean {
  const { x, y, w, h } = r;
  return crosses(line, [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
}

/** Use the same tests for choosing positions and reporting the final layout. */
export function conflicts(label: PlacedLabel, args: { space: Space; others: readonly PlacedLabel[]; report?: string[] }) {
  const { space, others, report } = args;
  const { bounds, gap, avoid, ends } = space;
  const r = expand(label.bounds, gap);
  const title = () => `label ${JSON.stringify(label.text)}`;
  let boxes = 0, lines = 0;
  if (r.x < bounds.x - EPS || r.y < bounds.y - EPS || r.x + r.w > bounds.x + bounds.w + EPS || r.y + r.h > bounds.y + bounds.h + EPS) {
    boxes++;
    report?.push(`${title()} needs more room inside bounds at fontSize ${space.fontSize}`);
  }
  for (const [i, box] of avoid.entries()) {
    if (!overlaps(r, box)) continue;
    boxes++;
    report?.push(`${title()} conflicts with avoid[${i}]`);
  }
  for (const end of ends) {
    if (!overlaps(r, end)) continue;
    boxes++;
    report?.push(`${title()} crowds the anchor of ${JSON.stringify(end.text)}`);
  }
  for (const other of others) {
    if (overlaps(r, other.bounds)) {
      boxes++;
      const what = overlaps(label.bounds, other.bounds) ? "overlaps" : "is too close to";
      report?.push(`${title()} ${what} ${JSON.stringify(other.text)}`);
    }
    if (crosses(label.leader, other.leader) || onStroke(label.anchor, { points: other.leader, strokeWidth: 1 }) || onStroke(other.anchor, { points: label.leader, strokeWidth: 1 })) {
      lines++;
      report?.push(`leaders for ${JSON.stringify(label.text)} and ${JSON.stringify(other.text)} cross or touch`);
    }
    if (through(label.leader, other.bounds) || through(other.leader, label.bounds)) {
      lines++;
      report?.push(`a leader runs through a label between ${JSON.stringify(label.text)} and ${JSON.stringify(other.text)}`);
    }
  }
  return { boxes, lines };
}
