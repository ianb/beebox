// An animated WebP from still WebP frames, by the RIFF container spec
// (https://developers.google.com/speed/webp/docs/riff_container): a VP8X header
// with the animation flag, the first frame's ICC profile, an ANIM chunk, then
// one ANMF chunk per frame holding that frame's image chunks (ALPH, VP8, VP8L)
// unchanged. Every frame covers the whole canvas at (0, 0) and is never
// disposed; `blend` alpha-blends it over the previous frame (a delta whose
// unchanged pixels are transparent), otherwise it replaces it.
//
// Lossy exports (plan:dapple-sheet-lossy-docs) go through libwebp's own
// animation encoder by way of sharp, which picks key frames, sub-rectangles and
// blending per frame, so a lossy file is about the size `img2webp -lossy`
// writes. The file is written beside the destination, read back, and moved into
// place only when its frame times add up to the loop's. sharp refuses to join
// one image and can fold near-identical frames into a still; both cases write
// whole lossy frames through the muxer here instead.
import { mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { AnimationError } from "../errors.js";

/** One RIFF chunk: its four-character code and its payload (without padding). */
export interface Chunk {
  readonly fourcc: string;
  readonly data: Uint8Array;
}

/** One frame: a still WebP file (as the encoder wrote it), how long it shows, and whether it blends over the frame before. */
export interface AnimFrame {
  readonly webp: Uint8Array;
  readonly durationMs: number;
  readonly blend: boolean;
}

const IMAGE_CHUNKS = new Set(["ALPH", "VP8 ", "VP8L"]);
const MAX_24 = 0xff_ffff;

const ascii = (b: Uint8Array, at: number): string => String.fromCodePoint(b[at] ?? 0, b[at + 1] ?? 0, b[at + 2] ?? 0, b[at + 3] ?? 0);
const u32 = (b: Uint8Array, at: number): number => ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)) >>> 0;

/** The chunks of a WebP file, in order. Throws when it is not a RIFF WEBP file or a chunk runs past the end. */
export function riffChunks(webp: Uint8Array): Chunk[] {
  if (webp.length < 12 || ascii(webp, 0) !== "RIFF" || ascii(webp, 8) !== "WEBP") throw new AnimationError({ detail: "a frame is not a RIFF WEBP file" });
  const end = Math.min(webp.length, 8 + u32(webp, 4));
  const out: Chunk[] = [];
  for (let at = 12; at + 8 <= end; ) {
    const size = u32(webp, at + 4);
    if (at + 8 + size > end) throw new AnimationError({ detail: `chunk ${ascii(webp, at)} runs past the end of the file` });
    out.push({ fourcc: ascii(webp, at), data: webp.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size % 2);
  }
  return out;
}

/** A chunk's bytes: header, payload, and a zero pad byte when the payload is odd-sized. */
function chunkBytes(fourcc: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length + (data.length % 2));
  for (let i = 0; i < 4; i++) out[i] = fourcc.codePointAt(i) ?? 0;
  new DataView(out.buffer).setUint32(4, data.length, true);
  out.set(data, 8);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function put24(...args: [b: Uint8Array, at: number, v: number]): void {
  const [b, at, v] = args;
  b[at] = v & 0xff;
  b[at + 1] = (v >> 8) & 0xff;
  b[at + 2] = (v >> 16) & 0xff;
}

/** One frame's image chunks and ICC profile, refusing any chunk an animation frame cannot carry. */
function frameParts(webp: Uint8Array, index: number): { image: Uint8Array; icc: Uint8Array | undefined; alpha: boolean } {
  let icc: Uint8Array | undefined;
  let alpha = false;
  const image: Uint8Array[] = [];
  for (const c of riffChunks(webp)) {
    // ALPH carries alpha; in VP8L, bit 28 after the signature byte says alpha is used.
    if (c.fourcc === "ALPH" || (c.fourcc === "VP8L" && ((c.data[4] ?? 0) & 0x10) !== 0)) alpha = true;
    if (IMAGE_CHUNKS.has(c.fourcc)) image.push(chunkBytes(c.fourcc, c.data));
    else if (c.fourcc === "ICCP") icc = c.data;
    else if (c.fourcc !== "VP8X") throw new AnimationError({ detail: `frame ${index} has a ${c.fourcc} chunk, which an animation frame cannot carry` });
  }
  if (image.length === 0) throw new AnimationError({ detail: `frame ${index} has no image data` });
  return { image: concat(image), icc, alpha };
}

/** The animated WebP of `frames` on a `size` canvas, looping `loops` times (0: forever). */
export function muxAnimation(...args: [frames: readonly AnimFrame[], size: { readonly width: number; readonly height: number }, loops?: number]): Uint8Array {
  const [frames, size, loops] = args;
  if (frames.length === 0) throw new AnimationError({ detail: "no frames" });
  for (const [label, v] of [["width", size.width], ["height", size.height]] as const) {
    if (!Number.isInteger(v) || v < 1 || v - 1 > MAX_24) throw new AnimationError({ detail: `canvas ${label} ${v} is out of range` });
  }
  const parts = frames.map((f, i) => frameParts(f.webp, i));
  const icc = parts[0]?.icc;
  const vp8x = new Uint8Array(10);
  vp8x[0] = 0x02 | (parts.some((p) => p.alpha) ? 0x10 : 0) | (icc === undefined ? 0 : 0x20); // animation, alpha, ICC
  put24(vp8x, 4, size.width - 1);
  put24(vp8x, 7, size.height - 1);
  const anim = new Uint8Array(6);
  new DataView(anim.buffer).setUint16(4, loops ?? 0, true);
  const anmfs = frames.map((f, i) => {
    const d = Math.round(f.durationMs);
    if (!(d >= 0 && d <= MAX_24)) throw new AnimationError({ detail: `frame ${i} duration ${f.durationMs} ms is out of range` });
    const head = new Uint8Array(16);
    put24(head, 6, size.width - 1);
    put24(head, 9, size.height - 1);
    put24(head, 12, d);
    head[15] = f.blend ? 0 : 0x02; // bit 1: do not blend; bit 0 (dispose) stays 0
    return chunkBytes("ANMF", concat([head, parts[i]?.image ?? new Uint8Array(0)]));
  });
  const body = concat([new TextEncoder().encode("WEBP"), chunkBytes("VP8X", vp8x), ...(icc === undefined ? [] : [chunkBytes("ICCP", icc)]), chunkBytes("ANIM", anim), ...anmfs]);
  const riff = new Uint8Array(8);
  riff.set(new TextEncoder().encode("RIFF"));
  new DataView(riff.buffer).setUint32(4, body.length, true);
  return concat([riff, body]);
}

/** One distinct frame of the export: its scaled pixels as PNG and how long it shows. */
export interface LossyFrame {
  readonly png: Uint8Array;
  readonly durationMs: number;
}

/** sharp takes a frame time of at most this many milliseconds. */
const MAX_PIECE_MS = 65_535;
/** Scaled pixels, held frames' repeats included, past which sharp's decode would need more than about 1.2 GB. */
const PIXEL_BUDGET = 300_000_000;

/** How many frames sharp needs for a hold of `ms`. */
export const holdPieces = (ms: number): number => Math.max(1, Math.ceil(ms / MAX_PIECE_MS));

/** A hold split into equal pieces sharp accepts, summing to `ms`; never a long piece and a short remainder. */
export function splitHold(ms: number): number[] {
  const n = holdPieces(ms);
  const base = Math.floor(ms / n);
  const extra = ms - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** Hold pieces past which a run's frame times are not a sensible animation (a near-zero `--fps`). */
const MAX_PIECES = 100_000;

/** Refuse an export whose frames, held repeats included, would not fit in the encoder's memory. */
export function checkPixelBudget(o: { pieces: number; width: number; height: number }): void {
  if (o.pieces > MAX_PIECES) throw new AnimationError({ detail: `its holds need ${o.pieces} encoder frames, over ${MAX_PIECES}; raise --fps` });
  const pixels = o.pieces * o.width * o.height;
  if (pixels > PIXEL_BUDGET) throw new AnimationError({ detail: `a lossy export of ${o.pieces} frames at ${o.width}x${o.height} is ${Math.round(pixels / 1e6)} million pixels, over the ${PIXEL_BUDGET / 1e6} million the encoder can hold; lower --scale` });
}

/** Write `tmp` over `out` only now that it has passed its checks; its size. */
function settle(...args: [tmp: string, out: string]): number {
  const [tmp, out] = args;
  const bytes = statSync(tmp).size;
  renameSync(tmp, out);
  return bytes;
}

/** Each frame encoded whole and lossy, replacing the one before, through the hand muxer. */
async function wholeFrames(o: { frames: readonly LossyFrame[]; size: { width: number; height: number }; quality: number; tmp: string }): Promise<void> {
  const encoded: AnimFrame[] = [];
  for (const f of o.frames) {
    const image = await loadImage(f.png);
    const canvas = new Canvas(o.size.width, o.size.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    encoded.push({ webp: canvas.encodeSync("webp", o.quality), durationMs: f.durationMs, blend: false });
  }
  writeFileSync(o.tmp, muxAnimation(encoded, o.size));
}

export interface LossyResult {
  readonly shown: number;
  readonly bytes: number;
  readonly warnings: readonly string[];
}

/** Write `o.out` as a lossy animated WebP of `o.frames`. */
export async function encodeLossy(o: { frames: readonly LossyFrame[]; size: { width: number; height: number }; quality: number; out: string }): Promise<LossyResult> {
  // Its own directory beside the destination: the rename stays on one volume, and cleanup removes only this export's file.
  const work = mkdtempSync(join(dirname(o.out), ".animate-"));
  const tmp = join(work, "animation.webp");
  try {
    if (o.frames.length < 2) {
      await wholeFrames({ ...o, tmp });
      return { shown: o.frames.length, bytes: settle(tmp, o.out), warnings: [] };
    }
    checkPixelBudget({ pieces: sum(o.frames.map((f) => holdPieces(f.durationMs))), ...o.size });
    const pieces = o.frames.flatMap((f) => splitHold(f.durationMs).map((durationMs) => ({ png: f.png, durationMs })));
    const { default: sharp } = await import("sharp");
    await sharp(pieces.map((p) => p.png), { join: { animated: true } })
      .webp({ quality: o.quality, loop: 0, delay: pieces.map((p) => p.durationMs), effort: 4 })
      .toFile(tmp);
    const meta = await sharp(tmp, { animated: true }).metadata();
    if (meta.pages === undefined || meta.pages < 2 || meta.delay === undefined) {
      rmSync(tmp, { force: true });
      await wholeFrames({ ...o, tmp });
      return { shown: o.frames.length, bytes: settle(tmp, o.out), warnings: ["the encoder folded the frames into a still image, so each frame was written whole; the file is larger than usual (docs/pixel-art.md#exporting-an-animation)"] };
    }
    const want = sum(o.frames.map((f) => f.durationMs));
    const got = sum(meta.delay);
    if (Math.abs(got - want) > 1) throw new AnimationError({ detail: `the lossy encoder changed the loop's length from ${want} ms to ${got} ms (it rounds frames of 10 ms or less up); use --quality 100 or a lower --fps` });
    return { shown: meta.pages, bytes: settle(tmp, o.out), warnings: [] };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
