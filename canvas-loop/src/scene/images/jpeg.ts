// A JPEG file's size from its markers, without decoding: a bounded scan from
// SOI through every segment to the first SOS, then through the entropy-coded
// data (and any later scans' segments) to EOI. Every segment length is checked
// against the file, and a scan that runs out of bytes or segments says so.
// The size is the frame header's (SOF), after the EXIF orientation: 5 to 8
// swap width and height, as both decoders draw it turned.
//
// Measured in both runtimes (HeadlessChrome 150 `createImageBitmap` and
// @napi-rs/canvas 1.1.0, 2026-11-21) on the same files, which shaped what is
// refused here:
// - Alike, so accepted: baseline and progressive Huffman coding; grey and
//   YCbCr (or Adobe RGB) files; EXIF orientations 1–8 from an EXIF segment
//   anywhere before SOS, in either byte order (exif.ts reads it); ICC profiles (sRGB,
//   Display P3, Adobe RGB, a broken one ignored); entropy data that is wrong
//   but whole (both draw the same wrong pixels); a cut file whose EOI was put
//   back (both draw the missing rows grey).
// - Different, so refused: arithmetic coding (headless decodes it, Chrome does
//   not); 12-bit samples (headless draws transparent pixels, Chrome fails);
//   a file cut before its EOI (headless draws the missing rows transparent,
//   Chrome fails); four-component (CMYK, YCCK) files: with an ICC profile the
//   two differ by up to 6 levels, and without one they are print files a
//   sketch should not need.
// - Also refused: lossless (SOF3) and hierarchical files, which are not
//   checked in every browser a figure runs in (Chrome 150 and headless decode
//   lossless alike; Safari is not checked); a deferred height (0 in the SOF,
//   given later by DNL), which no check before decoding can bound; the
//   hierarchical markers DHP and EXP; a scan header (SOS) whose component
//   count or length does not hold; and two EXIF segments, or one after the
//   image data starts, whose orientations a decoder could choose between.

import { tiffOrientation } from "./exif.js";

/** At most this many marker segments are read: a file of empty segments does not make the scan long. */
const MAX_SEGMENTS = 4096;

/** Frame header markers (SOF0–SOF15; C4 is DHT, C8 is JPG, CC is DAC) and what each one codes. */
const FRAMES: Readonly<Record<number, string>> = {
  0xc0: "baseline",
  0xc1: "extended sequential",
  0xc2: "progressive",
  0xc3: "lossless",
  0xc5: "hierarchical",
  0xc6: "hierarchical progressive",
  0xc7: "hierarchical lossless",
  0xc9: "arithmetic-coded",
  0xca: "arithmetic-coded progressive",
  0xcb: "arithmetic-coded lossless",
  0xcd: "arithmetic-coded hierarchical",
  0xce: "arithmetic-coded hierarchical progressive",
  0xcf: "arithmetic-coded hierarchical lossless",
};

/** The Huffman-coded, non-hierarchical, lossy frames both runtimes decode alike. */
const DRAWN = new Set([0xc0, 0xc1, 0xc2]);

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const APP1 = 0xe1;
/** DHP and EXP: hierarchical-mode markers, refused with the hierarchical frames. */
const HIERARCHICAL = new Set([0xde, 0xdf]);

/** A segment's payload: after its marker and two-byte length, inside the file. */
interface Segment {
  readonly marker: number;
  readonly start: number;
  readonly end: number;
}

/** What the segments before the image data say. */
interface Frame {
  marker?: number;
  width?: number;
  height?: number;
  components?: number;
  orientation: number;
  exif: number;
}

/** A marker with no length: a stuffed zero in the image data, TEM, or a restart marker (RST0–7). */
const bare = (marker: number): boolean => marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);

const ascii = (bytes: Uint8Array, a: { at: number; text: string }): boolean => [...a.text].every((c, i) => bytes[a.at + i] === c.codePointAt(0));

/**
 * The segment whose marker is at `at` (fill bytes before it skipped), or why there is none.
 * Standalone markers (a stuffed zero, TEM, RST0–7, SOI, EOI) have no length and an empty payload.
 */
function segmentAt(bytes: Uint8Array, at: number): Segment | string {
  if (bytes[at] !== 0xff) return `has byte ${bytes[at] ?? 0} at offset ${at} where a marker should be`;
  let m = at + 1;
  while (bytes[m] === 0xff) m++;
  if (m >= bytes.length) return "ends without its end marker (EOI): the file is cut short";
  const marker = bytes[m] ?? 0;
  if (bare(marker) || marker === SOI || marker === EOI) return { marker, start: m + 1, end: m + 1 };
  if (m + 3 > bytes.length) return "ends inside a segment's length: the file is cut short";
  const length = ((bytes[m + 1] ?? 0) << 8) | (bytes[m + 2] ?? 0);
  if (length < 2 || m + 1 + length > bytes.length) return `has a segment (marker ${marker.toString(16).toUpperCase()}) that runs past the end of the file`;
  return { marker, start: m + 3, end: m + 1 + length };
}

/** The frame header's size, or why it is refused. */
function readFrame(...[bytes, s, frame]: [Uint8Array, Segment, Frame]): string | undefined {
  const kind = FRAMES[s.marker] ?? "unknown";
  if (frame.marker !== undefined) return "has two frame headers (SOF)";
  if (!DRAWN.has(s.marker)) return `is ${kind} (SOF${s.marker - 0xc0}), which ${kind.startsWith("arithmetic") ? "a browser does not decode" : "not every browser decodes"}: save it as a baseline or progressive JPEG`;
  if (s.end - s.start < 6) return "has a frame header (SOF) too short for its fields";
  const [precision, components] = [bytes[s.start] ?? 0, bytes[s.start + 5] ?? 0];
  const height = ((bytes[s.start + 1] ?? 0) << 8) | (bytes[s.start + 2] ?? 0);
  const width = ((bytes[s.start + 3] ?? 0) << 8) | (bytes[s.start + 4] ?? 0);
  if (s.end - s.start !== 6 + 3 * components) return `has a frame header (SOF) of ${s.end - s.start} bytes for ${components} components`;
  if (precision !== 8) return `has ${precision}-bit samples, which a browser does not decode: save it with 8-bit samples`;
  if (height === 0) return "defers its height (0 in the frame header, given later by DNL), so its size cannot be checked before decoding";
  if (components === 4) return "is CMYK (four components), which the browser and headless runs draw differently: save it as RGB";
  if (components !== 1 && components !== 3) return `has ${components} components; a JPEG drawn here is grey (1) or colour (3)`;
  if (width === 0) return `gives a size of 0×${height}`;
  frame.marker = s.marker;
  frame.width = width;
  frame.height = height;
  frame.components = components;
  return undefined;
}

/** Why a scan header (SOS) does not hold: 1 to 4 components, at most the frame's, and a length of exactly their fields. */
function scanHeaderProblem(...[bytes, s, frame]: [Uint8Array, Segment, Frame]): string | undefined {
  const count = s.end > s.start ? (bytes[s.start] ?? 0) : 0;
  if (count < 1 || count > 4 || count > (frame.components ?? 0)) return `has a scan header (SOS) for ${count} components in a frame of ${frame.components ?? 0}`;
  if (s.end - s.start !== 4 + 2 * count) return `has a scan header (SOS) of ${s.end - s.start} bytes for ${count} components`;
  return undefined;
}

/** A marker refused wherever it is: a hierarchical-mode one (DHP, EXP). */
const refusedMarker = (marker: number): string | undefined => (HIERARCHICAL.has(marker) ? `has a hierarchical-mode marker (${marker.toString(16).toUpperCase()}), which not every browser decodes` : undefined);

/** An APP1 segment that holds EXIF. */
const isExif = (...[bytes, s]: [Uint8Array, Segment]): boolean => s.marker === APP1 && s.end - s.start >= 6 && ascii(bytes, { at: s.start, text: "Exif\0\0" });

/** After the first SOS: through the entropy-coded data and any later scans' segments, to EOI. */
function scanToEnd(...[bytes, from, frame]: [Uint8Array, number, Frame & { segments: number }]): string | undefined {
  let at = from;
  for (let n = frame.segments; ; ) {
    const ff = bytes.indexOf(0xff, at);
    if (ff === -1) return "ends without its end marker (EOI): the file is cut short";
    const s = segmentAt(bytes, ff);
    if (typeof s === "string") return s;
    // A stuffed 0xFF in the data (FF 00) or a restart marker: the data goes on.
    if (bare(s.marker)) {
      at = s.end;
      continue;
    }
    if (s.marker === EOI) return undefined;
    if (s.marker === SOI || FRAMES[s.marker] !== undefined) return "has a second image or frame header after its image data";
    if (isExif(bytes, s)) return "has an EXIF segment after its image data starts";
    const problem = refusedMarker(s.marker) ?? (s.marker === SOS ? scanHeaderProblem(bytes, s, frame) : undefined);
    if (problem !== undefined) return problem;
    if (++n > MAX_SEGMENTS) return `has more than ${MAX_SEGMENTS} segments`;
    at = s.end;
  }
}

/** A JPEG's size after its EXIF orientation, or why it is not drawn (a phrase following "the JPEG file"). */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | string {
  const frame: Frame = { orientation: 1, exif: 0 };
  let at = 2;
  for (let n = 0; ; n++) {
    if (n > MAX_SEGMENTS) return `has more than ${MAX_SEGMENTS} segments before its image data`;
    if (at >= bytes.length) return "ends before its image data (SOS)";
    const s = segmentAt(bytes, at);
    if (typeof s === "string") return s;
    if (s.marker === EOI) return "ends (EOI) before its image data (SOS)";
    if (s.marker === SOI) return "has a second start marker (SOI)";
    if (bare(s.marker)) return `has a stray marker ${s.marker.toString(16).toUpperCase()} before its image data`;
    const refused = refusedMarker(s.marker);
    if (refused !== undefined) return refused;
    if (FRAMES[s.marker] !== undefined) {
      const problem = readFrame(bytes, s, frame);
      if (problem !== undefined) return problem;
    } else if (isExif(bytes, s)) {
      if (++frame.exif > 1) return "has two EXIF segments, so its orientation is not certain";
      const orientation = tiffOrientation(bytes, { start: s.start + 6, end: s.end });
      if (typeof orientation === "string") return orientation;
      frame.orientation = orientation;
    } else if (s.marker === SOS) {
      if (frame.width === undefined || frame.height === undefined) return "has image data (SOS) before its frame header (SOF)";
      const problem = scanHeaderProblem(bytes, s, frame) ?? scanToEnd(bytes, s.end, { ...frame, segments: n });
      if (problem !== undefined) return problem;
      const turned = frame.orientation >= 5;
      return { width: turned ? frame.height : frame.width, height: turned ? frame.width : frame.height };
    }
    at = s.end;
  }
}
