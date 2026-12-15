// EXPERIMENTAL: `cli diff <before.png> <after.png>` — several views of what
// changed between two images, for the open question "how should an agent see
// whether its change helped?". Writes every view; which ones to keep is
// decided by the diff exploration (see the canvas-brushes plan).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import { CliError } from "./errors.js";

interface DiffImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly canvas: Canvas;
}

/** Summary numbers for a pair of images. */
export interface DiffStats {
  readonly changed: number;
  readonly total: number;
  readonly bounds: { x: number; y: number; w: number; h: number } | undefined;
  readonly meanDelta: number;
  /** Every channel of every pixel is equal: not merely nothing above the threshold. */
  readonly identical: boolean;
}

/** A pixel counts as changed when any channel moves by more than this. */
const THRESHOLD = 8;

async function loadDiffImage(path: string): Promise<DiffImage> {
  const image = await loadImage(path);
  const canvas = new Canvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, image.width, image.height);
  return { width: image.width, height: image.height, data, canvas };
}

/** A pixel's brightness as seen over mid gray (so erasing to transparent reads as a real change of tone). */
function grayedLum(data: Uint8ClampedArray, i: number): number {
  const alpha = (data[i * 4 + 3] ?? 0) / 255;
  const rgb = (data[i * 4] ?? 0) + (data[i * 4 + 1] ?? 0) + (data[i * 4 + 2] ?? 0);
  return rgb * alpha + 3 * 128 * (1 - alpha);
}

function changedMask(a: DiffImage, b: DiffImage): { mask: Uint8Array; stats: DiffStats } {
  const mask = new Uint8Array(a.width * a.height);
  let changed = 0;
  let deltaSum = 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < mask.length; i += 1) {
    let d = 0;
    for (let c = 0; c < 4; c += 1) d = Math.max(d, Math.abs((a.data[i * 4 + c] ?? 0) - (b.data[i * 4 + c] ?? 0)));
    deltaSum += d;
    if (d > THRESHOLD) {
      const lumA = grayedLum(a.data, i);
      const lumB = grayedLum(b.data, i);
      mask[i] = lumB <= lumA ? 1 : 2;
      changed += 1;
      const x = i % a.width;
      const y = Math.floor(i / a.width);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  const bounds = changed === 0 ? undefined : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  return { mask, stats: { changed, total: mask.length, bounds, meanDelta: deltaSum / mask.length, identical: deltaSum === 0 } };
}

function label(ctx: SKRSContext2D, args: { text: string; x: number; y: number }): void {
  ctx.font = "14px sans-serif";
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(args.x, args.y, ctx.measureText(args.text).width + 12, 22);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(args.text, args.x + 6, args.y + 16);
}

function sideBySide(a: DiffImage, b: DiffImage): Buffer {
  const gap = 8;
  const out = new Canvas(a.width * 2 + gap, a.height);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(a.canvas, 0, 0);
  ctx.drawImage(b.canvas, a.width + gap, 0);
  label(ctx, { text: "before", x: 4, y: 4 });
  label(ctx, { text: "after", x: a.width + gap + 4, y: 4 });
  return out.toBuffer("image/png");
}

function highlight(b: DiffImage, mask: Uint8Array): Buffer {
  const out = new Canvas(b.width, b.height);
  const ctx = out.getContext("2d");
  const image = ctx.createImageData(b.width, b.height);
  for (const [i, m] of mask.entries()) {
    const gray = ((b.data[i * 4] ?? 0) + (b.data[i * 4 + 1] ?? 0) + (b.data[i * 4 + 2] ?? 0)) / 3;
    const faded = 200 + gray * 0.2;
    // Magenta: the pixel got darker (paint added). Green: it got lighter (paint removed or lightened).
    const [r, g, bl] = m === 1 ? [230, 0, 160] : m === 2 ? [0, 170, 60] : [faded, faded, faded];
    image.data[i * 4] = r;
    image.data[i * 4 + 1] = g;
    image.data[i * 4 + 2] = bl;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return out.toBuffer("image/png");
}

const CELL = 12;
const MAX_REGIONS = 4;
// A cell joins a cluster only with this many changed pixels: a one-pixel outline
// shift crossing a cell (about 12 px) stays below it, a painted patch does not.
const MIN_CELL = 16;

interface Region {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly changed: number;
}

/** The densest connected clusters of changed pixels (by 12px cells), largest first. */
export function changeRegions(mask: Uint8Array, args: { width: number; height: number; limit: number }): Region[] {
  const cols = Math.ceil(args.width / CELL);
  const rows = Math.ceil(args.height / CELL);
  const counts = new Uint32Array(cols * rows);
  for (const [i, m] of mask.entries()) {
    if (m === 0) continue;
    const cell = Math.floor(Math.floor(i / args.width) / CELL) * cols + Math.floor((i % args.width) / CELL);
    counts[cell] = (counts[cell] ?? 0) + 1;
  }
  const seen = new Uint8Array(counts.length);
  const regions: Region[] = [];
  for (const [start, count] of counts.entries()) {
    if (count < MIN_CELL || seen[start] === 1) continue;
    const stack = [start];
    seen[start] = 1;
    let [c0, r0, c1, r1, total] = [Infinity, Infinity, -Infinity, -Infinity, 0];
    while (stack.length > 0) {
      const cell = stack.pop() ?? 0;
      const c = cell % cols;
      const r = Math.floor(cell / cols);
      total += counts[cell] ?? 0;
      [c0, r0, c1, r1] = [Math.min(c0, c), Math.min(r0, r), Math.max(c1, c), Math.max(r1, r)];
      // Join touching cells only, so separate edits (each cheek, each hand) get their own crop.
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const nc = c + dc;
          const nr = r + dr;
          const n = nr * cols + nc;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || seen[n] === 1 || (counts[n] ?? 0) < MIN_CELL) continue;
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    const x = Math.max(0, c0 * CELL - CELL);
    const y = Math.max(0, r0 * CELL - CELL);
    regions.push({ x, y, w: Math.min(args.width, (c1 + 2) * CELL) - x, h: Math.min(args.height, (r1 + 2) * CELL) - y, changed: total });
  }
  return regions.toSorted((p, q) => q.changed - p.changed).slice(0, args.limit);
}

function cropPair(a: DiffImage, args: { b: DiffImage; region: Region }): Buffer {
  const { x, y, w, h } = args.region;
  const scale = Math.max(1, Math.min(6, Math.floor(360 / Math.max(w, h))));
  const gap = 8;
  const out = new Canvas(w * scale * 2 + gap, h * scale);
  const ctx = out.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(a.canvas, x, y, w, h, 0, 0, w * scale, h * scale);
  ctx.drawImage(args.b.canvas, x, y, w, h, w * scale + gap, 0, w * scale, h * scale);
  label(ctx, { text: `before ×${scale}`, x: 4, y: 4 });
  label(ctx, { text: `after ×${scale}`, x: w * scale + gap + 4, y: 4 });
  return out.toBuffer("image/png");
}

/** One line of numbers about the change. */
export function statsLine(stats: DiffStats): string {
  const pct = ((100 * stats.changed) / stats.total).toFixed(1);
  // Under the threshold is not the same as equal: a faint change still says so.
  const where = stats.bounds !== undefined ? `changed area x=${stats.bounds.x} y=${stats.bounds.y} ${stats.bounds.w}×${stats.bounds.h}` : stats.identical ? "nothing changed" : "no pixel above the threshold, but not pixel-identical";
  return `${stats.changed} px changed (${pct}%), ${where}, mean channel delta ${stats.meanDelta.toFixed(2)}`;
}

/** The numbers for `before` → `after` without writing any view; images of different sizes are refused as `writeDiff` refuses them. */
export async function diffStats(before: string, after: string): Promise<DiffStats> {
  const a = await loadDiffImage(before);
  const b = await loadDiffImage(after);
  if (a.width !== b.width || a.height !== b.height) {
    throw new CliError({ detail: `diff needs images of the same size (${a.width}×${a.height} vs ${b.width}×${b.height})` });
  }
  return changedMask(a, b).stats;
}

/** Write every diff view of `before` → `after` into `outDir`; returns the file names and stats. */
export async function writeDiff(before: string, args: { after: string; outDir: string }): Promise<{ files: string[]; stats: DiffStats }> {
  const a = await loadDiffImage(before);
  const b = await loadDiffImage(args.after);
  if (a.width !== b.width || a.height !== b.height) {
    throw new CliError({ detail: `diff needs images of the same size (${a.width}×${a.height} vs ${b.width}×${b.height})` });
  }
  const { mask, stats } = changedMask(a, b);
  mkdirSync(args.outDir, { recursive: true });
  // A rerun into the same directory must not leave the previous run's change crops behind.
  for (let i = 1; i <= MAX_REGIONS; i += 1) rmSync(join(args.outDir, `change-${i}.png`), { force: true });
  const files: [string, Buffer][] = [
    ["side-by-side.png", sideBySide(a, b)],
    ["highlight.png", highlight(b, mask)],
  ];
  const regions = changeRegions(mask, { width: a.width, height: a.height, limit: MAX_REGIONS });
  for (const [i, region] of regions.entries()) files.push([`change-${i + 1}.png`, cropPair(a, { b, region })]);
  for (const [name, buf] of files) writeFileSync(join(args.outDir, name), buf);
  const regionLines = regions.map((r, i) => `change-${i + 1}.png: x=${r.x} y=${r.y} ${r.w}×${r.h}, ${r.changed} px`);
  const legend = "highlight.png: magenta = got darker, green = got lighter";
  writeFileSync(join(args.outDir, "stats.txt"), `${[statsLine(stats), legend, ...regionLines].join("\n")}\n`);
  return { files: [...files.map(([name]) => name), "stats.txt"], stats };
}
