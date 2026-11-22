// A sketch's `images` export, checked and decoded once before `init`, in
// both runtimes (TEA.md, "Images"). Every check lives here, so a direct
// `attachSketch` or `teaRun` caller gets them too: the export's shape, the
// per-sketch limits (read from each header before anything decodes), and a
// decode that must give the header's size. Images decode one at a time.
// Each becomes one asset-owned `PixelsVersion`, which `v.image(name)` wraps
// in a frame's Picture.
import { SketchUsageError } from "../../core/errors.js";
import type { PixelsVersion } from "../nodes.js";
import { readImageHeader } from "./header.js";
import type { ImageHeader } from "./header.js";

/** The decoded images of a sketch, by declared name. */
export type DecodedImages = ReadonlyMap<string, PixelsVersion>;

/** What a runtime's decoder returns: straight-alpha 8-bit sRGB RGBA. */
export interface DecodedPixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** Decode one image file's bytes (its header already read) to straight-alpha 8-bit sRGB RGBA. */
export type ImageDecoder = (bytes: Uint8Array, header: ImageHeader) => Promise<DecodedPixels>;

/** The per-sketch limits: the declared files' bytes in all, a side in pixels, and the decoded RGBA kept in all. */
export const IMAGE_LIMITS = { totalBytes: 4_000_000, side: 2048, decodedBytes: 32 * 1024 * 1024 } as const;

/** The `images` export, checked: a plain object of non-empty names to `Uint8Array`s; undefined when the sketch has none. */
export function readImagesExport(raw: unknown): { images: Readonly<Record<string, Uint8Array>> | undefined } | { problem: string } {
  if (raw === undefined) return { images: undefined };
  const proto: unknown = typeof raw === "object" && raw !== null ? Object.getPrototypeOf(raw) : undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw) || (proto !== Object.prototype && proto !== null)) {
    return { problem: 'the "images" export must be an object of names to imported image files: export const images = { photo } with import photo from "./photo.png"' };
  }
  const images: Record<string, Uint8Array> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (name === "") return { problem: 'the "images" export has an empty name' };
    if (!(value instanceof Uint8Array)) return { problem: `images.${name} must be an imported image file's bytes (a Uint8Array from import ${name} from "./${name}.png"), got ${value === null ? "null" : typeof value}` };
    images[name] = value;
  }
  return { images };
}

const mb = (bytes: number): string => `${(bytes / 1_000_000).toFixed(1)} MB`;
const mib = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

/** Each declared image's header, once the export and every limit are checked. */
function checkedHeaders(images: Readonly<Record<string, Uint8Array>>): [string, Uint8Array, ImageHeader][] {
  const entries = Object.entries(images);
  const total = entries.reduce((n, [, bytes]) => n + bytes.length, 0);
  if (total > IMAGE_LIMITS.totalBytes) throw new SketchUsageError({ detail: `the declared images are ${mb(total)} in all, over the ${mb(IMAGE_LIMITS.totalBytes)} a sketch may declare` });
  let decoded = 0;
  return entries.map(([name, bytes]) => {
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
 * Check a sketch's raw `images` export and decode each image with `decode`,
 * one at a time. Throws `SketchUsageError` naming the image (never its
 * bytes) for a bad export, a limit, a header that does not parse, a decode
 * that fails, or a decode of another size than its header gives.
 */
export async function preloadImages(raw: unknown, decode: ImageDecoder): Promise<DecodedImages> {
  const read = readImagesExport(raw);
  if ("problem" in read) throw new SketchUsageError({ detail: read.problem });
  const out = new Map<string, PixelsVersion>();
  if (read.images === undefined) return out;
  for (const [name, bytes, header] of checkedHeaders(read.images)) {
    let pixels: DecodedPixels;
    try {
      pixels = await decode(bytes, header);
    } catch (error) {
      throw new SketchUsageError({ detail: `image "${name}": the ${header.format} file does not decode (${error instanceof Error ? error.message : String(error)})` });
    }
    const { width, height, data } = pixels;
    if (width !== header.width || height !== header.height || data.length !== width * height * 4) {
      throw new SketchUsageError({ detail: `image "${name}": the ${header.format} file decodes to ${width}×${height} px, but its header gives ${header.width}×${header.height}` });
    }
    out.set(name, { kind: "pixels", key: name, width, height, deps: undefined, data, asset: true });
  }
  return out;
}
