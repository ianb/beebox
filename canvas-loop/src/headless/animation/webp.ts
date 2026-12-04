// An animated WebP from still WebP frames, by the RIFF container spec
// (https://developers.google.com/speed/webp/docs/riff_container): a VP8X header
// with the animation flag, the first frame's ICC profile, an ANIM chunk, then
// one ANMF chunk per frame holding that frame's image chunks (ALPH, VP8, VP8L)
// unchanged. Every frame covers the whole canvas at (0, 0) and is never
// disposed; `blend` alpha-blends it over the previous frame (a delta whose
// unchanged pixels are transparent), otherwise it replaces it.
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
