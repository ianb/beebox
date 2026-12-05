// `cli sheet <dir>` (plan:canvas-loop-sheet-lossy-docs): chosen frames of a
// run laid side by side in one PNG, so a reviewer judges motion from one
// image instead of opening each frame. A frame with no PNG of its own shows
// the newest capture before it, as in `cli animate`; its cell then reads
// `48 ← 30`. A failed or sparse run still gets a sheet: looking at a broken
// run is what a sheet is for.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { AnimationError } from "../errors.js";

/** A rectangle of source pixels. */
export interface Crop {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SheetOptions {
  readonly dir: string;
  readonly out: string;
  /** Frame numbers to show; otherwise `count` evenly spaced. */
  readonly frames?: readonly number[] | undefined;
  /** How many evenly spaced frames (default 8). */
  readonly count?: number | undefined;
  readonly crop?: Crop | undefined;
  /** Cell scale; by default cells shrink so the sheet is at most 2,000 px wide. */
  readonly scale?: number | undefined;
}

export interface SheetResult {
  readonly out: string;
  readonly width: number;
  readonly height: number;
  readonly cells: readonly { frame: number; capture: number }[];
}

const GAP = 8;
const MAX_WIDTH = 2000;
const DEFAULT_COUNT = 8;

/** `x,y,w,h` in whole pixels. */
export function parseCrop(spec: string): Crop {
  const parts = spec.split(",").map(Number);
  const [x, y, w, h] = parts;
  if (parts.length !== 4 || x === undefined || y === undefined || w === undefined || h === undefined || !parts.every((n) => Number.isInteger(n)) || x < 0 || y < 0 || w < 1 || h < 1) {
    throw new AnimationError({ detail: `--crop must be x,y,w,h in whole pixels with a positive width and height, got "${spec}"` });
  }
  return { x, y, w, h };
}

/** `0,24,48`: frame numbers. */
export function parseFrameList(spec: string): number[] {
  const out = spec.split(",").map((s) => Number(s.trim()));
  if (out.length === 0 || !out.every((n) => Number.isInteger(n) && n >= 0)) throw new AnimationError({ detail: `--frames must be frame numbers separated by commas, got "${spec}"` });
  return out;
}

/** The newest capture numbered at most `k`. */
export function captureFor(...args: [k: number, captures: readonly number[]]): number {
  const [k, captures] = args;
  const c = captures.findLast((n) => n <= k);
  if (c === undefined) throw new AnimationError({ detail: `frame ${k} has no capture at or before it: the first PNG is frame ${captures[0] ?? "none"}` });
  return c;
}

/** The frames to show: the given list, or `count` evenly spaced, or every capture when there are fewer than that. */
export function pickFrames(o: { frames?: readonly number[] | undefined; count?: number | undefined; total: number; captures: readonly number[] }): number[] {
  if (o.frames !== undefined) {
    for (const k of o.frames) if (k >= o.total) throw new AnimationError({ detail: `frame ${k} is past the run's last frame: it has ${o.total} frames, 0 to ${o.total - 1}` });
    return [...o.frames];
  }
  const count = o.count ?? DEFAULT_COUNT;
  if (!Number.isInteger(count) || count < 1) throw new AnimationError({ detail: `--count must be a whole number of at least 1, got ${count}` });
  if (o.captures.length < count) return [...o.captures];
  return [...new Set(Array.from({ length: count }, (_, i) => Math.floor((i * o.total) / count)))];
}

/** The run's captures (frame numbers with a PNG) and frame count: the transcript's, or the last capture + 1. */
function readRun(dir: string): { captures: number[]; total: number } {
  const all = readdirSync(dir).flatMap((name) => {
    const m = /^frame-(\d+)\.png$/u.exec(name);
    return m === null ? [] : [Number(m[1])];
  });
  if (all.length === 0) throw new AnimationError({ detail: `${dir} has no frame-NNNN.png files` });
  const path = join(dir, "transcript.md");
  const declared = existsSync(path) ? /^- frames: (\d+)$/mu.exec(readFileSync(path, "utf8"))?.[1] : undefined;
  const total = declared === undefined ? Math.max(...all) + 1 : Number(declared);
  return { captures: all.filter((n) => n < total).toSorted((a, b) => a - b), total };
}

/** Columns for `n` cells: near square in cells, so the sheet keeps about the frame's aspect. */
const columns = (n: number): number => Math.ceil(Math.sqrt(n));

/** Write `o.out`. */
export async function sheet(o: SheetOptions): Promise<SheetResult> {
  if (o.scale !== undefined && !(o.scale > 0 && Number.isFinite(o.scale))) throw new AnimationError({ detail: `--scale must be a positive number, got ${o.scale}` });
  const run = readRun(o.dir);
  const cells = pickFrames({ ...o, ...run }).map((frame) => ({ frame, capture: captureFor(frame, run.captures) }));
  const name = (n: number): string => join(o.dir, `frame-${String(n).padStart(4, "0")}.png`);
  const first = await loadImage(readFileSync(name(cells[0]?.capture ?? 0)));
  const crop = o.crop ?? { x: 0, y: 0, w: first.width, h: first.height };
  if (crop.x + crop.w > first.width || crop.y + crop.h > first.height) throw new AnimationError({ detail: `--crop ${crop.x},${crop.y},${crop.w},${crop.h} runs outside the ${first.width}x${first.height} frame` });
  const cols = columns(cells.length), rows = Math.ceil(cells.length / cols);
  const scale = o.scale ?? Math.min(1, (MAX_WIDTH - GAP * (cols + 1)) / (cols * crop.w));
  const cw = Math.max(1, Math.round(crop.w * scale)), ch = Math.max(1, Math.round(crop.h * scale));
  const canvas = new Canvas(cols * cw + (cols + 1) * GAP, rows * ch + (rows + 1) * GAP);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.font = "14px sans-serif";
  for (const [i, cell] of cells.entries()) {
    const image = cell.capture === cells[0]?.capture ? first : await loadImage(readFileSync(name(cell.capture)));
    const x = GAP + (i % cols) * (cw + GAP), y = GAP + Math.floor(i / cols) * (ch + GAP);
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, x, y, cw, ch);
    const label = cell.capture === cell.frame ? String(cell.frame) : `${cell.frame} ← ${cell.capture}`;
    ctx.fillStyle = "rgba(20, 20, 24, 0.8)";
    ctx.fillRect(x, y, ctx.measureText(label).width + 12, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x + 6, y + 16);
  }
  writeFileSync(o.out, canvas.encodeSync("png"));
  return { out: o.out, width: canvas.width, height: canvas.height, cells };
}
