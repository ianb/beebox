// An image file's format and size, read from its header without decoding it,
// so the limits apply before any decoder runs. Each format is one entry in
// `FORMATS`: how to know it, its MIME type, and how to read its size (PNG:
// the IHDR chunk; WebP: its VP8, VP8L or VP8X chunk; AVIF: a bounded box scan,
// avif.ts; JPEG: a bounded marker scan to its SOF and on to EOI, jpeg.ts). A
// size reader may also refuse a file both runtimes cannot draw alike (an HDR
// AVIF, an arithmetic-coded or CMYK JPEG).
import { avifSize } from "./avif.js";
import { unturnedProblem } from "./exif.js";
import { jpegSize } from "./jpeg.js";

/** What an image file's header says. */
export interface ImageHeader {
  readonly format: string;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
}

interface ImageFormat {
  readonly name: string;
  readonly mime: string;
  readonly matches: (bytes: Uint8Array) => boolean;
  /** The width and height the header gives, or why the file is not read, as a phrase following "the <format> file". */
  readonly size: (bytes: Uint8Array) => { width: number; height: number } | string;
}

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const text = (bytes: Uint8Array, at: number): string => String.fromCodePoint(...bytes.subarray(at, at + 4));
const sized = (width: number, height: number): { width: number; height: number } | string => (width > 0 && height > 0 ? { width, height } : `gives a size of ${width}×${height}`);

/**
 * A PNG's eXIf chunks, by a walk of its chunk lengths to IEND (the CRCs are checked by png-check.ts):
 * an orientation other than 1 is refused, as Chrome applies one before IDAT and headless never does.
 */
function pngExifProblem(bytes: Uint8Array): string | undefined {
  const d = view(bytes);
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = d.getUint32(at);
    if (length > bytes.length - at - 12) return undefined;
    const type = text(bytes, at + 4);
    if (type === "eXIf") {
      const problem = unturnedProblem(bytes, { start: at + 8, end: at + 8 + length });
      if (problem !== undefined) return problem;
    }
    if (type === "IEND") return undefined;
    at += 12 + length;
  }
  return undefined;
}

/** PNG: the 8-byte signature, then IHDR first, 13 bytes long, holding width and height (each 1..2^31-1). */
const PNG: ImageFormat = {
  name: "PNG",
  mime: "image/png",
  matches: (bytes) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b),
  size: (bytes) => {
    if (bytes.length < 33) return "ends inside its header";
    if (view(bytes).getUint32(8) !== 13 || text(bytes, 12) !== "IHDR") return "does not begin with a 13-byte IHDR chunk";
    const [width, height] = [view(bytes).getUint32(16), view(bytes).getUint32(20)];
    if (width > 0x7f_ff_ff_ff || height > 0x7f_ff_ff_ff) return `gives a size of ${width}×${height}`;
    return pngExifProblem(bytes) ?? sized(width, height);
  },
};

/** Three bytes, little-endian, at `at`. */
const u24 = (bytes: Uint8Array, at: number): number => (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16);

/**
 * An extended WebP's canvas (VP8X, 3 bytes a side, inside its 10-byte chunk), with every animation
 * frame (ANMF) checked to lie inside it: the decoders draw the canvas, so no frame can make them larger.
 */
function extendedSize(bytes: Uint8Array, a: { end: number }): { width: number; height: number } | string {
  const [width, height] = [u24(bytes, 24) + 1, u24(bytes, 27) + 1];
  const d = view(bytes);
  for (let at = 20 + d.getUint32(16, true); at + 8 <= a.end; ) {
    at += at % 2;
    if (at + 8 > a.end) break;
    const size = d.getUint32(at + 4, true);
    if (at + 8 + size > a.end) return "has a chunk that runs past its RIFF length";
    if (text(bytes, at) === "EXIF") {
      // Headless applies an orientation from a raw TIFF EXIF chunk; Chrome does not.
      const problem = unturnedProblem(bytes, { start: at + 8, end: at + 8 + size });
      if (problem !== undefined) return problem;
    }
    if (text(bytes, at) === "ANMF") {
      if (size < 16) return "has an animation frame chunk too short for its header";
      const [x, y, w, h] = [u24(bytes, at + 8) * 2, u24(bytes, at + 11) * 2, u24(bytes, at + 14) + 1, u24(bytes, at + 17) + 1];
      if (x + w > width || y + h > height) return `has an animation frame (${w}×${h} at ${x},${y}) outside its ${width}×${height} canvas`;
    }
    at += 8 + size;
  }
  return sized(width, height);
}

/** WebP: `RIFF` … `WEBP`, then a lossy `VP8 `, lossless `VP8L` or extended `VP8X` chunk, each holding the size its own way. */
const WEBP: ImageFormat = {
  name: "WebP",
  mime: "image/webp",
  matches: (bytes) => bytes.length >= 12 && text(bytes, 0) === "RIFF" && text(bytes, 8) === "WEBP",
  size: (bytes) => {
    if (bytes.length < 20) return "ends inside its header";
    const d = view(bytes);
    const riff = d.getUint32(4, true);
    const chunk = d.getUint32(16, true);
    if (riff < 12 || 8 + riff > bytes.length) return `gives a RIFF length of ${riff} for a file of ${bytes.length} bytes`;
    const need = { "VP8 ": 10, VP8L: 5, VP8X: 10 }[text(bytes, 12)];
    if (need === undefined) return `has no VP8, VP8L or VP8X chunk first (found "${text(bytes, 12).replaceAll(/[^\u0020-\u007E]/gu, "?")}")`;
    if (chunk < need || 20 + chunk > 8 + riff) return `gives its ${text(bytes, 12).trim()} chunk a length of ${chunk}, outside its RIFF length ${riff} or under the ${need} bytes its header needs`;
    switch (text(bytes, 12)) {
      case "VP8 ":
        if (d.getUint8(23) !== 0x9d || d.getUint8(24) !== 0x01 || d.getUint8(25) !== 0x2a) return "has a VP8 chunk without its start code";
        return sized(d.getUint16(26, true) & 0x3f_ff, d.getUint16(28, true) & 0x3f_ff);
      case "VP8L": {
        if (d.getUint8(20) !== 0x2f) return "has a VP8L chunk without its signature";
        const bits = d.getUint32(21, true);
        return sized((bits & 0x3f_ff) + 1, ((bits >>> 14) & 0x3f_ff) + 1);
      }
      default:
        return extendedSize(bytes, { end: 8 + riff });
    }
  },
};

/** AVIF: an ISOBMFF `ftyp` box first; avif.ts reads the brand, the primary item's size and its colour. */
const AVIF: ImageFormat = {
  name: "AVIF",
  mime: "image/avif",
  matches: (bytes) => bytes.length >= 12 && text(bytes, 4) === "ftyp",
  size: avifSize,
};

/** JPEG: SOI and a marker; jpeg.ts reads the frame header, the EXIF orientation and the markers to EOI. */
const JPEG: ImageFormat = {
  name: "JPEG",
  mime: "image/jpeg",
  matches: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  size: jpegSize,
};

const FORMATS: readonly ImageFormat[] = [PNG, WEBP, AVIF, JPEG];

/** The header of `bytes`, or why it is not an image file this runtime reads. */
export function readImageHeader(bytes: Uint8Array): ImageHeader | string {
  const format = FORMATS.find((f) => f.matches(bytes));
  const names = FORMATS.map((f) => f.name);
  if (format === undefined) return `it is not a ${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""} file (its first bytes are not a known signature)`;
  let size: ReturnType<ImageFormat["size"]>;
  try {
    size = format.size(bytes);
  } catch (error) {
    // A field read past the end of the bytes.
    if (error instanceof RangeError) size = "ends inside its header";
    else throw error;
  }
  // A reason names at most a few fields, but keep any message short whatever a file holds.
  return typeof size === "string" ? `the ${format.name} file ${size.slice(0, 200)}` : { format: format.name, mime: format.mime, ...size };
}
