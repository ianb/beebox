// The pixel work of `cli partmap`: sort a part map's pixels into parts, settle the anti-aliased seams, and
// split each part into connected components (8-connected: pixels touching only at a corner are one piece).
import { distance } from "./labels.js";
import type { Label, Rgb } from "./labels.js";

/** Class of a pixel that belongs to the white background. Part pixels hold the index of their label. */
export const BACKGROUND = -1;
/** Class of a pixel farther than the tolerance from every label color and from white. */
export const UNKNOWN = -2;
/** How many pixels deep a seam can be and still be settled; unknown pixels further from any known one stay unknown. */
const SEAM_PASSES = 8;
const WHITE: Rgb = [255, 255, 255];

export interface Grid {
  readonly w: number;
  readonly h: number;
}

export function rgbAt(...args: [rgba: Uint8ClampedArray, i: number]): Rgb {
  const [rgba, i] = args;
  return [rgba[i * 4] ?? 0, rgba[i * 4 + 1] ?? 0, rgba[i * 4 + 2] ?? 0];
}

function classColor(...args: [labels: readonly Label[], cls: number]): Rgb {
  const [labels, cls] = args;
  return labels[cls]?.rgb ?? WHITE;
}

/** Each map pixel to the nearest of the labels and white, or UNKNOWN when none is within the tolerance. */
export function classify(...args: [rgba: Uint8ClampedArray, palette: { labels: readonly Label[]; tolerance: number }]): Int16Array {
  const [rgba, { labels, tolerance }] = args;
  const out = new Int16Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    const px = rgbAt(rgba, i);
    let best = BACKGROUND, bestD = distance(px, WHITE);
    for (const [k, l] of labels.entries()) {
      const d = distance(px, l.rgb);
      if (d < bestD) [best, bestD] = [k, d];
    }
    out[i] = bestD > tolerance ? UNKNOWN : best;
  }
  return out;
}

/** The in-bounds 8-neighbors of pixel i. */
function neighbors8(...args: [grid: Grid, i: number]): number[] {
  const [{ w, h }, i] = args;
  const x = i % w, y = Math.floor(i / w), out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx !== 0 || dy !== 0) && x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) out.push(i + dy * w + dx);
    }
  }
  return out;
}

/**
 * Settle unknown pixels (the anti-aliased seam between two parts, or between a part and the background):
 * in each pass an unknown pixel next to a known one takes the class, among those it touches, whose color
 * is nearest to its own, so a seam splits between its two sides. Passes spread inward from the known pixels.
 * Returns how many pixels stay unknown after SEAM_PASSES passes; they are left as UNKNOWN.
 */
export function settleSeams(...args: [cls: Int16Array, input: { grid: Grid; rgba: Uint8ClampedArray; labels: readonly Label[] }]): number {
  const [cls, { grid, rgba, labels }] = args;
  for (let pass = 0; pass < SEAM_PASSES; pass++) {
    const changes: [number, number][] = [];
    for (let i = 0; i < cls.length; i++) {
      if (cls[i] !== UNKNOWN) continue;
      const px = rgbAt(rgba, i);
      let best: number | undefined, bestD = Infinity;
      for (const n of neighbors8(grid, i)) {
        const c = cls[n] ?? UNKNOWN;
        if (c === UNKNOWN) continue;
        const d = distance(px, classColor(labels, c));
        if (d < bestD) [best, bestD] = [c, d];
      }
      if (best !== undefined) changes.push([i, best]);
    }
    if (changes.length === 0) break;
    for (const [i, c] of changes) cls[i] = c;
  }
  return cls.reduce((n, c) => (c === UNKNOWN ? n + 1 : n), 0);
}

export interface Component {
  readonly part: number;
  readonly pixels: readonly number[];
}

/** The 8-connected components of every part, in scan order. */
export function components(...args: [cls: Int16Array, grid: Grid]): Component[] {
  const [cls, grid] = args;
  const seen = new Uint8Array(cls.length), out: Component[] = [];
  for (let start = 0; start < cls.length; start++) {
    const part = cls[start] ?? BACKGROUND;
    if (part < 0 || seen[start] === 1) continue;
    const pixels: number[] = [], stack = [start];
    seen[start] = 1;
    for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
      pixels.push(i);
      for (const n of neighbors8(grid, i)) {
        if (cls[n] === part && seen[n] === 0) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    out.push({ part, pixels });
  }
  return out;
}

/** The part (not the background) most of the 8-neighbors of these pixels belong to among the retained pixels, other than their own; undefined when they touch none. */
function mostTouched(...args: [cls: Int16Array, input: { grid: Grid; comp: Component; kept: Uint8Array }]): number | undefined {
  const [cls, { grid, comp, kept }] = args;
  const tally = new Map<number, number>();
  for (const i of comp.pixels) {
    for (const n of neighbors8(grid, i)) {
      const c = cls[n] ?? BACKGROUND;
      if (c >= 0 && c !== comp.part && kept[n] === 1) tally.set(c, (tally.get(c) ?? 0) + 1);
    }
  }
  let best: number | undefined, bestN = 0;
  for (const [c, n] of tally) if (n > bestN) [best, bestN] = [c, n];
  return best;
}

/**
 * Give each component of at most `minArea` pixels (other than its part's largest) to the part it touches
 * most among the components that stay, or to the background when it touches none (a speck never joins
 * another speck that is itself dropped). Returns how many components moved.
 */
export function absorbSpecks(...args: [cls: Int16Array, input: { grid: Grid; minArea: number }]): number {
  const [cls, { grid, minArea }] = args;
  const comps = components(cls, grid);
  const largest = new Map<number, number>();
  for (const c of comps) largest.set(c.part, Math.max(largest.get(c.part) ?? 0, c.pixels.length));
  const isSpeck = (c: Component): boolean => c.pixels.length <= minArea && c.pixels.length !== largest.get(c.part);
  const kept = new Uint8Array(cls.length);
  for (const comp of comps) if (!isSpeck(comp)) for (const i of comp.pixels) kept[i] = 1;
  let moved = 0;
  for (const comp of comps) {
    if (!isSpeck(comp)) continue;
    const target = mostTouched(cls, { grid, comp, kept }) ?? BACKGROUND;
    for (const i of comp.pixels) cls[i] = target;
    moved++;
  }
  return moved;
}
