// The headless image decoder (docs/draw-images.md): a PNG's stream is checked
// first (png-check.ts, with node:zlib), then @napi-rs/canvas decodes the file,
// its size is checked against the header before anything is allocated to read
// it back, and drawing it to an sRGB canvas converts a profiled image to sRGB;
// the canvas is read back as straight-alpha RGBA. An animated file gives its
// default image (napi-rs decodes the first frame, as a browser does); a JPEG
// is drawn turned by its EXIF orientation, as a browser draws it.
import { inflateSync } from "node:zlib";
import { Canvas, Image } from "@napi-rs/canvas";
import { DecodedSizeError, pngStreamProblem } from "../../scene/images/preload.js";
import type { DecodedPixels, ImageDecoder, Inflate } from "../../scene/images/preload.js";

/** zlib, stopping one byte past `cap` so an over-long stream is known without inflating all of it. */
const inflateNode: Inflate = async (data, cap) => {
  try {
    return new Uint8Array(inflateSync(data, { maxOutputLength: cap + 1 }));
  } catch (error) {
    // Past the cap: report a length over it, as the browser's inflater does.
    if (error instanceof RangeError) return new Uint8Array(cap + 1);
    throw error;
  }
};

/** A PNG whose chunks or image data do not hold. */
class CorruptPngError extends Error {
  name = "CorruptPngError";
  constructor(problem: string) {
    super(`the file ${problem}`);
  }
}

export const decodeHeadless: ImageDecoder = async (bytes, { header }): Promise<DecodedPixels> => {
  const problem = header.format === "PNG" ? await pngStreamProblem(bytes, inflateNode) : undefined;
  if (problem !== undefined) throw new CorruptPngError(problem);
  const image = new Image();
  image.src = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  await image.decode();
  const { width, height } = image;
  if (width !== header.width || height !== header.height) throw new DecodedSizeError({ header, width, height });
  const ctx = new Canvas(width, height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
};
