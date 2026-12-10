// How well a part map's silhouette matches the picture's: the intersection over union of the two masks. The
// picture's silhouette is every pixel that differs from the background by more than a threshold, the
// background being the median color of its four corners.
import { distance } from "./labels.js";
import type { Rgb } from "./labels.js";
import { rgbAt } from "./pixels.js";
import type { Grid } from "./pixels.js";

/** Distance from the background color above which a picture pixel counts as drawn. */
const DIFFERS = 40;
/** Side of each corner square sampled for the background, at most. */
const CORNER = 8;
/** Share of transparent pixels above which the picture counts as having an alpha channel worth comparing. */
const MIN_TRANSPARENT = 0.01;

function channelMedian(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

/** The pixels of the four corner squares. */
function cornerPixels({ w, h }: Grid): number[] {
  const s = Math.max(1, Math.min(CORNER, Math.floor(w / 4), Math.floor(h / 4)));
  const idx: number[] = [];
  for (const [x0, y0] of [[0, 0], [w - s, 0], [0, h - s], [w - s, h - s]] as const) {
    for (let y = y0; y < y0 + s; y++) for (let x = x0; x < x0 + s; x++) idx.push(y * w + x);
  }
  return idx;
}

/**
 * 1 where the picture is drawn. A picture with real transparency (over 1% of its pixels under half alpha) is
 * compared by alpha: the opaque pixels are the subject. Otherwise a pixel is drawn when its color differs from
 * the background, the median color of the four corner squares.
 */
export function imageSilhouette(...args: [rgba: Uint8ClampedArray, grid: Grid]): Uint8Array {
  const [rgba, grid] = args;
  const n = grid.w * grid.h, out = new Uint8Array(n);
  const opaque = (i: number): boolean => (rgba[i * 4 + 3] ?? 255) >= 128;
  let clear = 0;
  for (let i = 0; i < n; i++) if (!opaque(i)) clear++;
  const byAlpha = clear > n * MIN_TRANSPARENT;
  const px = cornerPixels(grid).map((i) => rgbAt(rgba, i));
  const bg: Rgb = [channelMedian(px.map((p) => p[0])), channelMedian(px.map((p) => p[1])), channelMedian(px.map((p) => p[2]))];
  for (let i = 0; i < n; i++) out[i] = opaque(i) && (byAlpha || distance(rgbAt(rgba, i), bg) > DIFFERS) ? 1 : 0;
  return out;
}

/** Intersection over union of two masks of the same size; 1 when both are empty. */
export function overlap(...args: [a: Uint8Array, b: Uint8Array]): number {
  const [a, b] = args;
  let both = 0, either = 0;
  for (const [i, v] of a.entries()) {
    const x = v === 1, y = b[i] === 1;
    if (x && y) both++;
    if (x || y) either++;
  }
  return either === 0 ? 1 : both / either;
}
