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

function channelMedian(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

/** The background: the median color of the four corner squares. */
function backgroundColor(...args: [rgba: Uint8ClampedArray, grid: Grid]): Rgb {
  const [rgba, { w, h }] = args;
  const s = Math.max(1, Math.min(CORNER, Math.floor(w / 4), Math.floor(h / 4)));
  const px: Rgb[] = [];
  for (const [x0, y0] of [[0, 0], [w - s, 0], [0, h - s], [w - s, h - s]] as const) {
    for (let y = y0; y < y0 + s; y++) for (let x = x0; x < x0 + s; x++) px.push(rgbAt(rgba, y * w + x));
  }
  return [channelMedian(px.map((p) => p[0])), channelMedian(px.map((p) => p[1])), channelMedian(px.map((p) => p[2]))];
}

/** 1 where the picture differs from its background. A mostly transparent picture counts its opaque pixels instead. */
export function imageSilhouette(...args: [rgba: Uint8ClampedArray, grid: Grid]): Uint8Array {
  const [rgba, grid] = args;
  const n = grid.w * grid.h, out = new Uint8Array(n);
  const corner = rgba[3] ?? 255;
  const bg = backgroundColor(rgba, grid);
  for (let i = 0; i < n; i++) {
    const opaque = (rgba[i * 4 + 3] ?? 255) >= 128;
    out[i] = opaque && (corner < 128 || distance(rgbAt(rgba, i), bg) > DIFFERS) ? 1 : 0;
  }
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
