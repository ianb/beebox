// Outlines of a binary mask as closed loops of pixel edges ("crack following"): every boundary edge between a
// foreground and a background pixel is directed with the foreground on its right, then chained into loops.
// On screen (y down) an outer loop therefore runs clockwise (positive shoelace area) and a hole
// counter-clockwise (negative), so filling every loop with the nonzero rule gives back exactly the mask's
// pixels. Where two foreground pixels touch only at a corner the chain turns left, so they stay connected (as
// the pipeline's 8-connected components do) and holes touching at a corner are separate loops.
import type { Vec2 } from "../../core/paint.js";

export interface Mask {
  readonly w: number;
  readonly h: number;
  /** Row-major, 1 for foreground. */
  readonly data: Uint8Array;
}

function at(...args: [mask: Mask, x: number, y: number]): number {
  const [mask, x, y] = args;
  if (x < 0 || y < 0 || x >= mask.w || y >= mask.h) return 0;
  return mask.data[y * mask.w + x] ?? 0;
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

/** Among the edges leaving a corner, the one that turns most to the left of the way we came: at a corner where two foreground pixels touch diagonally the loop then passes between them, so they stay connected and the background pixels beside them stay in separate loops. */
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
  const best = options.toSorted((a, b) => turn(a) - turn(b))[0];
  edges.set(corner, options.filter((o) => o !== best));
  return best;
}

/**
 * Closed loops of pixel-edge corners in pixel coordinates (the pixel (x, y) spans x..x+1, y..y+1), outer loops
 * clockwise and holes counter-clockwise. The polygons cover exactly the mask's pixels.
 */
export function traceLoops(mask: Mask): Vec2[][] {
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
