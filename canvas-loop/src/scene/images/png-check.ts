// A PNG's stream, checked before either runtime decodes it, so both refuse a
// corrupt file alike: Skia (headless) draws transparent pixels for image data
// that does not inflate, where a browser may draw part of it. Every chunk's
// length and CRC must hold up to IEND, the IDAT data must inflate (zlib) to
// exactly the bytes the IHDR's size, depth, colour type and interlacing need
// (the runtime's inflater stops just past that many), and every scanline,
// in every Adam7 pass, must start with a filter type PNG defines (0–4).

/** Inflate zlib `data`, stopping once the output passes `cap` bytes; resolves to what it produced, rejects on a corrupt or truncated stream. */
export type Inflate = (data: Uint8Array, cap: number) => Promise<Uint8Array>;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) === 1 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xff_ff_ff_ff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xff_ff_ff_ff) >>> 0;
}

/** Samples per pixel for each PNG colour type. */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Adam7: each pass's first column and row, and its column and row steps. */
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

/** The filtered image data's rows: per pass (one when not interlaced), how many and each one's length with its filter byte. */
function rowLayout(ihdr: DataView): { rows: number; length: number }[] | string {
  const [width, height, depth, colour, interlace] = [ihdr.getUint32(16), ihdr.getUint32(20), ihdr.getUint8(24), ihdr.getUint8(25), ihdr.getUint8(28)];
  const channels = CHANNELS[colour];
  if (channels === undefined || ![1, 2, 4, 8, 16].includes(depth)) return `has colour type ${colour} at bit depth ${depth}, which PNG does not define`;
  const pass = (w: number, h: number): { rows: number; length: number } => (w === 0 || h === 0 ? { rows: 0, length: 0 } : { rows: h, length: 1 + Math.ceil((w * channels * depth) / 8) });
  if (interlace === 0) return [pass(width, height)];
  return ADAM7.map(([x0, y0, dx, dy]) => pass(Math.ceil(Math.max(0, width - x0) / dx), Math.ceil(Math.max(0, height - y0) / dy)));
}

/** Why the PNG's stream is corrupt, or undefined when its chunks and image data hold. Its header (signature, IHDR) was read already. */
export async function pngStreamProblem(bytes: Uint8Array, inflate: Inflate): Promise<string | undefined> {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const idat: Uint8Array[] = [];
  let at = 8;
  for (;;) {
    if (at + 12 > bytes.length) return "ends before its IEND chunk";
    const length = d.getUint32(at);
    if (length > bytes.length - at - 12) return "has a chunk that runs past its end";
    const type = String.fromCodePoint(...bytes.subarray(at + 4, at + 8));
    if (crc32(bytes.subarray(at + 4, at + 8 + length)) !== d.getUint32(at + 8 + length)) return `has a ${type.replaceAll(/[^A-Za-z]/gu, "?")} chunk whose CRC does not match`;
    if (type === "IDAT") idat.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
    if (type === "IEND") break;
  }
  if (idat.length === 0) return "has no image data (IDAT)";
  const layout = rowLayout(d);
  if (typeof layout === "string") return layout;
  const need = layout.reduce((n, p) => n + p.rows * p.length, 0);
  const data = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  idat.reduce((offset, c) => (data.set(c, offset), offset + c.length), 0);
  let raw: Uint8Array;
  try {
    raw = await inflate(data, need);
  } catch (error) {
    return `has image data that does not inflate (${error instanceof Error ? error.message.slice(0, 120) : "corrupt"})`;
  }
  if (raw.length !== need) return `has image data that inflates to ${raw.length} bytes, not the ${need} its size needs`;
  let offset = 0;
  for (const p of layout) {
    for (let row = 0; row < p.rows; row++, offset += p.length) {
      if ((raw[offset] ?? 0) > 4) return `has a scanline with filter type ${raw[offset] ?? 0}, which PNG does not define`;
    }
  }
  return undefined;
}
