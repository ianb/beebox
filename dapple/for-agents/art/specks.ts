// Specks: bits of a cutout that aren't part of the drawing (pencil dots,
// dust, a stray line, paper texture the cutout kept). Found as connected
// blobs of ink; a blob much smaller than the drawing is a speck. Pure
// functions over RGBA pixels, like cutout.ts, so the art studio and
// `pnpm art clean` share them.

import type { Pixels } from "./cutout.ts";

export interface Blob {
  readonly label: number;
  /** Pixels in the blob. */
  readonly area: number;
  readonly box: { x: number; y: number; w: number; h: number };
}

/** Pixels at least this opaque count as ink. */
const INK_ALPHA = 8;

/**
 * Labels the ink (8-connected) and lists its blobs, biggest first. `labels`
 * holds each pixel's blob label (0 for no ink).
 */
export function findBlobs(image: Pixels): { blobs: Blob[]; labels: Int32Array } {
  const { width, height, data } = image;
  const labels = new Int32Array(width * height);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < width * height; start++) {
    if (labels[start] !== 0 || (data[start * 4 + 3] ?? 0) < INK_ALPHA) continue;
    const label = blobs.length + 1;
    labels[start] = label;
    stack.push(start);
    let area = 0;
    let x0 = width;
    let y0 = height;
    let x1 = 0;
    let y1 = 0;
    while (stack.length > 0) {
      const at = stack.pop() ?? 0;
      const x = at % width;
      const y = (at - x) / width;
      area++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (labels[next] !== 0 || (data[next * 4 + 3] ?? 0) < INK_ALPHA) continue;
          labels[next] = label;
          stack.push(next);
        }
      }
    }
    blobs.push({ label, area, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } });
  }
  return { blobs: blobs.toSorted((a, b) => b.area - a.area), labels };
}

export interface SpeckOptions {
  /** Bits further than this from the drawing are specks (fraction of its longer side). */
  readonly near: number;
  /** Bits fainter than this (mean opacity, 0–1) are specks however near. */
  readonly solid: number;
  /** Bits at least this share of the drawing's area always stay (a second object). */
  readonly big: number;
}

/**
 * Measured on Ian's first ten drawings (2026-12-03): deliberate small marks
 * (a frog's toe circles) are opaque (mean 0.79–0.89) and within ~1% of the
 * drawing's size from it; specks were fainter (≤ 0.6) or further away.
 */
export const DEFAULT_SPECKS: SpeckOptions = { near: 0.02, solid: 0.7, big: 0.02 };

/** Steps (8-connected) from the main blob to every pixel within `limit`; -1 beyond. */
function distanceFrom(
  labels: Int32Array,
  args: { width: number; main: number; limit: number },
): Int16Array {
  const { width, main, limit } = args;
  const height = labels.length / width;
  const dist = new Int16Array(labels.length).fill(-1);
  let frontier: number[] = [];
  for (const [i, label] of labels.entries()) {
    if (label === main) {
      dist[i] = 0;
      frontier.push(i);
    }
  }
  for (let step = 1; step <= limit && frontier.length > 0; step++) {
    const next: number[] = [];
    for (const at of frontier) {
      const x = at % width;
      const y = (at - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (dist[n] !== -1) continue;
          dist[n] = step;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

/**
 * Clears specks: every bit of ink apart from the drawing (its biggest blob)
 * that is faint, or far from it, unless it's big. Returns the image and the
 * blobs removed and kept (the drawing first).
 */
export function removeSpecks(
  image: Pixels,
  options: SpeckOptions,
): { image: Pixels; removed: Blob[]; kept: Blob[] } {
  const { blobs, labels } = findBlobs(image);
  const main = blobs[0];
  if (main === undefined) return { image, removed: [], kept: [] };
  const limit = Math.ceil(Math.max(image.width, image.height) * options.near);
  const dist = distanceFrom(labels, { width: image.width, main: main.label, limit });
  const opacity = new Map<number, number>();
  const closest = new Map<number, number>();
  for (const [i, label] of labels.entries()) {
    if (label === 0) continue;
    opacity.set(label, (opacity.get(label) ?? 0) + (image.data[i * 4 + 3] ?? 0) / 255);
    const d = dist[i] ?? -1;
    if (d >= 0) closest.set(label, Math.min(closest.get(label) ?? d, d));
  }
  const keep = new Set<number>([main.label]);
  const kept: Blob[] = [main];
  const removed: Blob[] = [];
  for (const blob of blobs.slice(1)) {
    const solid = (opacity.get(blob.label) ?? 0) / blob.area >= options.solid;
    const near = closest.has(blob.label);
    if (blob.area >= main.area * options.big || (solid && near)) {
      keep.add(blob.label);
      kept.push(blob);
    } else {
      removed.push(blob);
    }
  }
  const data = new Uint8ClampedArray(image.data);
  for (const [i, label] of labels.entries()) {
    if (!keep.has(label)) data[i * 4 + 3] = 0;
  }
  return { image: { width: image.width, height: image.height, data }, removed, kept };
}
