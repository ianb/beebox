// The browser's image decoder (docs/draw-images.md): a PNG's stream is checked
// first (png-check.ts, with DecompressionStream), then `createImageBitmap`
// decodes with the orientation from the file, straight alpha and the
// browser's colour conversion; the bitmap's size is checked against the
// header before anything is allocated to read it back, and it is read back
// through an sRGB `OffscreenCanvas` as straight-alpha sRGB RGBA. The bitmap
// closes whether the read succeeds or not, and unread when the figure was torn
// down while it decoded.
import { DecodedSizeError, pngStreamProblem } from "../../scene/images/preload.js";
import type { DecodedPixels, ImageDecoder, Inflate } from "../../scene/images/preload.js";

/** zlib through DecompressionStream, cancelled once the output passes `cap`. */
const inflateBrowser: Inflate = async (data, cap) => {
  const reader = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const out = new Uint8Array(cap + 1);
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out.subarray(0, total);
    out.set(value.subarray(0, cap + 1 - total), total);
    total = Math.min(cap + 1, total + value.length);
    if (total > cap) {
      await reader.cancel();
      return out;
    }
  }
};

export const decodeInBrowser: ImageDecoder = async (bytes, { header, stopped }): Promise<DecodedPixels | undefined> => {
  const problem = header.format === "PNG" ? await pngStreamProblem(bytes, inflateBrowser) : undefined;
  if (problem !== undefined) throw new CorruptImageError(problem);
  // Torn down while the stream was checked: decode nothing.
  if (stopped()) return undefined;
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: header.mime }), { imageOrientation: "from-image", premultiplyAlpha: "none", colorSpaceConversion: "default" });
  try {
    if (stopped()) return undefined;
    const { width, height } = bitmap;
    if (width !== header.width || height !== header.height) throw new DecodedSizeError({ header, width, height });
    const ctx = new OffscreenCanvas(width, height).getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
    if (ctx === null) throw new ImageReadError();
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, width, height, { colorSpace: "srgb" }).data;
    return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  } finally {
    bitmap.close();
  }
};

/** The browser gave no 2D context to read a decoded image back through. */
class ImageReadError extends Error {
  name = "ImageReadError";
  constructor() {
    super("the browser gave no OffscreenCanvas 2D context to read the image back");
  }
}

/** A PNG whose chunks or image data do not hold. */
class CorruptImageError extends Error {
  name = "CorruptImageError";
  constructor(problem: string) {
    super(`the file ${problem}`);
  }
}
