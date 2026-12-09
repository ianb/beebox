// Test helper: an animated WebP's frames, read back. Each ANMF's image chunks
// are re-wrapped as a still WebP, decoded by @napi-rs/canvas, and composited
// over the previous canvas by the frame's blend bit, so a test can compare what
// a player would show with the frames that went in.
import { Canvas, loadImage } from "@napi-rs/canvas";
import { type Chunk, riffChunks } from "../../../src/headless/animation/webp.js";

export interface Decoded {
  readonly flags: number;
  readonly width: number;
  readonly height: number;
  readonly loops: number;
  readonly icc: boolean;
  readonly frames: readonly { durationMs: number; blend: boolean; pixels: Uint8ClampedArray }[];
}

const u24 = (b: Uint8Array, at: number): number => (b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16);

function still(chunks: readonly Chunk[], size: { width: number; height: number }): Uint8Array {
  const parts: number[] = [...new TextEncoder().encode("WEBP")];
  const push = (fourcc: string, data: Uint8Array): void => {
    parts.push(...new TextEncoder().encode(fourcc), data.length & 0xff, (data.length >> 8) & 0xff, (data.length >> 16) & 0xff, (data.length >>> 24) & 0xff, ...data);
    if (data.length % 2 === 1) parts.push(0);
  };
  if (chunks.some((c) => c.fourcc === "ALPH")) {
    const x = new Uint8Array(10);
    x[0] = 0x10;
    x.set([(size.width - 1) & 0xff, ((size.width - 1) >> 8) & 0xff, ((size.width - 1) >> 16) & 0xff, (size.height - 1) & 0xff, ((size.height - 1) >> 8) & 0xff, ((size.height - 1) >> 16) & 0xff], 4);
    push("VP8X", x);
  }
  for (const c of chunks) push(c.fourcc, c.data);
  const n = parts.length;
  return new Uint8Array([...new TextEncoder().encode("RIFF"), n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff, ...parts]);
}

/** Decode `webp`, compositing each frame over the canvas as a player does (no dispose; alpha-blend or replace). */
export async function decodeAnimation(webp: Uint8Array): Promise<Decoded> {
  const top = riffChunks(webp);
  const vp8x = top.find((c) => c.fourcc === "VP8X")?.data ?? new Uint8Array(10);
  const anim = top.find((c) => c.fourcc === "ANIM")?.data ?? new Uint8Array(6);
  const width = u24(vp8x, 4) + 1;
  const height = u24(vp8x, 7) + 1;
  const canvas = new Canvas(width, height);
  const ctx = canvas.getContext("2d");
  const frames: { durationMs: number; blend: boolean; pixels: Uint8ClampedArray }[] = [];
  for (const anmf of top.filter((c) => c.fourcc === "ANMF")) {
    const d = anmf.data;
    const blend = ((d[15] ?? 0) & 0x02) === 0;
    const fw = u24(d, 6) + 1;
    const fh = u24(d, 9) + 1;
    const inner = riffChunks(new Uint8Array([...new TextEncoder().encode("RIFF"), 0xff, 0xff, 0xff, 0x7f, ...new TextEncoder().encode("WEBP"), ...d.subarray(16)]));
    const image = await loadImage(still(inner, { width: fw, height: fh }));
    if (!blend) ctx.clearRect(u24(d, 0) * 2, u24(d, 3) * 2, fw, fh);
    ctx.drawImage(image, u24(d, 0) * 2, u24(d, 3) * 2);
    frames.push({ durationMs: u24(d, 12), blend, pixels: ctx.getImageData(0, 0, width, height).data });
  }
  return { flags: vp8x[0] ?? 0, width, height, loops: (anim[4] ?? 0) | ((anim[5] ?? 0) << 8), icc: top.some((c) => c.fourcc === "ICCP"), frames };
}
