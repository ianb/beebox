// JPEG fixtures' pixels and segments, written here so no EXIF tool is needed:
// an EXIF APP1 segment holding only an orientation tag, an ICC APP2 segment,
// and a way to put segments right after a JPEG's SOI. The encoders on PATH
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

/** A marker segment: `FF <marker>`, a two-byte length counting itself, the payload. */
function segment(...[marker, payload]: [number, Uint8Array]): Buffer {
  if (payload.length + 2 > 0xff_ff) throw new RangeError(`a JPEG segment holds at most 65533 bytes, not ${payload.length}`);
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

/** An APP1 `Exif` segment whose IFD0 holds one entry, Orientation (0x0112) = `orientation`, big-endian TIFF. */
export function exifOrientation(orientation: number): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  // Tag, type SHORT (3), count 1, the value left-aligned in its four bytes.
  tiff.writeUInt16BE(0x01_12, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);
  // No next IFD.
  tiff.writeUInt32BE(0, 22);
  return segment(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]));
}

/** An ICC profile as APP2 `ICC_PROFILE` segments (one, for the small profiles made here). */
export function iccSegment(profile: Uint8Array): Buffer {
  return segment(0xe2, Buffer.concat([Buffer.from("ICC_PROFILE\0", "latin1"), Buffer.from([1, 1]), profile]));
}

/** `jpeg` with `segments` placed right after its SOI. */
export function withSegments(...[jpeg, segments]: [Uint8Array, readonly Uint8Array[]]): Buffer {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG: no SOI");
  return Buffer.concat([jpeg.subarray(0, 2), ...segments, jpeg.subarray(2)]);
}
