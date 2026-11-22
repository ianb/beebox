import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import { readImageHeader } from "../../../src/scene/images/header.js";
import { IMAGE_LIMITS, preloadImages, readImagesExport } from "../../../src/scene/images/preload.js";
import type { DecodedPixels, ImageDecoder } from "../../../src/scene/images/preload.js";
import { writePng } from "../../images/png-write.js";

/** A PNG's signature and IHDR only: enough for its header, nothing to decode. */
function headerOnly(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(writePng({ width: 1, height: 1, rgba: new Uint8Array(4) }).subarray(0, 33));
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

/** A decoder that gives `width × height` of one colour, and counts its calls. */
function solid(calls: { n: number }): ImageDecoder {
  return async (_bytes, header): Promise<DecodedPixels> => {
    calls.n++;
    return { width: header.width, height: header.height, data: new Uint8Array(header.width * header.height * 4).fill(200) };
  };
}

const rejected = async (p: Promise<unknown>, pattern: RegExp): Promise<void> => {
  await assert.rejects(p, (e: unknown) => e instanceof SketchUsageError && pattern.test(e.message));
};

test("a PNG header gives its format and size; other bytes say why they are not read", () => {
  assert.deepEqual(readImageHeader(headerOnly(300, 20)), { format: "PNG", mime: "image/png", width: 300, height: 20 });
  assert.match(String(readImageHeader(new Uint8Array([1, 2, 3]))), /not a PNG, WebP or AVIF file/);
  assert.match(String(readImageHeader(headerOnly(3, 3).subarray(0, 20))), /the PNG file ends inside its header/);
  assert.match(String(readImageHeader(headerOnly(0, 3))), /size of 0×3/);
});

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../fixtures/images/${name}`, import.meta.url)));

test("WebP headers (lossless, extended, animated) and AVIF headers (still, sequence) give their size; a cut one does not parse", () => {
  const sizes = ["display-p3.webp", "animated.webp", "display-p3.avif", "animated.avif"].map((n) => readImageHeader(fixture(n)));
  assert.deepEqual(sizes, [
    { format: "WebP", mime: "image/webp", width: 4, height: 2 },
    { format: "WebP", mime: "image/webp", width: 16, height: 16 },
    { format: "AVIF", mime: "image/avif", width: 32, height: 16 },
    { format: "AVIF", mime: "image/avif", width: 16, height: 16 },
  ]);
  // VP8L: the 0x2f signature, then width−1 and height−1 in 14 bits each.
  const vp8l = Uint8Array.from([...new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8L\0\0\0\0"), 0x2f, 0x07, 0x40, 0x01, 0x00, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(readImageHeader(vp8l), { format: "WebP", mime: "image/webp", width: 8, height: 6 });
  assert.match(String(readImageHeader(fixture("display-p3.avif").subarray(0, 60))), /the AVIF file (has a box that runs past its end|ends inside)/);
  assert.match(String(readImageHeader(fixture("hdr-pq.avif"))), /the AVIF file has transfer 16 \(HDR\)/);
});

test("the images export must be a plain object of names to Uint8Arrays", () => {
  assert.deepEqual(readImagesExport(undefined), { images: undefined });
  const bytes = new Uint8Array(1);
  assert.deepEqual(readImagesExport({ a: bytes }), { images: { a: bytes } });
  for (const [raw, why] of [[[bytes], /must be an object/], [{ "": bytes }, /empty name/], [{ a: "./a.png" }, /images\.a must be .* got string/], [new Map(), /must be an object/]] as const) {
    const read = readImagesExport(raw);
    assert.ok("problem" in read && why.test(read.problem), JSON.stringify(read));
  }
});

test("preload decodes each declared image into an asset-owned pixels version", async () => {
  const calls = { n: 0 };
  const images = await preloadImages({ dot: headerOnly(3, 2), bar: headerOnly(10, 1) }, solid(calls));
  assert.equal(calls.n, 2);
  assert.deepEqual([...images.keys()], ["dot", "bar"]);
  const dot = images.get("dot");
  assert.deepEqual({ ...dot, data: dot?.data.length }, { kind: "pixels", key: "dot", width: 3, height: 2, deps: undefined, data: 24, asset: true });
  assert.equal((await preloadImages(undefined, solid(calls))).size, 0);
});

test("preload refuses the limits before decoding anything, naming the image", async () => {
  const calls = { n: 0 };
  await rejected(preloadImages({ big: new Uint8Array(IMAGE_LIMITS.totalBytes + 1) }, solid(calls)), /4\.0 MB in all, over the 4\.0 MB/);
  await rejected(preloadImages({ wide: headerOnly(IMAGE_LIMITS.side + 1, 4) }, solid(calls)), /image "wide" is 2049×4 px, over the 2048 px a side/);
  await rejected(preloadImages({ a: headerOnly(2048, 2048), b: headerOnly(2048, 2048), c: headerOnly(1, 1) }, solid(calls)), /more than 32\.0 MiB .* image "c"/);
  await rejected(preloadImages({ junk: new Uint8Array([1, 2, 3, 4]) }, solid(calls)), /image "junk" cannot be read: it is not a PNG, WebP or AVIF file/);
  assert.equal(calls.n, 0, "no limit failure reaches a decoder");
});

test("a decode that fails or gives another size than its header is refused, naming the image, never its bytes", async () => {
  const failing: ImageDecoder = () => Promise.reject(new Error("bad IDAT"));
  await rejected(preloadImages({ photo: headerOnly(4, 4) }, failing), /image "photo": the PNG file does not decode \(bad IDAT\)/);
  const wrong: ImageDecoder = async () => ({ width: 2, height: 4, data: new Uint8Array(32) });
  await rejected(preloadImages({ photo: headerOnly(4, 4) }, wrong), /decodes to 2×4 px, but its header gives 4×4/);
});
