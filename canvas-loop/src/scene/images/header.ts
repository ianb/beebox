// An image file's format and size, read from its header without decoding it,
// so the limits apply before any decoder runs. Each format is one entry in
// `FORMATS`: its signature, its MIME type, and how to read its size (PNG: the
// IHDR chunk). JPEG joins as a second entry that scans its markers to the SOF.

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
  readonly signature: readonly number[];
  /** The width and height the header gives, or why it does not parse. */
  readonly size: (bytes: Uint8Array) => { width: number; height: number } | string;
}

const u32 = (bytes: Uint8Array, at: number): number => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(at);

/** PNG: the 8-byte signature, then IHDR first, 13 bytes long, holding width and height (each 1..2^31-1). */
const PNG: ImageFormat = {
  name: "PNG",
  mime: "image/png",
  signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  size: (bytes) => {
    if (bytes.length < 33) return "the file ends inside its header";
    const type = String.fromCodePoint(...bytes.subarray(12, 16));
    if (u32(bytes, 8) !== 13 || type !== "IHDR") return "its first chunk is not a 13-byte IHDR";
    const [width, height] = [u32(bytes, 16), u32(bytes, 20)];
    if (width === 0 || height === 0 || width > 0x7f_ff_ff_ff || height > 0x7f_ff_ff_ff) return `its header gives a size of ${width}×${height}`;
    return { width, height };
  },
};

const FORMATS: readonly ImageFormat[] = [PNG];

/** The header of `bytes`, or why it is not an image file this runtime reads. */
export function readImageHeader(bytes: Uint8Array): ImageHeader | string {
  const format = FORMATS.find((f) => f.signature.every((b, i) => bytes[i] === b));
  if (format === undefined) return `it is not a ${FORMATS.map((f) => f.name).join(" or ")} file (its first bytes are not a known signature)`;
  const size = format.size(bytes);
  return typeof size === "string" ? `the ${format.name} header does not parse: ${size}` : { format: format.name, mime: format.mime, ...size };
}
