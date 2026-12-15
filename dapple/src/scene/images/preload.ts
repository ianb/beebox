// A figure's `images` export, checked and decoded once before `init`, in
// both runtimes (docs/draw-images.md). Every check lives here, so a direct
// `attachFigure` or `teaRun` caller gets them too: the export's shape, the
// per-figure limits (read from each header before anything decodes), and a
// decode that must give the header's size. Images decode one at a time.
// Each becomes one asset-owned `PixelsVersion`, which `d.image(name)` wraps
// in a frame's DrawingSymbol.
import { SketchUsageError } from "../../core/errors.js";
import type { PixelsVersion } from "../nodes.js";
import { readImageHeader } from "./header.js";
import type { ImageHeader } from "./header.js";

/** The decoded images of a figure, by declared name. */
export type DecodedImages = ReadonlyMap<string, PixelsVersion>;

/** What a runtime's decoder returns: straight-alpha 8-bit sRGB RGBA. */
export interface DecodedPixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/**
 * Decode one image file's bytes (its header already read) to straight-alpha
 * 8-bit sRGB RGBA. A decoder refuses a decode of another size than the header
 * gives before it allocates anything to read it back, and gives up (resolving
 * undefined, its resources freed) once `stopped()` is true.
 */
export type ImageDecoder = (bytes: Uint8Array, a: { header: ImageHeader; stopped: () => boolean }) => Promise<DecodedPixels | undefined>;

/** The decoder's own size disagrees with the header's: refused before its pixels are read back. */
export class DecodedSizeError extends Error {
  name = "DecodedSizeError";
  constructor(a: { header: ImageHeader; width: number; height: number }) {
    super(`the decoder gives ${a.width}×${a.height} px, but the header gives ${a.header.width}×${a.header.height}`);
  }
}

/** The per-figure limits: the declared files' bytes in all, a side in pixels, and the decoded RGBA kept in all. */
export const IMAGE_LIMITS = { totalBytes: 4_000_000, side: 2048, decodedBytes: 32 * 1024 * 1024 } as const;

/** The `images` export, checked: a plain object of non-empty names to `Uint8Array`s; undefined when the figure has none. */
export function readImagesExport(raw: unknown): { images: Readonly<Record<string, Uint8Array>> | undefined } | { problem: string } {
  if (raw === undefined) return { images: undefined };
  const proto: unknown = typeof raw === "object" && raw !== null ? Object.getPrototypeOf(raw) : undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw) || (proto !== Object.prototype && proto !== null)) {
    return { problem: 'the "images" export must be an object of names to imported image files: export const images = { photo } with import photo from "./photo.png"' };
  }
  const entries = Object.entries(raw);
  for (const [name, value] of entries) {
    if (name === "") return { problem: 'the "images" export has an empty name' };
    if (!(value instanceof Uint8Array)) return { problem: `images.${name.slice(0, 80)} must be an imported image file's bytes (a Uint8Array from import photo from "./photo.png"), got ${value === null ? "null" : typeof value}` };
  }
  // Built with defineProperty semantics, so a name such as `__proto__` stays an own key wherever the record is copied.
  return { images: Object.fromEntries(entries) };
}

const mb = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`;
const mib = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

/** Each declared image's bytes (a copy) and header, once the export and every limit are checked. */
function checkedHeaders(images: Readonly<Record<string, Uint8Array>>): [string, Uint8Array, ImageHeader][] {
  const entries = Object.entries(images);
  const total = entries.reduce((n, [, bytes]) => n + bytes.length, 0);
  if (total > IMAGE_LIMITS.totalBytes) throw new SketchUsageError({ detail: `the declared images are ${mb(total)} in all, over the ${mb(IMAGE_LIMITS.totalBytes)} a figure may declare` });
  let decoded = 0;
  // A copy of each array, read for its header and then decoded: the figure's own array could change while an earlier image decodes.
  return entries.map(([name, declared]) => {
    const bytes = declared.slice();
    const header = readImageHeader(bytes);
    if (typeof header === "string") throw new SketchUsageError({ detail: `image "${name}" cannot be read: ${header}` });
    const { width, height } = header;
    if (width > IMAGE_LIMITS.side || height > IMAGE_LIMITS.side) throw new SketchUsageError({ detail: `image "${name}" is ${width}×${height} px, over the ${IMAGE_LIMITS.side} px a side an image may have` });
    decoded += width * height * 4;
    if (decoded > IMAGE_LIMITS.decodedBytes) throw new SketchUsageError({ detail: `the declared images decode to more than ${mib(IMAGE_LIMITS.decodedBytes)} of pixels in all (reached at image "${name}", ${width}×${height} px)` });
    return [name, bytes, header];
  });
}

/**
 * Check a figure's raw `images` export and decode each image with `decode`,
 * one at a time. Throws `SketchUsageError` naming the image (never its
 * bytes) for a bad export, a limit, a header that does not parse, a decode
 * that fails, or a decode of another size than its header gives. Resolves
 * undefined, starting no further decode, once `stopped()` is true (a figure
 * torn down meanwhile).
 */
export async function preloadImages(raw: unknown, a: { decode: ImageDecoder; stopped?: () => boolean }): Promise<DecodedImages | undefined> {
  const read = readImagesExport(raw);
  if ("problem" in read) throw new SketchUsageError({ detail: read.problem });
  const out = new Map<string, PixelsVersion>();
  if (read.images === undefined) return out;
  const stopped = a.stopped ?? ((): boolean => false);
  for (const [name, bytes, header] of checkedHeaders(read.images)) {
    if (stopped()) return undefined;
    let pixels: DecodedPixels | undefined;
    try {
      pixels = await a.decode(bytes, { header, stopped });
    } catch (error) {
      throw new SketchUsageError({ detail: `image "${name}": the ${header.format} file does not decode (${error instanceof Error ? error.message : String(error)})` });
    }
    if (pixels === undefined) return undefined;
    const { width, height, data } = pixels;
    if (width !== header.width || height !== header.height || data.length !== width * height * 4) {
      throw new SketchUsageError({ detail: `image "${name}": the ${header.format} file decodes to ${width}×${height} px, but its header gives ${header.width}×${header.height}` });
    }
    out.set(name, { kind: "pixels", key: name, width, height, deps: undefined, data, asset: true });
  }
  return out;
}

/** The PNG stream check each runtime's decoder runs first (png-check.ts). */
export { pngStreamProblem, type Inflate } from "./png-check.js";
