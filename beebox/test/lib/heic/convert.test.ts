// # HEIC to WebP on the server
//
// `lib/heic/convert.ts` decodes a HEIC with libheif-js and encodes WebP with
// sharp; `lib/heic/intake.ts` is what each upload writer calls.
//
// Fixtures in `test/fixtures/heif/` are synthetic, red left and blue right,
// 96×48 except the tiled one. `red-blue-exif.heic` was made with macOS
// `sips -s format heic` from a sharp-written JPEG carrying EXIF Make "TestCam", DateTimeOriginal
// "2024:05:06 07:08:09" and GPS latitude/longitude. `red-blue-exif-rotated.heic`
// is the same file with its `irot` byte set to 1 (90° counter-clockwise) and
// its EXIF Orientation set to 8, as a camera stores a portrait photo.

import { readFileSync } from "node:fs";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Sharp from "sharp";
import { is } from "@ianbicking/tap-check/check";
import { classifyHeif, convertHeicToWebp, HeicConversionError } from "../../../src/lib/heic/convert.js";
import { normalizeIncomingImage } from "../../../src/lib/heic/intake.js";
import { webpExifChunk } from "../../../src/lib/heic/webp-container.js";
import { readTiffOrientation, withUprightTiffOrientation } from "../../../src/shared/image-orientation.js";

const fixture = (name: string): Buffer => readFileSync(new URL(`../../fixtures/heif/${name}`, import.meta.url));

/** The source's EXIF as a raw TIFF block, as sharp reads it from the HEIC. */
async function sourceTiff(bytes: Buffer): Promise<Uint8Array> {
  const { exif } = await Sharp(bytes).metadata();
  if (exif === undefined) throw new TypeError("fixture has no EXIF");
  return exif.subarray(6);
}

/** "red", "blue", or the raw RGB at (x, y). Lossy coding shifts channels a little. */
async function colorsAt(webp: Buffer, points: Array<[number, number]>): Promise<string[]> {
  const { data, info } = await Sharp(webp).raw().toBuffer({ resolveWithObject: true });
  return points.map(([x, y]) => {
    const i = (y * info.width + x) * info.channels;
    const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
    if (r > 200 && g < 60 && b < 60) return "red";
    if (b > 200 && r < 60 && g < 60) return "blue";
    return `rgb(${String(r)},${String(g)},${String(b)})`;
  });
}

// ## The bytes decide what is a HEIC
//
// A HEIC is a HEIF container with HEVC pixels. An AVIF is also HEIF, but sharp
// reads it, so it is left alone, even under the generic major brand `mif1`
// (sharp then reports `hevc`; the `avif` compatible brand decides). A JPEG is
// not HEIF at all.
void test("The bytes decide what is a HEIC", async (t) => {
  const avif = await Sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).avif().toBuffer();
  const genericAvif = Buffer.from(avif);
  genericAvif.write("mif1", 8, "latin1");
  const jpeg = await Sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).jpeg().toBuffer();
  t.check(await Promise.all([fixture("red-blue-exif.heic"), avif, genericAvif, jpeg].map(classifyHeif)), ["heic-candidate", "other", "other", "other"]);
});

// ## A HEIC becomes a WebP with its EXIF intact
//
// The date, place and camera are card data, so the EXIF block goes into the
// WebP byte for byte; only the orientation tag may change, and here it was
// already 1.
void test("A HEIC becomes a WebP with its EXIF intact", async (t) => {
  const source = fixture("red-blue-exif.heic");
  const converted = await convertHeicToWebp(source);
  const metadata = await Sharp(converted.bytes).metadata();
  const exif = webpExifChunk(converted.bytes);
  t.check(
    { format: metadata.format, width: converted.width, height: converted.height, xmp: metadata.xmp !== undefined, colors: await colorsAt(converted.bytes, [[10, 24], [86, 24]]) },
    { format: "webp", width: 96, height: 48, xmp: true, colors: ["red", "blue"] },
  );
  // Compared as hex: the whole block, every byte.
  t.check(Buffer.from(exif ?? new Uint8Array()).toString("hex"), Buffer.from(withUprightTiffOrientation(await sourceTiff(source))).toString("hex"));
  // The values a card reads: the capture date and a GPS IFD pointer (tag 0x8825) are in the copied block.
  const text = Buffer.from(exif ?? new Uint8Array()).toString("latin1");
  t.check({ date: text.includes("2024:05:06 07:08:09"), make: text.includes("TestCam"), gps: Buffer.from(exif ?? new Uint8Array()).includes(Buffer.from([0x88, 0x25])) }, { date: true, make: true, gps: true });
});

// ## A rotated photo comes out upright, tagged upright
//
// libheif applies `irot`, so the pixels are turned: the left (red) half of the
// stored image ends at the bottom. The EXIF tag said 8; left at 8 a viewer
// would turn the upright pixels again, so it reads 1.
void test("A rotated photo comes out upright, tagged upright", async (t) => {
  const source = fixture("red-blue-exif-rotated.heic");
  const converted = await convertHeicToWebp(source);
  t.check(
    {
      size: [converted.width, converted.height],
      colors: await colorsAt(converted.bytes, [[24, 10], [24, 86]]),
      before: readTiffOrientation(await sourceTiff(source)),
      after: readTiffOrientation(webpExifChunk(converted.bytes) ?? new Uint8Array()),
    },
    { size: [48, 96], colors: ["blue", "red"], before: 8, after: 1 },
  );
});

// ## Limits
//
// Above the pixel ceiling the decode is not attempted. A side over WebP's limit
// (lowered here) is scaled down, and the scaled result passes verification.
void test("Too many pixels refuses; too long a side scales down", async (t) => {
  const source = fixture("red-blue-exif.heic");
  await t.check(convertHeicToWebp(source, { maxPixels: 100 }).catch((e: unknown) => e instanceof HeicConversionError ? e.problem : e), "tooLarge");
  const scaled = await convertHeicToWebp(source, { maxSide: 48 });
  t.check([scaled.width, scaled.height], [48, 24]);
});

// ## A tiled photo converts
//
// A phone stores a large photo as a grid of 512-pixel tiles, one `iref`
// reference per tile; a 12 MP iPhone photo has 48. libheif refuses more than
// 16 unless its security limits are lifted. `red-blue-20-tiles.heic` is a
// 2560×2048 red-and-blue JPEG saved by macOS `sips -s format heic`, which
// tiles it 5×4.
void test("A photo stored as more than 16 tiles converts", async (t) => {
  const converted = await convertHeicToWebp(fixture("red-blue-20-tiles.heic"));
  t.check(
    { width: converted.width, height: converted.height, colors: await colorsAt(converted.bytes, [[100, 1000], [2400, 1000]]) },
    { width: 2560, height: 2048, colors: ["red", "blue"] },
  );
});

// ## What a writer stores
//
// A HEIC is renamed to `.webp`. A truncated HEIC cannot be decoded: it is kept
// as it came, under a `.heic` name (here fixing a `.jpg` that held HEIC bytes),
// and a warning is logged. A JPEG passes through untouched.
void test("What a writer stores", async (t) => {
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (message: string) => warnings.push(message);
  t.teardown(() => {
    console.warn = warn;
  });
  const truncated = fixture("red-blue-exif.heic").subarray(0, 600);
  const jpeg = await Sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).jpeg().toBuffer();
  const results = await Promise.all([
    normalizeIncomingImage({ name: "IMG_0001.HEIC", bytes: fixture("red-blue-exif.heic") }),
    normalizeIncomingImage({ name: "photo-001.jpg", bytes: truncated }),
    normalizeIncomingImage({ name: "photo-002.jpg", bytes: jpeg }),
  ]);
  t.check(
    results.map((r) => ({ name: r.name, outcome: r.outcome, mimeType: r.mimeType })),
    [
      { name: "IMG_0001.webp", outcome: "webp", mimeType: "image/webp" },
      { name: "photo-001.heic", outcome: "heic", mimeType: "image/heic" },
      { name: "photo-002.jpg", outcome: "unchanged", mimeType: undefined },
    ],
  );
  t.check(results[1]?.bytes, is(truncated));
  t.check(warnings.map((w) => w.split(":")[0]), ["HEIC conversion failed for photo-001.jpg; stored as photo-001.heic"]);
});

// ## A HEIC sharp cannot read is kept, never converted without its EXIF
//
// sharp reads a HEIF header only for the major brands it knows. A HEIC whose
// major brand is generic (`miaf`, with `heic` among its compatible brands) or
// one sharp does not list (`hevx`) decodes in libheif, but its EXIF could not be
// carried, so the date and place would be lost silently. It is stored under a
// `.heic` name instead, so at least the name matches the bytes.
void test("A HEIC whose header sharp cannot read is kept as .heic", async (t) => {
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (message: string) => warnings.push(message);
  t.teardown(() => {
    console.warn = warn;
  });
  const results = await Promise.all(["miaf", "hevx"].map(async (brand) => {
    const bytes = Buffer.from(fixture("red-blue-exif.heic"));
    bytes.write(brand, 8, "latin1");
    const stored = await normalizeIncomingImage({ name: `photo-${brand}.jpg`, bytes });
    return { name: stored.name, outcome: stored.outcome };
  }));
  t.check(results, [{ name: "photo-miaf.heic", outcome: "heic" }, { name: "photo-hevx.heic", outcome: "heic" }]);
  t.check(warnings.map((w) => w.split(": ").slice(1).join(": ")), [
    "HEIC conversion failed: sharp cannot read its header, so its EXIF and size are unknown",
    "HEIC conversion failed: sharp cannot read its header, so its EXIF and size are unknown",
  ]);
});
