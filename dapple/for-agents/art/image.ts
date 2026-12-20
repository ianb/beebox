import Sharp from "sharp";
import type { Pixels } from "./cutout.ts";

export async function readImage(file: string): Promise<Pixels> {
  const { data, info } = await Sharp(file)
    .rotate()
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}
export async function writeImage(file: string, image: Pixels): Promise<void> {
  const { width, height, data } = image;
  await Sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(file);
}
