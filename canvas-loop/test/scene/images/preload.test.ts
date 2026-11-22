import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import { readImageHeader } from "../../../src/scene/images/header.js";
import { IMAGE_LIMITS, preloadImages, readImagesExport } from "../../../src/scene/images/preload.js";
import type { DecodedPixels, ImageDecoder } from "../../../src/scene/images/preload.js";
import { QUAD, exifOrientation, exifSegment, exifTiff, orientationEntry, withSegments, withWebpExif } from "../../images/jpeg-write.js";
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
  return async (_bytes, { header }): Promise<DecodedPixels> => {
    calls.n++;
    return { width: header.width, height: header.height, data: new Uint8Array(header.width * header.height * 4).fill(200) };
  };
}

const rejected = async (p: Promise<unknown>, pattern: RegExp): Promise<void> => {
  await assert.rejects(p, (e: unknown) => e instanceof SketchUsageError && pattern.test(e.message));
};

test("a PNG header gives its format and size; other bytes say why they are not read", () => {
  assert.deepEqual(readImageHeader(headerOnly(300, 20)), { format: "PNG", mime: "image/png", width: 300, height: 20 });
  assert.match(String(readImageHeader(new Uint8Array([1, 2, 3]))), /not a PNG, WebP, AVIF or JPEG file/);
  assert.match(String(readImageHeader(headerOnly(3, 3).subarray(0, 20))), /the PNG file ends inside its header/);
  assert.match(String(readImageHeader(headerOnly(0, 3))), /size of 0×3/);
});

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../fixtures/images/${name}`, import.meta.url)));

test("WebP headers (lossless, extended, animated) and AVIF headers (still, sequence) give their size; a cut one does not parse", () => {
  const sizes = ["display-p3.webp", "animated.webp", "display-p3.avif"].map((n) => readImageHeader(fixture(n)));
  assert.deepEqual(sizes, [
    { format: "WebP", mime: "image/webp", width: 4, height: 2 },
    { format: "WebP", mime: "image/webp", width: 16, height: 16 },
    { format: "AVIF", mime: "image/avif", width: 32, height: 16 },
  ]);
  assert.match(String(readImageHeader(fixture("animated.avif"))), /is an image sequence/);
  // VP8X: 3 bytes a side, inside the 10-byte chunk that ends the RIFF; a byte past it is not read.
  const vp8x = Uint8Array.from([...new TextEncoder().encode("RIFF\u0016\0\0\0WEBPVP8X\u000A\0\0\0"), 0, 0, 0, 0, 1, 0, 0, 2, 0, 0]);
  assert.equal(vp8x.length, 30);
  assert.deepEqual(readImageHeader(vp8x), { format: "WebP", mime: "image/webp", width: 2, height: 3 });
  assert.deepEqual(readImageHeader(Uint8Array.from([...vp8x, 0xff])), { format: "WebP", mime: "image/webp", width: 2, height: 3 });
  // An animation frame (ANMF) wider than the canvas is refused.
  const anmf = Uint8Array.from([...new TextEncoder().encode("RIFF\u002E\0\0\0WEBPVP8X\u000A\0\0\0"), 2, 0, 0, 0, 1, 0, 0, 2, 0, 0, ...new TextEncoder().encode("ANMF\u0010\0\0\0"), 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.match(String(readImageHeader(anmf)), /an animation frame \(5×1 at 0,0\) outside its 2×3 canvas/);
  // VP8L: the 0x2f signature, then width−1 and height−1 in 14 bits each; RIFF length 22, chunk length 10.
  const vp8l = Uint8Array.from([...new TextEncoder().encode("RIFF\u0016\0\0\0WEBPVP8L\u000A\0\0\0"), 0x2f, 0x07, 0x40, 0x01, 0x00, 0, 0, 0, 0, 0]);
  assert.deepEqual(readImageHeader(vp8l), { format: "WebP", mime: "image/webp", width: 8, height: 6 });
  assert.match(String(readImageHeader(fixture("display-p3.avif").subarray(0, 60))), /the AVIF file (has a box that runs past its end|ends inside)/);
  assert.match(String(readImageHeader(fixture("hdr-pq.avif"))), /the AVIF file has transfer 16 \(HDR\)/);
});

/** `bytes` with `values` written at `at`. */
const patched = (...[bytes, at, values]: [Uint8Array, number, readonly number[]]): Uint8Array => {
  const out = new Uint8Array(bytes);
  out.set(values, at);
  return out;
};

test("a JPEG header gives its size after its EXIF orientation, from a bounded scan to its frame header and EOI", () => {
  const quad = fixture("quad.jpg");
  const jpeg = (width: number, height: number): ReturnType<typeof readImageHeader> => ({ format: "JPEG", mime: "image/jpeg", width, height });
  assert.deepEqual(readImageHeader(quad), jpeg(24, 16));
  assert.deepEqual(readImageHeader(fixture("quad-progressive.jpg")), jpeg(24, 16));
  for (const o of [1, 2, 3, 4]) assert.deepEqual(readImageHeader(withSegments(quad, [exifOrientation(o)])), jpeg(24, 16), `orientation ${o}`);
  for (const o of [5, 6, 7, 8]) assert.deepEqual(readImageHeader(withSegments(quad, [exifOrientation(o)])), jpeg(16, 24), `orientation ${o}`);
  // An orientation outside 1–8 is none, as both decoders take it; a second EXIF segment is refused.
  assert.deepEqual(readImageHeader(withSegments(quad, [exifOrientation(9)])), jpeg(24, 16));
  assert.match(String(readImageHeader(withSegments(quad, [exifOrientation(6), exifOrientation(3)]))), /two EXIF segments/);
  // Bytes after EOI are not read.
  assert.deepEqual(readImageHeader(Uint8Array.from([...quad, 1, 2, 3])), jpeg(24, 16));

  const sof = Buffer.from(quad).indexOf(Buffer.from([0xff, 0xc0]));
  assert.ok(sof > 0);
  const why = (bytes: Uint8Array): string => String(readImageHeader(bytes));
  assert.match(why(patched(quad, sof + 1, [0xc9])), /the JPEG file is arithmetic-coded \(SOF9\), which a browser does not decode/);
  assert.match(why(patched(quad, sof + 1, [0xc3])), /is lossless \(SOF3\), which not every browser decodes/);
  assert.match(why(patched(quad, sof + 1, [0xc5])), /is hierarchical \(SOF5\)/);
  assert.match(why(patched(quad, sof + 4, [12])), /has 12-bit samples/);
  assert.match(why(patched(quad, sof + 5, [0, 0])), /defers its height \(0 in the frame header/);
  assert.match(why(patched(quad, sof + 7, [0, 0])), /size of 0×16/);
  assert.match(why(patched(quad, sof + 2, [0, 20, 8, 0, 16, 0, 24, 4])), /is CMYK \(four components\)/);
  assert.match(why(patched(quad, sof + 2, [0xff, 0xff])), /has a segment \(marker C0\) that runs past the end of the file/);
  // Image data (SOS) with no frame header before it: the SOF made a comment segment.
  assert.match(why(patched(quad, sof + 1, [0xfe])), /has image data \(SOS\) before its frame header \(SOF\)/);
  // Cut: before SOS, inside the data, and just the EOI.
  assert.match(why(quad.subarray(0, sof + 4)), /the file is cut short|runs past the end of the file/);
  assert.match(why(quad.subarray(0, quad.length - 2)), /ends without its end marker \(EOI\): the file is cut short/);
  assert.match(why(quad.subarray(0, 2)), /^it is not a PNG/);
  assert.match(why(quad.subarray(0, 3)), /the file is cut short/);
  assert.match(why(quad.subarray(0, sof)), /ends before its image data \(SOS\)/);
  // A stray restart marker before the image data, and a scan of more empty segments than it reads.
  assert.match(why(withSegments(quad, [Uint8Array.from([0xff, 0xd0])])), /a stray marker D0 before its image data/);
  const comments = Array.from({ length: 4097 }, () => Uint8Array.from([0xff, 0xfe, 0, 2]));
  assert.match(why(withSegments(quad, comments)), /more than 4096 segments before its image data/);
});

test("a JPEG's EXIF orientation is refused where decoders could choose between two, or find one this check does not", () => {
  const quad = fixture("quad.jpg");
  const exif = (a: Parameters<typeof exifTiff>[0]): string => String(JSON.stringify(readImageHeader(withSegments(quad, [exifSegment(exifTiff(a))]))));
  // An invalid Orientation (a LONG) before a valid one: both decoders skip the first and turn the image.
  assert.match(exif({ ifd0: [[0x01_12, 4, 6], orientationEntry(6)] }), /more than one EXIF orientation/);
  assert.match(exif({ ifd0: [orientationEntry(6), orientationEntry(3)] }), /more than one EXIF orientation/);
  // An Orientation in the Exif sub-IFD: both decoders apply it when IFD0 has none.
  assert.match(exif({ ifd0: [], exif: [orientationEntry(2)] }), /EXIF orientation in its Exif sub-IFD/);
  assert.match(exif({ ifd0: [orientationEntry(1)], exif: [orientationEntry(6)] }), /EXIF orientation in its Exif sub-IFD/);
  // Other sub-IFD entries, and an Orientation in IFD1 (the thumbnail's, which both ignore), pass.
  assert.match(exif({ ifd0: [orientationEntry(6)], exif: [[0x90_00, 4, 0x30_32_33_30]] }), /"width":16,"height":24/);
  assert.match(exif({ ifd0: [], ifd1: [orientationEntry(6)] }), /"width":24,"height":16/);
  // A single invalid Orientation is none.
  assert.match(exif({ ifd0: [[0x01_12, 4, 6]] }), /"width":24,"height":16/);
});

test("a JPEG's scan headers must hold, hierarchical markers are refused, and EXIF must come before the image data", () => {
  const quad = fixture("quad.jpg");
  const sos = Buffer.from(quad).indexOf(Buffer.from([0xff, 0xda]));
  const why = (bytes: Uint8Array): string => String(readImageHeader(bytes));
  // Components 0, more than the frame's (3), and a length that does not fit the count.
  assert.match(why(patched(quad, sos + 4, [0])), /a scan header \(SOS\) for 0 components in a frame of 3/);
  assert.match(why(patched(quad, sos + 4, [4])), /a scan header \(SOS\) for 4 components in a frame of 3/);
  assert.match(why(patched(quad, sos + 4, [2])), /a scan header \(SOS\) of 10 bytes for 2 components/);
  assert.match(why(withSegments(quad, [Uint8Array.from([0xff, 0xde, 0, 2])])), /hierarchical-mode marker \(DE\)/);
  assert.match(why(withSegments(quad, [Uint8Array.from([0xff, 0xdf, 0, 3, 0x11])])), /hierarchical-mode marker \(DF\)/);
  const eoi = quad.length - 2;
  const late = Uint8Array.from([...quad.subarray(0, eoi), ...exifOrientation(6), ...quad.subarray(eoi)]);
  assert.match(why(late), /an EXIF segment after its image data starts/);
});

test("a PNG or WebP with an EXIF orientation other than 1 is refused: one runtime turns it, the other does not", () => {
  const tiff = (o: number): Buffer => exifTiff({ ifd0: [orientationEntry(o)] });
  const png = (o: number): Uint8Array => new Uint8Array(writePng({ ...QUAD, exif: tiff(o) }));
  assert.deepEqual(readImageHeader(png(1)), { format: "PNG", mime: "image/png", width: 24, height: 16 });
  assert.match(String(readImageHeader(png(2))), /the PNG file has EXIF orientation 2, .* turn the pixels themselves/);
  assert.match(String(readImageHeader(png(6))), /the PNG file has EXIF orientation 6, .* turn the pixels themselves/);
  const plain = fixture("display-p3.webp");
  const webp = (exif: Uint8Array): ReturnType<typeof readImageHeader> => readImageHeader(withWebpExif(plain, { width: 4, height: 2, exif }));
  assert.deepEqual(webp(tiff(1)), { format: "WebP", mime: "image/webp", width: 4, height: 2 });
  assert.match(String(webp(tiff(2))), /the WebP file has EXIF orientation 2, .* turn the pixels themselves/);
  assert.match(String(webp(Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff(6)]))), /the WebP file has EXIF orientation 6/);
});

test("an AVIF's size is after its rotation (irot): a quarter turn swaps the sides", () => {
  const size = (name: string): string => JSON.stringify(readImageHeader(fixture(`quad-${name}.avif`)));
  for (const name of ["irot1", "irot3", "irot1-imir0", "irot1-imir1"]) assert.match(size(name), /"width":16,"height":24/, name);
  for (const name of ["irot2", "imir0", "imir1"]) assert.match(size(name), /"width":24,"height":16/, name);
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
  const images = await preloadImages({ dot: headerOnly(3, 2), bar: headerOnly(10, 1) }, { decode: solid(calls) });
  assert.ok(images !== undefined);
  assert.equal(calls.n, 2);
  assert.deepEqual([...images.keys()], ["dot", "bar"]);
  const dot = images.get("dot");
  assert.deepEqual({ ...dot, data: dot?.data.length }, { kind: "pixels", key: "dot", width: 3, height: 2, deps: undefined, data: 24, asset: true });
  assert.equal((await preloadImages(undefined, { decode: solid(calls) }))?.size, 0);
});

test("preload refuses the limits before decoding anything, naming the image", async () => {
  const calls = { n: 0 };
  await rejected(preloadImages({ big: new Uint8Array(IMAGE_LIMITS.totalBytes + 1) }, { decode: solid(calls) }), /4\.0 MB in all, over the 4\.0 MB/);
  await rejected(preloadImages({ wide: headerOnly(IMAGE_LIMITS.side + 1, 4) }, { decode: solid(calls) }), /image "wide" is 2049×4 px, over the 2048 px a side/);
  await rejected(preloadImages({ a: headerOnly(2048, 2048), b: headerOnly(2048, 2048), c: headerOnly(1, 1) }, { decode: solid(calls) }), /more than 32\.0 MiB .* image "c"/);
  await rejected(preloadImages({ junk: new Uint8Array([1, 2, 3, 4]) }, { decode: solid(calls) }), /image "junk" cannot be read: it is not a PNG, WebP, AVIF or JPEG file/);
  assert.equal(calls.n, 0, "no limit failure reaches a decoder");
});

test("a decode that fails or gives another size than its header is refused, naming the image, never its bytes", async () => {
  const failing: ImageDecoder = () => Promise.reject(new Error("bad IDAT"));
  await rejected(preloadImages({ photo: headerOnly(4, 4) }, { decode: failing }), /image "photo": the PNG file does not decode \(bad IDAT\)/);
  const wrong: ImageDecoder = async () => ({ width: 2, height: 4, data: new Uint8Array(32) });
  await rejected(preloadImages({ photo: headerOnly(4, 4) }, { decode: wrong }), /decodes to 2×4 px, but its header gives 4×4/);
});

test("a declared name __proto__ is an own key that preload decodes, directly and through a copy", async () => {
  const bytes = headerOnly(2, 2);
  const declared = { ["__proto__"]: bytes };
  const read = readImagesExport(declared);
  assert.ok("images" in read && read.images !== undefined && Object.hasOwn(read.images, "__proto__"));
  for (const raw of [declared, { ...read.images }]) {
    const images = await preloadImages(raw, { decode: solid({ n: 0 }) });
    assert.deepEqual([...(images?.keys() ?? [])], ["__proto__"]);
  }
});

test("preload reads and decodes a copy of each array: a change to the sketch's array while an earlier image decodes reaches neither", async () => {
  const [a, b] = [headerOnly(2, 2), headerOnly(3, 1)];
  const original = new Uint8Array(b);
  const seen: Uint8Array[] = [];
  const decode: ImageDecoder = async (bytes, header) => {
    seen.push(new Uint8Array(bytes));
    // During the first decode, the sketch's second array changes to claim a far larger image.
    new DataView(b.buffer).setUint32(16, 100_000);
    return solid({ n: 0 })(bytes, header);
  };
  const images = await preloadImages({ a, b }, { decode });
  assert.deepEqual(seen[1], original);
  assert.equal(images?.get("b")?.width, 3);
});

test("once stopped, preload starts no further decode and resolves undefined", async () => {
  const calls = { n: 0 };
  let stop = false;
  const decode: ImageDecoder = async (...args) => {
    stop = true;
    return solid(calls)(...args);
  };
  assert.equal(await preloadImages({ a: headerOnly(1, 1), b: headerOnly(1, 1) }, { decode, stopped: () => stop }), undefined);
  assert.equal(calls.n, 1);
});

test("header reads stay inside their chunk or box, and a scan that runs out says so", () => {
  // VP8L with zero RIFF and chunk lengths: refused.
  const zero = Uint8Array.from([...new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8L\0\0\0\0"), 0x2f, 0x07, 0x40, 0x01, 0x00, 0, 0, 0, 0, 0, 0]);
  assert.match(String(readImageHeader(zero)), /RIFF length of 0/);
  // An AVIF whose ispe is too short for its fields.
  const avif = fixture("display-p3.avif");
  const at = Buffer.from(avif).indexOf("ispe") - 4;
  const short = new Uint8Array(avif);
  new DataView(short.buffer).setUint32(at, 12);
  assert.match(String(readImageHeader(short)), /the AVIF file (has a ispe box too short for its fields|has a box that runs past its end|ends inside a box header)/);
  // A top-level list of more empty boxes than the scan reads.
  const many = new Uint8Array(32 + 8 * 4097);
  many.set(avif.subarray(0, 32));
  for (let i = 0; i < 4097; i++) many.set([0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65], 32 + i * 8);
  assert.match(String(readImageHeader(many)), /more than 4096 boxes/);
  // A huge ftyp names at most a few brands.
  const ftyp = new Uint8Array(4 * 1024);
  new DataView(ftyp.buffer).setUint32(0, ftyp.length);
  ftyp.set(new TextEncoder().encode("ftypxxxx"), 4);
  assert.ok(String(readImageHeader(ftyp)).length < 260);
});
