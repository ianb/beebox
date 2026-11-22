// The EXIF orientation in a TIFF block (a JPEG's APP1, a PNG's eXIf, a
// WebP's EXIF chunk), read with every field inside the block. Measured in
// both runtimes (HeadlessChrome 150, @napi-rs/canvas 1.1.0, 2026-11-21) on
// JPEG: the first IFD0 Orientation that is a SHORT of 1–8 wins, an invalid one
// is skipped, an Orientation in the Exif sub-IFD applies when IFD0 has none,
// and IFD1 (the thumbnail's) is ignored. So that no reader can choose between
// two, a block with more than one Orientation in IFD0, or one in the Exif
// sub-IFD, is refused; a single invalid one is none (1), as both take it.

/** At most this many entries are read in one IFD. */
const MAX_ENTRIES = 4096;

const ORIENTATION = 0x01_12;
const EXIF_IFD = 0x87_69;

/** The orientation the TIFF block in `[start, end)` gives (1 when none), or why it is refused. */
export function tiffOrientation(...[bytes, range]: [Uint8Array, { start: number; end: number }]): number | string {
  const tiff = range.start;
  const inside = (offset: number, size: number): boolean => offset >= 0 && tiff + offset + size <= range.end;
  if (!inside(0, 8)) return 1;
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
  if (!little && !(bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d)) return 1;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (d.getUint16(tiff + 2, little) !== 42) return 1;
  /** The entries of the IFD at `offset` that are inside the block: [tag, type, count, value offset]. */
  const entries = (offset: number): [number, number, number, number][] => {
    if (!inside(offset, 2)) return [];
    const count = Math.min(d.getUint16(tiff + offset, little), MAX_ENTRIES);
    const out: [number, number, number, number][] = [];
    for (let i = 0; i < count && inside(offset + 2 + i * 12, 12); i++) {
      const e = tiff + offset + 2 + i * 12;
      out.push([d.getUint16(e, little), d.getUint16(e + 2, little), d.getUint32(e + 4, little), e + 8]);
    }
    return out;
  };
  const ifd0 = entries(d.getUint32(tiff + 4, little));
  const sub = ifd0.find(([tag, type]) => tag === EXIF_IFD && type === 4);
  if (sub !== undefined && entries(d.getUint32(sub[3], little)).some(([tag]) => tag === ORIENTATION)) return "has an EXIF orientation in its Exif sub-IFD, which a decoder may read or not";
  const orientations = ifd0.filter(([tag]) => tag === ORIENTATION);
  if (orientations.length > 1) return "has more than one EXIF orientation, which decoders could choose between";
  const [entry] = orientations;
  if (entry === undefined || entry[1] !== 3 || entry[2] !== 1) return 1;
  const value = d.getUint16(entry[3], little);
  return value >= 1 && value <= 8 ? value : 1;
}

/** Why a PNG or WebP's EXIF orientation is refused (any but 1: one runtime turns the image, the other does not), or undefined. */
export function unturnedProblem(...[bytes, range]: [Uint8Array, { start: number; end: number }]): string | undefined {
  // A WebP's EXIF chunk may begin with JPEG's "Exif\0\0".
  const start = [0x45, 0x78, 0x69, 0x66, 0, 0].every((b, i) => bytes[range.start + i] === b) ? range.start + 6 : range.start;
  const orientation = tiffOrientation(bytes, { start, end: range.end });
  if (typeof orientation === "string") return orientation;
  return orientation === 1 ? undefined : `has EXIF orientation ${orientation}, which the browser and headless runs apply differently: turn the pixels themselves and save it without the orientation`;
}
