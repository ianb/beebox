// `cli animate <dir>`: the frames a `cli run` wrote into `dir`, as one looping
// animated WebP. The run's transcript says how many frames there were and at
// what fps; a frame whose pixels did not change has no PNG of its own, so frame
// k shows the newest `frame-NNNN.png` numbered at most k. Frames are enlarged
// by `scale` (nearest-neighbor with `nearest`, which keeps pixel art hard), then
// encoded. Lossless and opaque throughout: each frame after the first is a
// delta, its unchanged pixels transparent, which keeps the file small.
// Otherwise every lossless frame is whole and replaces the one before. A lossy
// export (quality below 100) goes through libwebp's own animation encoder
// (webp.ts).
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { AnimationError } from "../errors.js";
import { type AnimFrame, checkPixelBudget, encodeLossy, holdPieces, type LossyFrame, muxAnimation } from "./webp.js";

export interface AnimateOptions {
  readonly dir: string;
  readonly out: string;
  /** Enlargement (default 1); with `nearest` a whole number. */
  readonly scale?: number | undefined;
  readonly nearest?: boolean | undefined;
  /** Playback frames per second (default: the run's fps). */
  readonly fps?: number | undefined;
  /** WebP quality, 1..100; 100 (the default) is lossless. */
  readonly quality?: number | undefined;
}

export interface AnimateResult {
  readonly out: string;
  readonly frames: number;
  readonly shown: number;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  /** Problems that did not stop the export: frames too short for some players. */
  readonly warnings: readonly string[];
}

/** The run's frame count and fps, from the header of its `transcript.md`. */
export function readRunMeta(dir: string): { frames: number; fps: number } {
  const path = join(dir, "transcript.md");
  if (!existsSync(path)) throw new AnimationError({ detail: `${path} not found: animate reads the run's transcript for its frame count and fps` });
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n");
  // The recorder writes a failure as its own paragraph; a logged message that merely contains the words continues a log line.
  const failed = lines.find((l, i) => /^(?:frame \d+: )?error in \w+: /u.test(l) && (lines[i - 1] ?? "") === "");
  if (failed !== undefined) throw new AnimationError({ detail: `the run failed (${failed}); its frames are not a complete loop` });
  const field = (name: string): number => {
    const value = lines.find((l) => l.startsWith(`- ${name}: `))?.slice(name.length + 4);
    if (value === undefined || !/^\d+$/u.test(value)) throw new AnimationError({ detail: `${path} has no "- ${name}: <number>" line` });
    return Number(value);
  };
  return { frames: field("frames"), fps: field("fps") };
}

/** For each run of frames that show the same PNG: the PNG's frame number and how many frames it holds. */
export function timeline(...args: [pngFrames: readonly number[], frames: number]): { file: number; count: number }[] {
  const [pngFrames, frames] = args;
  const sorted = [...new Set(pngFrames)].filter((n) => n < frames).toSorted((a, b) => a - b);
  if (sorted[0] !== 0) throw new AnimationError({ detail: "frame-0000.png not found: run with --every 1 so every changed frame is written" });
  return sorted.map((file, i) => ({ file, count: (sorted[i + 1] ?? frames) - file }));
}

/** Milliseconds for the frames from `start` lasting `count`, rounded so the total never drifts from frames ÷ fps. */
export function durationMs(...args: [start: number, count: number, fps: number]): number {
  const [start, count, fps] = args;
  return Math.round(((start + count) * 1000) / fps) - Math.round((start * 1000) / fps);
}

async function scaled(...args: [path: string, scale: number, nearest: boolean]): Promise<{ canvas: Canvas; data: Uint8ClampedArray }> {
  const [path, scale, nearest] = args;
  const image = await loadImage(readFileSync(path));
  const canvas = new Canvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = !nearest;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return { canvas, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

const opaque = (d: Uint8ClampedArray): boolean => {
  for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) return false;
  return true;
};

/** The pixels of `next` that differ from `prev`, others transparent; `next` must be opaque. */
function delta(...args: [prev: Uint8ClampedArray, next: Uint8ClampedArray]): Uint8ClampedArray {
  const [prev, next] = args;
  const out = new Uint8ClampedArray(next.length);
  for (let i = 0; i < next.length; i += 4) {
    if (prev[i] !== next[i] || prev[i + 1] !== next[i + 1] || prev[i + 2] !== next[i + 2]) out.set(next.subarray(i, i + 4), i);
  }
  return out;
}

function check(o: AnimateOptions): { scale: number; quality: number } {
  const scale = o.scale ?? 1;
  const quality = o.quality ?? 100;
  if (!(scale > 0) || !Number.isFinite(scale)) throw new AnimationError({ detail: `--scale must be a positive number, got ${scale}` });
  if (o.nearest === true && !Number.isInteger(scale)) throw new AnimationError({ detail: `--nearest needs a whole-number --scale (got ${scale}): a fractional one makes pixels of uneven sizes` });
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new AnimationError({ detail: `--quality must be a whole number 1..100, got ${quality}` });
  if (o.fps !== undefined && !(o.fps > 0)) throw new AnimationError({ detail: `--fps must be positive, got ${o.fps}` });
  return { scale, quality };
}

const same = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Chromium and others show a frame of 10 ms or less for 100 ms. */
const SHORTEST_KEPT_MS = 11;
const MAX_DURATION_MS = 0xff_ffff;

/** Write `o.out` from the run in `o.dir`. */
export async function animate(o: AnimateOptions): Promise<AnimateResult> {
  const { scale, quality } = check(o);
  const meta = readRunMeta(o.dir);
  const fps = o.fps ?? meta.fps;
  const pngs = readdirSync(o.dir).flatMap((name) => {
    const m = /^frame-(\d+)\.png$/u.exec(name);
    return m === null ? [] : [Number(m[1])];
  });
  const runs = timeline(pngs, meta.frames);
  const lossy = quality < 100;
  const frames: AnimFrame[] = [];
  const kept: LossyFrame[] = [];
  let prev: Uint8ClampedArray | undefined;
  let size: { width: number; height: number } | undefined;
  let start = 0;
  for (const run of runs) {
    const file = `frame-${String(run.file).padStart(4, "0")}.png`;
    const { canvas, data } = await scaled(join(o.dir, file), scale, o.nearest === true);
    size ??= { width: canvas.width, height: canvas.height };
    if (canvas.width !== size.width || canvas.height !== size.height) throw new AnimationError({ detail: `${file} is ${canvas.width}x${canvas.height} after scaling, but the first frame is ${size.width}x${size.height}` });
    const ms = durationMs(start, run.count, fps);
    start += run.count;
    // A frame the same as the one before (after scaling) only lengthens it.
    const repeat = prev !== undefined && same(prev, data);
    if (lossy) {
      const last = kept.at(-1);
      if (repeat && last !== undefined && last.durationMs + ms <= MAX_DURATION_MS) kept[kept.length - 1] = { ...last, durationMs: last.durationMs + ms };
      else kept.push({ png: canvas.encodeSync("png"), durationMs: ms });
      // refuse an export too large for the encoder before scaling and keeping more frames
      // one retained frame is written whole, as one frame however long it holds; two or more go through sharp, split
      checkPixelBudget({ pieces: kept.length < 2 ? kept.length : kept.reduce((n, f) => n + holdPieces(f.durationMs), 0), width: canvas.width, height: canvas.height });
      prev = data;
      continue;
    }
    const last = frames.at(-1);
    if (repeat && last !== undefined && last.durationMs + ms <= MAX_DURATION_MS) {
      frames[frames.length - 1] = { ...last, durationMs: last.durationMs + ms };
      continue;
    }
    const blend = prev !== undefined && opaque(prev) && opaque(data);
    if (blend && prev !== undefined) {
      const ctx = canvas.getContext("2d");
      const image = ctx.createImageData(canvas.width, canvas.height);
      image.data.set(delta(prev, data));
      ctx.putImageData(image, 0, 0);
    }
    frames.push({ webp: canvas.encodeSync("webp", quality), durationMs: ms, blend });
    prev = data;
  }
  if (size === undefined) throw new AnimationError({ detail: "no frames" });
  const short = (lossy ? kept : frames).filter((f) => f.durationMs < SHORTEST_KEPT_MS).length;
  const warnings = short === 0 ? [] : [`${short} frame${short === 1 ? "" : "s"} last ${SHORTEST_KEPT_MS - 1} ms or less, which browsers show for 100 ms; lower --fps`];
  if (lossy) {
    const r = await encodeLossy({ frames: kept, size, quality, out: o.out });
    return { out: o.out, frames: meta.frames, shown: r.shown, bytes: r.bytes, ...size, warnings: [...warnings, ...r.warnings] };
  }
  const bytes = muxAnimation(frames, size);
  writeFileSync(o.out, bytes);
  return { out: o.out, frames: meta.frames, shown: frames.length, bytes: bytes.length, ...size, warnings };
}
