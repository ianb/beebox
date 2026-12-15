// `cli sheet <dir>` (plan:dapple-sheet-lossy-docs): chosen ticks of a
// run laid side by side in one PNG, so a reviewer judges motion from one
// image instead of opening each snapshot. A tick with no PNG of its own shows
// the newest capture before it, as in `cli animate`; its cell then reads
// `48 ← 30`. A failed or sparse run still gets a sheet: looking at a broken
// run is what a sheet is for.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { readIndex } from "./index.js";
import { SheetError } from "../errors.js";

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
  /** Tick numbers to show; otherwise `count` evenly spaced. */
  readonly inputs?: readonly number[] | undefined;
  readonly ticks?: readonly number[] | undefined;
  /** How many evenly spaced ticks (default 8). */
  readonly count?: number | undefined;
  readonly crop?: Crop | undefined;
  /** Cell scale; by default cells shrink so the sheet is at most 2,000 px wide. */
  readonly scale?: number | undefined;
}

export interface SheetResult {
  readonly out: string;
  readonly width: number;
  readonly height: number;
  readonly cells: readonly { tick: number; capture: number }[];
}

const GAP = 8;
const MAX_WIDTH = 2000;
const DEFAULT_COUNT = 8;
const FONT = "14px sans-serif";
/** The strip above each image that holds its label, so a label never covers the image. */
const LABEL_H = 22;

/**
 * A note for the cells that show an earlier capture (`48 ← 30`), saying why a tick can lack its own PNG
 * and how to get one; undefined when every cell shows its own tick. A reader of `48 ← 30` otherwise
 * takes the repeated image for an animation that stalled.
 */
export function borrowedNote(cells: readonly { tick: number; capture: number }[], untimed?: boolean): string | undefined {
  const n = cells.filter((c) => c.capture !== c.tick).length;
  if (n === 0) return undefined;
  if (untimed) return `${n} of ${cells.length} inputs show an earlier capture (input ← capture). Add a snapshot at the desired point.`;
  return `${n} of ${cells.length} ticks have no PNG of their own and show the newest capture before them (tick ← capture). ` +
    "`dapple run` saves the first and last ticks, every 30th tick by default (--every), and ticks with a log or an input; " +
    "a tick that draws the same pixels as the one before it writes no new PNG. To see every tick, run again with --every 1.";
}

/** `x,y,w,h` in whole pixels. */
export function parseCrop(spec: string): Crop {
  const fields = spec.split(",");
  const parts = fields.map((f) => (f.trim() === "" ? Number.NaN : Number(f)));
  const [x, y, w, h] = parts;
  if (parts.length !== 4 || x === undefined || y === undefined || w === undefined || h === undefined || !parts.every((n) => Number.isInteger(n)) || x < 0 || y < 0 || w < 1 || h < 1) {
    throw new SheetError({ detail: `--crop must be x,y,w,h in whole pixels with a positive width and height, got "${spec}"` });
  }
  return { x, y, w, h };
}

/** `0,24,48`: tick numbers. */
export function parseTickList(spec: string, untimed?: boolean): number[] {
  const out = spec.split(",").map((s) => (s.trim() === "" ? Number.NaN : Number(s)));
  if (out.length === 0 || !out.every((n) => Number.isInteger(n) && n >= 0)) throw new SheetError({ detail: `${untimed ? "--inputs must be input" : "--ticks must be tick"} numbers separated by commas, got "${spec}"` });
  return out;
}

/** The newest capture numbered at most `k`. */
export function captureFor(...args: [k: number, captures: readonly number[]]): number {
  const [k, captures] = args;
  const c = captures.findLast((n) => n <= k);
  if (c === undefined) throw new SheetError({ detail: `tick ${k} has no capture at or before it: the first PNG is tick ${captures[0] ?? "none"}` });
  return c;
}

/** The ticks to show: the given list, or `count` evenly spaced, or every capture when there are fewer than that. */
export function pickTicks(o: { ticks?: readonly number[] | undefined; count?: number | undefined; total: number; captures: readonly number[]; failedAt?: number | undefined }): number[] {
  if (o.ticks !== undefined) {
    const why = o.failedAt === undefined ? `it has ${o.total} ticks, 0 to ${o.total - 1}` : `the run failed at tick ${o.failedAt}`;
    for (const k of o.ticks) if (k >= o.total) throw new SheetError({ detail: `tick ${k} is past the run's last tick: ${why}` });
    return [...o.ticks];
  }
  const count = o.count ?? DEFAULT_COUNT;
  if (!Number.isInteger(count) || count < 1) throw new SheetError({ detail: `--count must be a whole number of at least 1, got ${count}` });
  if (o.captures.length < count) return [...o.captures];
  return [...new Set(Array.from({ length: count }, (_, i) => Math.floor((i * o.total) / count)))];
}

/** The run's captures (tick numbers with a PNG) and tick count: the transcript's, or the last capture + 1; a failed run ends before the tick it failed on. */
function readRun(dir: string): { captures: number[]; total: number; failedAt?: number } {
  const all = readdirSync(dir).flatMap((name) => {
    const m = /^tick-(\d+)\.png$/u.exec(name);
    return m === null ? [] : [Number(m[1])];
  });
  if (all.length === 0) throw new SheetError({ detail: `${dir} has no tick-NNNN.png files` });
  const path = join(dir, "transcript.md");
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const declared = /^- ticks: (\d+)$/mu.exec(text)?.[1];
  // The recorder writes a failure as its own paragraph (transcript.ts, formatError).
  const lines = text.split("\n");
  const failure = lines.map((l, i) => ((lines[i - 1] ?? "") === "" ? /^(?:tick (\d+): )?error in \w+: /u.exec(l) : null)).find((m) => m !== null);
  const failedAt = failure === undefined ? undefined : Number(failure[1] ?? 0);
  const total = Math.min(declared === undefined ? Math.max(...all) + 1 : Number(declared), failedAt ?? Infinity);
  if (total < 1) throw new SheetError({ detail: `the run failed before its first tick (${failure?.[0] ?? ""})` });
  return { captures: all.filter((n) => n < total).toSorted((a, b) => a - b), total, ...(failedAt === undefined ? {} : { failedAt }) };
}

/** Columns for `n` cells: near square in cells, so the sheet keeps about the image's aspect. */
const columns = (n: number): number => Math.ceil(Math.sqrt(n));

function select(o: SheetOptions) {
  const index = readIndex(o.dir);
  const untimed = index?.kind === "untimed";
  if (untimed ? o.ticks : o.inputs) throw new SheetError({ detail: untimed ? "use --inputs for an untimed sequence" : "use --ticks for a timed run" });
  const run = index ? { captures: index.captures.map(c => c.position), total: index.positions } : readRun(o.dir);
  if (o.inputs?.some(n => n >= run.total)) throw new SheetError({ detail: `--inputs must be in 0 to ${run.total - 1}` });
  if (run.captures.length === 0) throw new SheetError({ detail: "no captures to show" });
  // With nothing chosen, a sequence shows every snapshot, and so does a timed run of at most 12: the first sheet of a short run drops none.
  const everything = !o.count && (untimed ? !o.inputs : !o.ticks && run.captures.length <= 12);
  const selected = everything ? run.captures : pickTicks({ ...o, ...run, ticks: untimed ? o.inputs : o.ticks });
  const cells = selected.map(tick => ({ tick, capture: captureFor(tick, run.captures) }));
  const byPosition = new Map(index?.captures.map(c => [c.position, c]));
  const name = (n: number): string => join(o.dir, byPosition.get(n)?.file ?? `tick-${String(n).padStart(4, "0")}.png`);
  return { cells, name, byPosition };
}

/** Write `o.out`. */
export async function sheet(o: SheetOptions): Promise<SheetResult> {
  if (o.scale !== undefined && !(o.scale > 0 && Number.isFinite(o.scale))) throw new SheetError({ detail: `--scale must be a positive number, got ${o.scale}` });
  const { cells, name, byPosition } = select(o);
  const first = await loadImage(readFileSync(name(cells[0]?.capture ?? 0)));
  const crop = o.crop ?? { x: 0, y: 0, w: first.width, h: first.height };
  const cols = columns(cells.length), rows = Math.ceil(cells.length / cols);
  const scale = o.scale ?? Math.min(1, (MAX_WIDTH - GAP * (cols + 1)) / (cols * crop.w));
  const fit = o.scale === undefined ? Math.floor : Math.round; // the default scale must keep the sheet within its width
  const iw = Math.max(1, fit(crop.w * scale)), ch = Math.max(1, fit(crop.h * scale));
  const labels = cells.map(c => {
    const label = byPosition.get(c.capture)?.labels.join(", ").slice(0, 60);
    const position = c.capture === c.tick ? String(c.tick) : `${c.tick} ← ${c.capture}`;
    return label ? `${position}  ${label}` : position;
  });
  const measure = new Canvas(1, 1).getContext("2d");
  measure.font = FONT;
  // a cell is at least as wide as its label, so no label runs into the next cell
  const cw = Math.max(iw, ...labels.map((l) => Math.ceil(measure.measureText(l).width) + 12));
  const canvas = new Canvas(cols * cw + (cols + 1) * GAP, rows * (LABEL_H + ch) + (rows + 1) * GAP);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.font = FONT;
  for (const [i, cell] of cells.entries()) {
    const file = name(cell.capture);
    const image = cell.capture === cells[0]?.capture ? first : await loadImage(readFileSync(file));
    if (crop.x + crop.w > image.width || crop.y + crop.h > image.height) throw new SheetError({ detail: `--crop ${crop.x},${crop.y},${crop.w},${crop.h} runs outside ${file}, which is ${image.width}x${image.height}` });
    const x = GAP + (i % cols) * (cw + GAP), y = GAP + Math.floor(i / cols) * (LABEL_H + ch + GAP);
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, x, y + LABEL_H, iw, ch);
    const label = labels[i] ?? "";
    ctx.fillStyle = "rgba(20, 20, 24, 0.8)";
    ctx.fillRect(x, y, ctx.measureText(label).width + 12, LABEL_H);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x + 6, y + 16);
  }
  writeFileSync(o.out, canvas.encodeSync("png"));
  return { out: o.out, width: canvas.width, height: canvas.height, cells };
}
