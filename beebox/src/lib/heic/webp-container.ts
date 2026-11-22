/**
 * Add ICC, EXIF and XMP chunks to a WebP that sharp encoded from raw pixels.
 *
 * sharp writes EXIF only from per-tag string values, which loses MakerNotes and
 * does not round-trip every rational. A WebP carries metadata as whole chunks
 * in its RIFF container, so the source's blocks can go in byte for byte. Layout
 * per https://developers.google.com/speed/webp/docs/riff_container: `VP8X`
 * first, then `ICCP`, the image chunks, `EXIF`, `XMP `.
 */

const IMAGE_CHUNKS: ReadonlySet<string> = new Set(["ALPH", "VP8 ", "VP8L"]);

/** `VP8X` flag bits. */
const FLAG = { icc: 0x20, alpha: 0x10, exif: 0x08, xmp: 0x04 } as const;

interface Chunk {
  fourcc: string;
  data: Uint8Array;
}

const CONTAINER_PROBLEMS = {
  header: "no RIFF/WEBP header",
  truncated: "a chunk is truncated",
  animated: "it is animated",
  noImage: "it has no image chunk",
} as const;

class WebpContainerError extends Error {
  readonly problem: keyof typeof CONTAINER_PROBLEMS;
  constructor({ problem }: { problem: keyof typeof CONTAINER_PROBLEMS }) {
    super(`Not a WebP sharp could have written: ${CONTAINER_PROBLEMS[problem]}`);
    this.name = "WebpContainerError";
    this.problem = problem;
  }
}

function readChunks(webp: Buffer): Chunk[] {
  if (webp.length < 12 || webp.toString("latin1", 0, 4) !== "RIFF" || webp.toString("latin1", 8, 12) !== "WEBP") {
    throw new WebpContainerError({ problem: "header" });
  }
  const chunks: Chunk[] = [];
  let at = 12;
  while (at + 8 <= webp.length) {
    const fourcc = webp.toString("latin1", at, at + 4);
    const size = webp.readUInt32LE(at + 4);
    const data = webp.subarray(at + 8, at + 8 + size);
    if (data.length !== size) throw new WebpContainerError({ problem: "truncated" });
    chunks.push({ fourcc, data });
    at += 8 + size + (size % 2);
  }
  return chunks;
}

function chunkBytes({ fourcc, data }: Chunk): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, "latin1");
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, Buffer.alloc(data.length % 2)]);
}

export interface WebpMetadata {
  width: number;
  height: number;
  icc?: Uint8Array;
  /** A raw TIFF-header EXIF block, without the JPEG `Exif\0\0` prefix. */
  exif?: Uint8Array;
  xmp?: Uint8Array;
}

/** Rebuild `webp` (a still image) as an extended WebP carrying `metadata`'s blocks. */
export function withWebpMetadata(webp: Buffer, metadata: WebpMetadata): Buffer {
  const chunks = readChunks(webp);
  if (chunks.some((c) => c.fourcc === "ANIM")) throw new WebpContainerError({ problem: "animated" });
  const image = chunks.filter((c) => IMAGE_CHUNKS.has(c.fourcc));
  if (!image.some((c) => c.fourcc === "VP8 " || c.fourcc === "VP8L")) throw new WebpContainerError({ problem: "noImage" });

  let flags = 0;
  if (metadata.icc !== undefined) flags |= FLAG.icc;
  if (image.some((c) => c.fourcc === "ALPH")) flags |= FLAG.alpha;
  if (metadata.exif !== undefined) flags |= FLAG.exif;
  if (metadata.xmp !== undefined) flags |= FLAG.xmp;
  const vp8x = Buffer.alloc(10);
  vp8x[0] = flags;
  vp8x.writeUIntLE(metadata.width - 1, 4, 3);
  vp8x.writeUIntLE(metadata.height - 1, 7, 3);

  const out: Chunk[] = [{ fourcc: "VP8X", data: vp8x }];
  if (metadata.icc !== undefined) out.push({ fourcc: "ICCP", data: metadata.icc });
  out.push(...image);
  if (metadata.exif !== undefined) out.push({ fourcc: "EXIF", data: metadata.exif });
  if (metadata.xmp !== undefined) out.push({ fourcc: "XMP ", data: metadata.xmp });

  const body = Buffer.concat(out.map(chunkBytes));
  const riff = Buffer.alloc(12);
  riff.write("RIFF", 0, "latin1");
  riff.writeUInt32LE(body.length + 4, 4);
  riff.write("WEBP", 8, "latin1");
  return Buffer.concat([riff, body]);
}

/** The `EXIF` chunk of a WebP, or null. For tests and verification. */
export function webpExifChunk(webp: Buffer): Uint8Array | null {
  return readChunks(webp).find((c) => c.fourcc === "EXIF")?.data ?? null;
}
