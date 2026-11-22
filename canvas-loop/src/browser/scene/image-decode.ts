// The browser's image decoder (TEA.md, "Images"): `createImageBitmap` with
// the orientation from the file, straight alpha and the browser's colour
// conversion, read back through an sRGB `OffscreenCanvas` as straight-alpha
// sRGB RGBA. The bitmap closes whether the read succeeds or not.
import type { DecodedPixels, ImageDecoder } from "../../scene/images/preload.js";

export const decodeInBrowser: ImageDecoder = async (bytes, header): Promise<DecodedPixels> => {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: header.mime }), { imageOrientation: "from-image", premultiplyAlpha: "none", colorSpaceConversion: "default" });
  try {
    const { width, height } = bitmap;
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
