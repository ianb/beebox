// How many device pixels a figure is drawn at. A figure's canvas has a
// logical size (the sketch's `canvas`), a CSS width it is shown at, and a
// backing store of logical size × ratio device pixels. DOM-free, so the React
// helpers and the scene surface can use it in projects without the DOM types.

/** What sizing reads and writes of a canvas: its backing store. */
export interface Backed {
  width: number;
  height: number;
}

/** The screen's device pixels per CSS pixel, at most 2: on a 3× phone screen 3× is barely sharper and costs 2.25× the pixels. */
function screenDensity(): number {
  // No devicePixelRatio (a non-browser host) means 1.
  const dpr = Number(globalThis.devicePixelRatio);
  return Number.isFinite(dpr) && dpr > 0 ? Math.min(2, dpr) : 1;
}

/** The most device pixels a figure's backing store holds, and the longest side. */
const MOST_PIXELS = 6_000_000;
// Half the 8192 px a GPU texture is guaranteed: a picture layer that reads its surroundings covers the canvas padded out to 2048 px tiles (rasters.ts).
const MOST_SIDE = 4096;
/** A figure shown tiny still draws at least this many device pixels per logical pixel. */
const LEAST_RATIO = 0.1;

/**
 * Device pixels per logical pixel for a canvas of logical `size` shown `shown`
 * CSS pixels wide on a screen of `density` (default: this screen's, at most 2).
 * Capped at 6 megapixels and 4096 px a side; at least 0.1 within those caps. A canvas not laid out yet
 * (`shown` 0) gets the screen density, as if shown at its logical size.
 */
export function fitRatio(a: { size: { width: number; height: number }; shown: number; density?: number }): number {
  const density = a.density ?? screenDensity();
  const { width, height } = a.size;
  const wanted = a.shown > 0 ? (a.shown / width) * density : density;
  const most = Math.min(Math.sqrt(MOST_PIXELS / (width * height)), MOST_SIDE / Math.max(width, height));
  return Math.min(most, Math.max(LEAST_RATIO, wanted));
}

/**
 * The CSS width of a figure that fills its host: the host's whole width, but
 * no wider than keeps a canvas of `size`'s shape within 90% of the viewport's
 * height.
 */
export function fillWidth(size: { width: number; height: number }): string {
  const aspect = Math.round((size.width / size.height) * 10_000) / 10_000;
  return `min(100%, ${aspect * 90}svh)`;
}

/** Give a canvas a backing store of `size × ratio` device pixels (`ratio` default: the screen density); its display size is left alone. */
export function setDensity(canvas: Backed, size: { width: number; height: number; ratio?: number }): void {
  const ratio = size.ratio ?? screenDensity();
  canvas.width = Math.max(1, Math.round(size.width * ratio));
  canvas.height = Math.max(1, Math.round(size.height * ratio));
  SIZED.set(canvas, { ratio, width: size.width, height: size.height });
}

// The ratio and logical size each canvas was sized with (kept off the DOM).
const SIZED = new WeakMap<Backed, { ratio: number; width: number; height: number }>();

/** The pixel ratio `setDensity` gave a canvas (1 for a canvas it did not size). */
export function pixelRatioOf(canvas: Backed): number {
  return SIZED.get(canvas)?.ratio ?? 1;
}

/** The logical size `setDensity` gave a canvas (its backing store, for a canvas it did not size). */
export function logicalSizeOf(canvas: Backed): { width: number; height: number } {
  return SIZED.get(canvas) ?? { width: canvas.width, height: canvas.height };
}
