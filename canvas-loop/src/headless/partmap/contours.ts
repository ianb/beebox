// Outlines of a binary mask as closed loops, by marching squares at level 0.5 (the idea of skimage's
// find_contours): each 2 × 2 cell of pixel centers contributes a segment between the midpoints of the cell
// edges where the mask changes. The mask's foreground is always on the right of the direction of travel, so
// on screen (y down) an outer loop runs clockwise (positive shoelace area) and a hole counter-clockwise
// (negative): filling every loop with the nonzero rule gives back the mask. A diagonal pair of foreground
// pixels is treated as connected, matching the 8-connected components the pipeline keeps.
import type { Vec2 } from "../../core/paint.js";

export interface Mask {
  readonly w: number;
  readonly h: number;
  /** Row-major, 1 for foreground. */
  readonly data: Uint8Array;
}

/** Segments for a cell by its corner bits (TL=1, TR=2, BR=4, BL=8); each is `[from, to]` among t(op), r(ight), b(ottom), l(eft) midpoints. */
const SEGMENTS: Readonly<Record<number, readonly (readonly [string, string])[]>> = {
  1: [["t", "l"]],
  2: [["r", "t"]],
  4: [["b", "r"]],
  8: [["l", "b"]],
  14: [["l", "t"]],
  13: [["t", "r"]],
  11: [["r", "b"]],
  7: [["b", "l"]],
  3: [["r", "l"]],
  12: [["l", "r"]],
  9: [["t", "b"]],
  6: [["b", "t"]],
  5: [["t", "r"], ["b", "l"]],
  10: [["l", "t"], ["r", "b"]],
};

/** Doubled coordinates of a cell-edge midpoint; the cell (cx, cy) has its corners at pixel centers (cx, cy)..(cx+1, cy+1). */
function midpoint(...args: [side: string, cx: number, cy: number]): number {
  const [side, cx, cy] = args;
  const w = 1 << 16;
  if (side === "t") return (2 * cy + 1) * w + (2 * cx + 2);
  if (side === "r") return (2 * cy + 2) * w + (2 * cx + 3);
  if (side === "b") return (2 * cy + 3) * w + (2 * cx + 2);
  return (2 * cy + 2) * w + (2 * cx + 1);
}

function at(...args: [mask: Mask, x: number, y: number]): number {
  const [mask, x, y] = args;
  if (x < 0 || y < 0 || x >= mask.w || y >= mask.h) return 0;
  return mask.data[y * mask.w + x] ?? 0;
}

/** Every directed segment of the mask's boundary, keyed start → end. */
function boundarySegments(mask: Mask): Map<number, number> {
  const next = new Map<number, number>();
  for (let cy = -1; cy < mask.h; cy++) {
    for (let cx = -1; cx < mask.w; cx++) {
      const bits = at(mask, cx, cy) | (at(mask, cx + 1, cy) << 1) | (at(mask, cx + 1, cy + 1) << 2) | (at(mask, cx, cy + 1) << 3);
      for (const [from, to] of SEGMENTS[bits] ?? []) next.set(midpoint(from, cx, cy), midpoint(to, cx, cy));
    }
  }
  return next;
}

function toPoint(key: number): Vec2 {
  const w = 1 << 16;
  return [(key % w) / 2, Math.floor(key / w) / 2];
}

/** Twice the signed area (shoelace); positive is clockwise on screen. */
export function signedArea(loop: readonly Vec2[]): number {
  let sum = 0;
  for (const [i, a] of loop.entries()) {
    const b = loop[(i + 1) % loop.length] ?? a;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/** Closed loops of points in pixel coordinates (the pixel (x, y) spans x..x+1, y..y+1), outer loops clockwise and holes counter-clockwise. */
export function traceLoops(mask: Mask): Vec2[][] {
  const next = boundarySegments(mask);
  const loops: Vec2[][] = [];
  for (const start of [...next.keys()]) {
    if (!next.has(start)) continue;
    const loop: Vec2[] = [];
    let key: number | undefined = start;
    while (key !== undefined && next.has(key)) {
      loop.push(toPoint(key));
      const following: number | undefined = next.get(key);
      next.delete(key);
      key = following;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

const CORNER_KEY = 1 << 16;
const cornerKey = (...args: [x: number, y: number]): number => args[1] * CORNER_KEY + args[0];
const cornerPoint = (key: number): Vec2 => [key % CORNER_KEY, Math.floor(key / CORNER_KEY)];

/** Directed pixel-edge segments of the boundary (foreground on the right), by start corner. */
function crackEdges(mask: Mask): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const add = (...e: [a: number, b: number]): void => void out.set(e[0], [...(out.get(e[0]) ?? []), e[1]]);
  for (let y = 0; y < mask.h; y++) {
    for (let x = 0; x < mask.w; x++) {
      if (at(mask, x, y) === 0) continue;
      if (at(mask, x, y - 1) === 0) add(cornerKey(x, y), cornerKey(x + 1, y));
      if (at(mask, x + 1, y) === 0) add(cornerKey(x + 1, y), cornerKey(x + 1, y + 1));
      if (at(mask, x, y + 1) === 0) add(cornerKey(x + 1, y + 1), cornerKey(x, y + 1));
      if (at(mask, x - 1, y) === 0) add(cornerKey(x, y + 1), cornerKey(x, y));
    }
  }
  return out;
}

/** Among the edges leaving a corner, the one that turns most to the right of the way we came (it hugs the foreground pixel on our right). */
function takeEdge(...args: [edges: Map<number, number[]>, input: { at: number; from: number | undefined }]): number | undefined {
  const [edges, { at: corner, from }] = args;
  const options = edges.get(corner) ?? [];
  if (options.length === 0) return undefined;
  const [cx, cy] = cornerPoint(corner), [fx, fy] = from === undefined ? [cx - 1, cy] : cornerPoint(from);
  const [dx, dy] = [cx - fx, cy - fy];
  const turn = (to: number): number => {
    const [tx, ty] = cornerPoint(to);
    return (tx - cx) * -dy + (ty - cy) * dx;
  };
  const best = options.toSorted((a, b) => turn(b) - turn(a))[0];
  edges.set(corner, options.filter((o) => o !== best));
  return best;
}

/**
 * The same loops as `traceLoops` along the pixel edges instead of through edge midpoints: the polygons cover
 * exactly the mask's pixels (a one-pixel hole is a unit square), at the price of staircase corners.
 */
export function traceCracks(mask: Mask): Vec2[][] {
  const edges = crackEdges(mask);
  const loops: Vec2[][] = [];
  for (const start of [...edges.keys()]) {
    for (let first = takeEdge(edges, { at: start, from: undefined }); first !== undefined; first = takeEdge(edges, { at: start, from: undefined })) {
      const loop: Vec2[] = [cornerPoint(start)];
      let prev = start, cur: number | undefined = first;
      while (cur !== undefined && cur !== start) {
        loop.push(cornerPoint(cur));
        const following: number | undefined = takeEdge(edges, { at: cur, from: prev });
        prev = cur;
        cur = following;
      }
      loops.push(loop);
    }
  }
  return loops;
}
