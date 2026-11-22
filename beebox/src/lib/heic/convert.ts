/**
 * Convert a HEIC photo to WebP on the server, keeping its EXIF, ICC and XMP.
 *
 * sharp's prebuilt libvips reads HEIF headers but has no HEVC decoder, so the
 * pixels come from libheif-js (the WebAssembly build the chat composer uses,
 * `shared/heif/libheif.ts`) and sharp encodes them. The metadata blocks go into
 * the WebP container whole (`webp-container.ts`); only the EXIF orientation
 * changes, to 1, because libheif has already turned the pixels upright
 * (`shared/image-orientation.ts` states that contract). plan:heic-intake-conversion
 */

import type Sharp from "sharp";
import type { Metadata } from "sharp";
import { isHeifHeader } from "../../shared/heif/sniff.js";
import { decodeHeifPrimary, loadLibheif, type DecodedPixels, type LibheifFactory, type LibheifModule } from "../../shared/heif/libheif.js";
import { withUprightTiffOrientation } from "../../shared/image-orientation.js";
import { errorMessage } from "../../shared/error-guards.js";
import { withWebpMetadata } from "./webp-container.js";

/** Bytes `isHeifHeader` reads. */
export const HEIF_SNIFF_BYTES = 12;
/** WebP's largest side, in pixels. A larger image is scaled down to fit. */
const WEBP_MAX_SIDE = 16383;
/** Above this many pixels the decode is not attempted (a 48 MP iPhone photo is well under). */
const DEFAULT_MAX_PIXELS = 100_000_000;
const WEBP_QUALITY = 90;
/**
 * libwebp's speed/size trade-off. Measured 2026-11-22 on a 48 MP noise image:
 * effort 4 (the default) 17.3 s, effort 2 3.3 s, same size; a smooth 12 MP image
 * 367 ms vs 184 ms, same size. A person waits on a chat upload, so speed wins.
 */
const WEBP_EFFORT = 2;

/**
 * `heic-candidate`: a HEIF container sharp reports as HEVC, or one sharp cannot
 * read at all (libheif then decides). `other`: not HEIF, or a HEIF sharp reads
 * itself (AVIF), which stays as it is.
 */
export type HeifClass = "heic-candidate" | "other";

const CONVERSION_PROBLEMS = {
  tooLarge: "the image has more pixels than the conversion limit",
  decode: "libheif could not decode it",
  exifForm: "its EXIF block has an unrecognized form",
  verify: "the WebP did not read back as the expected image",
} as const;

export class HeicConversionError extends Error {
  readonly problem: keyof typeof CONVERSION_PROBLEMS;
  constructor({ problem, detail }: { problem: keyof typeof CONVERSION_PROBLEMS; detail?: string }) {
    super(`HEIC conversion failed: ${CONVERSION_PROBLEMS[problem]}${detail === undefined ? "" : ` (${detail})`}`);
    this.name = "HeicConversionError";
    this.problem = problem;
  }
}

async function sharpModule(): Promise<typeof Sharp> {
  return (await import("sharp")).default;
}

/** sharp's reading of a HEIF header, or null when it cannot parse one. */
async function heifMetadata(bytes: Uint8Array): Promise<Metadata | null> {
  const sharp = await sharpModule();
  try {
    return await sharp(bytes).metadata();
  } catch (_e) {
    // Unparseable to sharp; libheif gets the final say in convertHeicToWebp.
    return null;
  }
}

/** Decide from the bytes alone whether `bytes` is a HEIC to convert. */
export async function classifyHeif(bytes: Uint8Array): Promise<HeifClass> {
  if (!isHeifHeader(bytes.subarray(0, HEIF_SNIFF_BYTES))) return "other";
  const metadata = await heifMetadata(bytes);
  if (metadata === null) return "heic-candidate";
  return metadata.format === "heif" && metadata.compression === "hevc" ? "heic-candidate" : "other";
}

/** A raw TIFF block from sharp's `exif`: HEIF carries it after a JPEG-style `Exif\0\0`. */
function tiffBlock(exif: Buffer): Uint8Array {
  const prefixed = exif.toString("latin1", 0, 6) === "Exif\0\0";
  const tiff = prefixed ? exif.subarray(6) : exif;
  const order = tiff.toString("latin1", 0, 2);
  if (order !== "II" && order !== "MM") throw new HeicConversionError({ problem: "exifForm" });
  return withUprightTiffOrientation(tiff);
}

function isLibheifFactory(value: unknown): value is LibheifFactory {
  return typeof value === "function";
}

/** A new libheif instance, loaded the way the server loads it. */
export async function loadNodeLibheif(): Promise<LibheifModule> {
  // The package is CommonJS: at runtime `default` is the Emscripten factory,
  // while its declaration types the import as a namespace. Check the shape.
  const factory: unknown = (await import("libheif-js/libheif-wasm/libheif.js")).default;
  if (!isLibheifFactory(factory)) throw new HeicConversionError({ problem: "decode", detail: "libheif-js exports no factory" });
  // In Node the glue finds `libheif.wasm` beside itself; no URL is needed.
  return loadLibheif(factory, {});
}

/**
 * Decode with a fresh libheif instance. WebAssembly memory grows to fit the
 * largest image and never shrinks; dropping the instance after one file lets
 * the collector free it (the browser worker is ended per file for the same
 * reason, `frontend/src/lib/heif/decode.ts`).
 */
async function decodeOnce(bytes: Uint8Array): Promise<DecodedPixels> {
  const libheif = await loadNodeLibheif();
  try {
    return decodeHeifPrimary(libheif, bytes);
  } catch (error) {
    throw new HeicConversionError({ problem: "decode", detail: errorMessage(error) });
  }
}

export interface ConvertedWebp {
  bytes: Buffer;
  width: number;
  height: number;
}

async function encodeWebp(pixels: DecodedPixels, { metadata, maxSide }: { metadata: Metadata | null; maxSide: number }): Promise<ConvertedWebp> {
  const sharp = await sharpModule();
  const { data, info } = await sharp(pixels.pixels, { raw: { width: pixels.width, height: pixels.height, channels: 4 } })
    .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY, effort: WEBP_EFFORT })
    .toBuffer({ resolveWithObject: true });
  const bytes = withWebpMetadata(data, {
    width: info.width,
    height: info.height,
    ...(metadata?.icc === undefined ? {} : { icc: metadata.icc }),
    ...(metadata?.exif === undefined ? {} : { exif: tiffBlock(metadata.exif) }),
    ...(metadata?.xmp === undefined ? {} : { xmp: metadata.xmp }),
  });
  return { bytes, width: info.width, height: info.height };
}

/** The WebP decodes to its stated size and carries EXIF when the source did. */
async function verify(converted: ConvertedWebp, { hadExif }: { hadExif: boolean }): Promise<void> {
  const sharp = await sharpModule();
  try {
    const read = await sharp(converted.bytes).metadata();
    const { info } = await sharp(converted.bytes).raw().toBuffer({ resolveWithObject: true });
    const ok = read.format === "webp" && info.width === converted.width && info.height === converted.height &&
      (read.exif !== undefined) === hadExif;
    if (!ok) throw new HeicConversionError({ problem: "verify" });
  } catch (error) {
    if (error instanceof HeicConversionError) throw error;
    throw new HeicConversionError({ problem: "verify", detail: errorMessage(error) });
  }
}

interface ConvertLimits {
  /** Refuse to decode above this many pixels. */
  maxPixels: number;
  /** Scale the WebP down to fit this side. WebP's own limit unless a test lowers it. */
  maxSide: number;
}

async function convertNow(bytes: Uint8Array, { maxPixels, maxSide }: ConvertLimits): Promise<ConvertedWebp> {
  const metadata = await heifMetadata(bytes);
  const width = metadata?.width ?? 0;
  const height = metadata?.height ?? 0;
  if (width * height > maxPixels) throw new HeicConversionError({ problem: "tooLarge", detail: `${String(width)}×${String(height)}` });
  const pixels = await decodeOnce(bytes);
  if (pixels.width * pixels.height > maxPixels) throw new HeicConversionError({ problem: "tooLarge" });
  const converted = await encodeWebp(pixels, { metadata, maxSide });
  await verify(converted, { hadExif: metadata?.exif !== undefined });
  return converted;
}

/**
 * One conversion at a time in this process: a decoded 48 MP photo is about
 * 190 MB of RGBA plus libheif's own copy, and the decode runs on the main
 * thread anyway.
 */
let queue: Promise<unknown> = Promise.resolve();

/** Convert HEIC bytes to WebP. Throws {@link HeicConversionError} when the result cannot be trusted. */
export function convertHeicToWebp(bytes: Uint8Array, options?: Partial<ConvertLimits>): Promise<ConvertedWebp> {
  const limits = { maxPixels: options?.maxPixels ?? DEFAULT_MAX_PIXELS, maxSide: options?.maxSide ?? WEBP_MAX_SIDE };
  const run = queue.then(() => convertNow(bytes, limits));
  queue = run.catch((_e: unknown) => {
    /* ignore: the caller of `run` receives and handles this failure; the queue only orders work */
  });
  return run;
}
