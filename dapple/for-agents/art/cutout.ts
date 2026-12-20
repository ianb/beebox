// Turning a photo or scan of a drawing into a sprite: find the paper, make it
// transparent, clean the edges, crop to the drawing. Pure functions over RGBA
// pixels (like ImageData), so they run in the browser and in tests alike.

import { DEFAULT_SPECKS, removeSpecks } from "./specks.ts";

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  readonly data: Uint8ClampedArray;
}

export interface CutoutOptions {
  /** How far (0–255, RGB distance) a pixel can be from the paper and still count as paper. */
  readonly tolerance: number;
  /** Extra distance over which edges fade from transparent to opaque (soft edges). */
  readonly feather: number;
  /** Also clear paper-colored areas the drawing encloses (inside an "O"); off keeps white eyes. */
  readonly holes: boolean;
  /** Also clear specks: dust, dots and smudges apart from the drawing (src/art/specks.ts). */
  readonly specks: boolean;
}

export const DEFAULT_CUTOUT: CutoutOptions = {
  tolerance: 48,
  feather: 28,
  holes: false,
  specks: true,
};

type Rgb = readonly [number, number, number];

/** The paper's color: the median of the outermost ring of pixels. */
export function paperColor(image: Pixels): Rgb {
  const { width, height, data } = image;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const take = (x: number, y: number): void => {
    const i = (y * width + x) * 4;
    rs.push(data[i] ?? 255);
    gs.push(data[i + 1] ?? 255);
    bs.push(data[i + 2] ?? 255);
  };
  for (let x = 0; x < width; x++) {
    take(x, 0);
    take(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    take(0, y);
    take(width - 1, y);
  }
  const median = (values: number[]): number =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 255;
  return [median(rs), median(gs), median(bs)];
}

function distanceTo(pixel: { data: Uint8ClampedArray; i: number }, paper: Rgb): number {
  const { data, i } = pixel;
  return Math.hypot(
    (data[i] ?? 0) - paper[0],
    (data[i + 1] ?? 0) - paper[1],
    (data[i + 2] ?? 0) - paper[2],
  );
}

/**
 * Makes the paper transparent. Paper is every pixel within `tolerance` of the
 * paper color that's connected to the image's edge (or anywhere, with
 * `holes`); pixels a little further off fade in over `feather` for soft
 * edges, with the paper's tint removed from their color.
 */
export function removePaper(image: Pixels, options: CutoutOptions): Pixels {
  const { width, height } = image;
  const data = new Uint8ClampedArray(image.data);
  const paper = paperColor(image);
  const count = width * height;
  const distance = new Float32Array(count);
  for (let p = 0; p < count; p++) distance[p] = distanceTo({ data, i: p * 4 }, paper);
  const edge = options.tolerance + options.feather;

  // Which pixels are reachable from the border through paper-ish pixels.
  const reach = new Uint8Array(count);
  if (options.holes) reach.fill(1);
  else {
    const stack: number[] = [];
    const seed = (p: number): void => {
      if (reach[p] === 0 && (distance[p] ?? Infinity) < edge) {
        reach[p] = 1;
        stack.push(p);
      }
    };
    for (let x = 0; x < width; x++) {
      seed(x);
      seed((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      seed(y * width);
      seed(y * width + width - 1);
    }
    while (stack.length > 0) {
      const p = stack.pop() ?? 0;
      const x = p % width;
      if (x > 0) seed(p - 1);
      if (x < width - 1) seed(p + 1);
      if (p >= width) seed(p - width);
      if (p < count - width) seed(p + width);
    }
  }

  for (let p = 0; p < count; p++) {
    const d = distance[p] ?? Infinity;
    if (reach[p] === 0 || d >= edge) continue;
    const i = p * 4;
    if (d <= options.tolerance) {
      data[i + 3] = 0;
      continue;
    }
    // A soft edge: partly transparent, with the paper's color taken back out
    // (so a pencil line on cream paper doesn't keep a cream halo).
    const alpha = (d - options.tolerance) / options.feather;
    for (let c = 0; c < 3; c++) {
      const value = data[i + c] ?? 0;
      data[i + c] = Math.round((value - (1 - alpha) * (paper[c] ?? 255)) / Math.max(alpha, 0.05));
    }
    data[i + 3] = Math.round((data[i + 3] ?? 255) * alpha);
  }
  return { width, height, data };
}

/** The bounding box of pixels at least this opaque, or null when there are none. */
export function contentBounds(
  image: Pixels,
  options?: { readonly minAlpha?: number },
): { x: number; y: number; w: number; h: number } | null {
  const { width, height, data } = image;
  const minAlpha = options?.minAlpha ?? 16;
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < minAlpha) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copies a rectangle out of an image (clamped to it). */
export function crop(image: Pixels, box: { x: number; y: number; w: number; h: number }): Pixels {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const w = Math.min(image.width - x, box.w);
  const h = Math.min(image.height - y, box.h);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(from, from + w * 4), row * w * 4);
  }
  return { width: w, height: h, data };
}

/** Removes the paper and crops to the drawing with a little margin. */
export function cutout(image: Pixels, options: CutoutOptions): Pixels {
  const paperless = removePaper(image, options);
  const clear = options.specks ? removeSpecks(paperless, DEFAULT_SPECKS).image : paperless;
  const box = contentBounds(clear);
  if (box === null) return clear;
  const pad = Math.round(Math.max(box.w, box.h) * 0.03);
  return crop(clear, { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, h: box.h + pad * 2 });
}
