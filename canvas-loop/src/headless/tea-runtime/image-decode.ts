// The headless image decoder (TEA.md, "Images"): @napi-rs/canvas decodes the
// file, and drawing it to an sRGB canvas converts a profiled image to sRGB;
// the canvas is read back as straight-alpha RGBA.
import { Canvas, Image } from "@napi-rs/canvas";
import type { DecodedPixels, ImageDecoder } from "../../scene/images/preload.js";

export const decodeHeadless: ImageDecoder = async (bytes): Promise<DecodedPixels> => {
  const image = new Image();
  image.src = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  await image.decode();
  const { width, height } = image;
  const ctx = new Canvas(width, height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data } = ctx.getImageData(0, 0, width, height);
  return { width, height, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
};
