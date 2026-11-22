// JPEG fixtures' pixels and segments, written here so no EXIF tool is needed:
// EXIF TIFF blocks (an orientation in IFD0, the Exif sub-IFD or IFD1), an
// EXIF APP1 and an ICC APP2 segment, a way to put segments right after a
// JPEG's SOI, and an extended WebP carrying EXIF (PNG's eXIf: png-write.ts). The encoders on PATH
// (magick, jpegtran) make the committed files (make-fixtures.ts); the tests
// add the segments to them.

type Rgb = readonly [number, number, number];
type Corner = "tl" | "tr" | "bl" | "br";

/** The orientation fixture's corner colours: red and green on top, blue and yellow below, grey between. */
export const QUAD_CORNERS: { readonly [corner in Corner]: Rgb } = { tl: [220, 30, 30], tr: [30, 180, 60], bl: [30, 60, 220], br: [230, 200, 40] };

/** The orientation fixture's pixels, 24×16: six 8×8 blocks (so a JPEG keeps each colour), the corner colours with grey between. */
export const QUAD = {
  width: 24,
  height: 16,
  rgba: Uint8Array.from(
    Array.from({ length: 24 * 16 }, (_, i) => {
      const [x, y] = [i % 24, Math.floor(i / 24)];
      const row = y < 8 ? [QUAD_CORNERS.tl, [128, 128, 128], QUAD_CORNERS.tr] : [QUAD_CORNERS.bl, [128, 128, 128], QUAD_CORNERS.br];
      return [...(row[Math.floor(x / 8)] ?? [0, 0, 0]), 255];
    }).flat(),
  ),
};

/**
 * Where each corner of the stored JPEG is drawn under each EXIF orientation: the drawn top-left,
 * top-right, bottom-left and bottom-right corners, by the stored corner they show. 5–8 swap the sides.
 */
export const ORIENTED: Readonly<Record<number, readonly [Corner, Corner, Corner, Corner]>> = {
  1: ["tl", "tr", "bl", "br"],
  2: ["tr", "tl", "br", "bl"],
  3: ["br", "bl", "tr", "tl"],
  4: ["bl", "br", "tl", "tr"],
  5: ["tl", "bl", "tr", "br"],
  6: ["bl", "tl", "br", "tr"],
  7: ["br", "tr", "bl", "tl"],
  8: ["tr", "br", "tl", "bl"],
};

/**
 * The AVIF transform fixtures (quad-<transform>.avif, QUAD with `irot` and `imir` properties): the drawn
 * corners by the stored corner they show, as `ORIENTED`. `irot` turns anticlockwise by quarters, then `imir`
 * mirrors top-to-bottom (0) or left-to-right (1); an odd `irot` swaps the sides.
 */
export const AVIF_TURNS: Readonly<Record<string, readonly [Corner, Corner, Corner, Corner]>> = {
  irot1: ["tr", "br", "tl", "bl"],
  irot2: ["br", "bl", "tr", "tl"],
  irot3: ["bl", "tl", "br", "tr"],
  imir0: ["bl", "br", "tl", "tr"],
  imir1: ["tr", "tl", "br", "bl"],
  "irot1-imir0": ["tl", "bl", "tr", "br"],
  "irot1-imir1": ["br", "tr", "bl", "tl"],
};

/** A marker segment: `FF <marker>`, a two-byte length counting itself, the payload. */
function segment(...[marker, payload]: [number, Uint8Array]): Buffer {
  if (payload.length + 2 > 0xff_ff) throw new RangeError(`a JPEG segment holds at most 65533 bytes, not ${payload.length}`);
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

/** A TIFF IFD entry with a SHORT (type 3) or LONG (type 4) value held in the entry itself. */
export type IfdEntry = readonly [tag: number, type: 3 | 4, value: number];

/** The Orientation entry (tag 0x0112, SHORT). */
export const orientationEntry = (orientation: number): IfdEntry => [0x01_12, 3, orientation];

/**
 * An EXIF TIFF block, big-endian: IFD0's entries, then (when given) an Exif sub-IFD that IFD0 points
 * to (tag 0x8769) and a next IFD (IFD1, the thumbnail's), each holding its own entries.
 */
export function exifTiff(a: { ifd0: readonly IfdEntry[]; exif?: readonly IfdEntry[]; ifd1?: readonly IfdEntry[] }): Buffer {
  const size = (entries: number): number => 2 + entries * 12 + 4;
  const ifd0 = [...a.ifd0, ...(a.exif === undefined ? [] : [[0x87_69, 4, 0] as const])];
  const exifAt = 8 + size(ifd0.length);
  const ifd1At = exifAt + (a.exif === undefined ? 0 : size(a.exif.length));
  const out = Buffer.alloc(ifd1At + (a.ifd1 === undefined ? 0 : size(a.ifd1.length)));
  out.write("MM", 0, "latin1");
  out.writeUInt16BE(42, 2);
  out.writeUInt32BE(8, 4);
  const write = (...[at, entries, next]: [number, readonly IfdEntry[], number]): void => {
    out.writeUInt16BE(entries.length, at);
    for (const [i, [tag, type, value]] of entries.entries()) {
      const e = at + 2 + i * 12;
      out.writeUInt16BE(tag, e);
      out.writeUInt16BE(type, e + 2);
      out.writeUInt32BE(1, e + 4);
      // A SHORT sits left-aligned in the four value bytes; the sub-IFD pointer is the sub-IFD's offset.
      if (tag === 0x87_69) out.writeUInt32BE(exifAt, e + 8);
      else if (type === 3) out.writeUInt16BE(value, e + 8);
      else out.writeUInt32BE(value, e + 8);
    }
    out.writeUInt32BE(next, at + 2 + entries.length * 12);
  };
  write(8, ifd0, a.ifd1 === undefined ? 0 : ifd1At);
  if (a.exif !== undefined) write(exifAt, a.exif, 0);
  if (a.ifd1 !== undefined) write(ifd1At, a.ifd1, 0);
  return out;
}

/** An APP1 `Exif` segment holding `tiff`. */
export const exifSegment = (tiff: Uint8Array): Buffer => segment(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]));

/** An APP1 `Exif` segment whose IFD0 holds one entry: Orientation = `orientation`. */
export const exifOrientation = (orientation: number): Buffer => exifSegment(exifTiff({ ifd0: [orientationEntry(orientation)] }));

/** An ICC profile as APP2 `ICC_PROFILE` segments (one, for the small profiles made here). */
export function iccSegment(profile: Uint8Array): Buffer {
  return segment(0xe2, Buffer.concat([Buffer.from("ICC_PROFILE\0", "latin1"), Buffer.from([1, 1]), profile]));
}

/** `jpeg` with `segments` placed right after its SOI. */
export function withSegments(...[jpeg, segments]: [Uint8Array, readonly Uint8Array[]]): Buffer {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG: no SOI");
  return Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);
}

/** A simple (VP8L or VP8) WebP of `width × height` rewritten as an extended one (VP8X) that carries `exif` in an EXIF chunk. */
export function withWebpExif(...[webp, a]: [Uint8Array, { width: number; height: number; exif: Uint8Array }]): Buffer {
  const bytes = Buffer.from(webp);
  const image = bytes.subarray(12, 20 + bytes.readUInt32LE(16) + (bytes.readUInt32LE(16) % 2));
  const vp8x = Buffer.alloc(18);
  vp8x.write("VP8X", 0, "latin1");
  vp8x.writeUInt32LE(10, 4);
  // Flags: EXIF (0x08); then the canvas's width − 1 and height − 1, three bytes each.
  vp8x[8] = 0x08;
  vp8x.writeUIntLE(a.width - 1, 12, 3);
  vp8x.writeUIntLE(a.height - 1, 15, 3);
  const head = Buffer.alloc(8);
  head.write("EXIF", 0, "latin1");
  head.writeUInt32LE(a.exif.length, 4);
  const exif = Buffer.concat([head, a.exif, Buffer.alloc(a.exif.length % 2)]);
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), vp8x, image, exif]);
  const riff = Buffer.alloc(8);
  riff.write("RIFF", 0, "latin1");
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}
