// The decode contract, headless (docs/draw-images.md): a PNG or WebP with a
// non-sRGB profile (Display P3 primaries) decodes to its colours in sRGB, with
// straight alpha; so does a Display P3 AVIF (10-bit); an animated WebP or AVIF
// gives its first frame; an HDR AVIF is refused. Tolerance: 2 levels opaque, 3
// at alpha 128 (the canvas it is read back through holds premultiplied
// values), 4 for the AVIF (lossy, 4:2:0). The browser gives the same values
// for these files (checked in Chrome through bin/browse; see the commit).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import { preloadImages } from "../../../src/scene/images/preload.js";
import type { DecodedImages } from "../../../src/scene/images/preload.js";
import { decodeHeadless } from "../../../src/headless/tea-runtime/image-decode.js";
import { AVIF_TURNS, ORIENTED, QUAD_CORNERS, exifOrientation, iccSegment, withSegments } from "../../images/jpeg-write.js";
import { DISPLAY_P3_AS_SRGB, DISPLAY_P3_FIXTURE, DISPLAY_P3_SRGB_TRANSFER_AS_SRGB, P3_COLORANTS, matrixProfile, pngWithIdat, srgbProfile, writePng } from "../../images/png-write.js";

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../fixtures/images/${name}`, import.meta.url)));

async function decoded(file: string | Uint8Array): Promise<{ width: number; height: number; at: (x: number, y: number) => number[] }> {
  const images: DecodedImages | undefined = await preloadImages({ image: typeof file === "string" ? fixture(file) : file }, { decode: decodeHeadless });
  const image = images?.get("image");
  assert.ok(image !== undefined);
  return { width: image.width, height: image.height, at: (x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)] };
}

function near(...[got, want, a]: [readonly number[], readonly number[], { tolerance: number; what: string }]): void {
  for (const k of [0, 1, 2]) assert.ok(Math.abs((got[k] ?? -99) - (want[k] ?? 0)) <= a.tolerance, `${a.what}: got ${got.join(",")}, expected ${want.join(",")} ±${a.tolerance}`);
}

test("the committed Display P3 PNG is what png-write makes", () => {
  const made = writePng({ ...DISPLAY_P3_FIXTURE, icc: matrixProfile(P3_COLORANTS, "canvas-loop fixture: Display P3 primaries, gamma 2.2") });
  assert.deepEqual(fixture("display-p3.png"), new Uint8Array(made));
});

for (const name of ["display-p3.png", "display-p3.webp"]) {
  test(`headless: ${name}, Display P3 with semi-transparent pixels, decodes to its sRGB values, straight alpha`, async () => {
    const { at } = await decoded(name);
    for (const [i, srgb] of DISPLAY_P3_AS_SRGB.entries()) {
      for (const [row, alpha, tolerance] of [[0, 255, 2], [1, 128, 3]] as const) {
        const got = at(i, row);
        assert.equal(got[3], alpha, `pixel ${i} row ${row} alpha`);
        near(got, srgb, { tolerance, what: `pixel ${i} row ${row}` });
      }
    }
  });
}

// The BT.709 (SDR) transfer: Chrome 150 gave the same values as headless for this file (215,93,29 / 71,172,138 / …).
for (const name of ["display-p3.avif", "display-p3-bt709.avif"]) {
  test(`headless: ${name}, 10-bit Display P3, decodes to its sRGB values`, async () => {
    const { at } = await decoded(name);
    for (const [i, srgb] of DISPLAY_P3_SRGB_TRANSFER_AS_SRGB.entries()) {
      for (const y of [4, 12]) near(at(4 + i * 8, y), srgb, { tolerance: 4, what: `block ${i} at y ${y}` });
    }
  });
}

// An AVIF carrying an ICC profile, as ordinary encoder output does: converted as the browser converts it
// (Chrome gave the same values within 2 levels, alpha row included).
for (const [name, expected] of [["icc-srgb.avif", [[200, 100, 50], [100, 170, 140], [128, 128, 128], [255, 255, 255]]], ["icc-display-p3.avif", DISPLAY_P3_AS_SRGB]] as const) {
  test(`headless: ${name} with alpha 128 decodes to its sRGB values`, async () => {
    const { at } = await decoded(name);
    for (const [i, srgb] of expected.entries()) {
      for (const [y, alpha] of [[4, 255], [12, 128]] as const) {
        const got = at(4 + i * 8, y);
        assert.equal(got[3], alpha, `block ${i} at y ${y} alpha`);
        near(got, srgb, { tolerance: 4, what: `block ${i} at y ${y}` });
      }
    }
  });
}

test("headless: an animated WebP draws its first frame (red), as the browser does", async () => {
  const { at } = await decoded("animated.webp");
  near(at(8, 8), [220, 30, 30], { tolerance: 2, what: "the centre" });
});

test("an animated AVIF (image sequence) is refused at preload: its frames cannot be sized before decoding", async () => {
  await assert.rejects(preloadImages({ seq: fixture("animated.avif") }, { decode: decodeHeadless }), (e: unknown) => e instanceof SketchUsageError && /image "seq" cannot be read: the AVIF file is an image sequence .* use a still AVIF, a WebP or a PNG/.test(e.message));
});

test("an HDR (PQ) AVIF is refused at preload: the headless decoder draws its coded values, a browser tone-maps them", async () => {
  await assert.rejects(preloadImages({ hdr: fixture("hdr-pq.avif") }, { decode: decodeHeadless }), (e: unknown) => e instanceof SketchUsageError && /image "hdr" cannot be read: the AVIF file has transfer 16 \(HDR\)/.test(e.message));
});

// Skia alone would draw corrupt image data as transparent pixels; the stream check refuses it first.
test("headless: a 1×1 PNG with valid CRCs and image data that does not inflate is refused at preload", async () => {
  const corrupt = new Uint8Array(pngWithIdat(new Uint8Array([0x78, 0x9c, 0xff, 0xff, 0xff, 0x00, 0x01, 0x02])));
  await assert.rejects(preloadImages({ corrupt }, { decode: decodeHeadless }), (e: unknown) => e instanceof SketchUsageError && /image "corrupt": the PNG file does not decode \(the file has image data that does not inflate/.test(e.message));
  const short = new Uint8Array(pngWithIdat(new Uint8Array(deflateSync(new Uint8Array(3)))));
  await assert.rejects(preloadImages({ short }, { decode: decodeHeadless }), /inflates to 3 bytes, not the 5 its size needs/);
  const filter5 = new Uint8Array(pngWithIdat(new Uint8Array(deflateSync(new Uint8Array([5, 255, 0, 0, 255])))));
  await assert.rejects(preloadImages({ filter5 }, { decode: decodeHeadless }), /a scanline with filter type 5, which PNG does not define/);
});

test("headless: a PNG whose header parses but that has no image data is refused at preload", async () => {
  const good = writePng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(255) });
  // The signature and IHDR, and nothing after them.
  const broken = new Uint8Array(good.subarray(0, 33));
  await assert.rejects(preloadImages({ broken }, { decode: decodeHeadless }), (e: unknown) => e instanceof SketchUsageError && /image "broken": the PNG file does not decode/.test(e.message));
});

// JPEG (docs/draw-images.md): measured alike in HeadlessChrome 150 (decodeInBrowser through bin/browse) for every
// case below: the corners and sizes of orientations 1–8, baseline and progressive, and the ICC values.
for (const [file, label] of [["quad.jpg", "baseline"], ["quad-progressive.jpg", "progressive"]] as const) {
  test(`headless: a ${label} JPEG is drawn turned by its EXIF orientation (1–8), its size after turning`, async () => {
    for (const [orientation, corners] of Object.entries(ORIENTED)) {
      const image = await decoded(withSegments(fixture(file), [exifOrientation(Number(orientation))]));
      const turned = Number(orientation) >= 5;
      assert.deepEqual([image.width, image.height], turned ? [16, 24] : [24, 16], `orientation ${orientation} size`);
      const at = [image.at(1, 1), image.at(image.width - 2, 1), image.at(1, image.height - 2), image.at(image.width - 2, image.height - 2)];
      for (const [i, corner] of corners.entries()) {
        near(at[i] ?? [], QUAD_CORNERS[corner], { tolerance: 2, what: `orientation ${orientation}, drawn corner ${i} shows the stored ${corner}` });
        assert.equal(at[i]?.[3], 255, "a JPEG is opaque");
      }
    }
  });
}

// An ICC profile converts to sRGB; turned by its orientation too.
for (const [label, icc, expected] of [["sRGB", srgbProfile(), [[200, 100, 50], [100, 170, 140], [128, 128, 128], [255, 255, 255]]], ["Display P3", matrixProfile(P3_COLORANTS, "canvas-loop fixture: Display P3 primaries, gamma 2.2"), DISPLAY_P3_AS_SRGB]] as const) {
  test(`headless: a JPEG with a ${label} ICC profile decodes to its sRGB values`, async () => {
    const flat = await decoded(withSegments(fixture("blocks.jpg"), [iccSegment(icc)]));
    for (const [i, srgb] of expected.entries()) near(flat.at(4 + i * 8, 4), srgb, { tolerance: 2, what: `block ${i}` });
    // Orientation 6 turns it a quarter clockwise: the first block is at the top of the right-hand column.
    const turned = await decoded(withSegments(fixture("blocks.jpg"), [exifOrientation(6), iccSegment(icc)]));
    assert.deepEqual([turned.width, turned.height], [16, 32]);
    for (const [i, srgb] of expected.entries()) near(turned.at(12, 4 + i * 8), srgb, { tolerance: 2, what: `turned block ${i}` });
  });
}

// Cut before its EOI, headless draws the missing rows transparent where Chrome refuses the file: refused before decoding.
test("headless: a JPEG cut short (no EOI) is refused at preload", async () => {
  const whole = fixture("quad.jpg");
  await assert.rejects(preloadImages({ cut: whole.subarray(0, whole.length - 40) }, { decode: decodeHeadless }), (e: unknown) => e instanceof SketchUsageError && /image "cut" cannot be read: the JPEG file ends .*: the file is cut short/.test(e.message));
  await assert.rejects(preloadImages({ cut: whole.subarray(0, whole.length - 2) }, { decode: decodeHeadless }), /the JPEG file ends without its end marker \(EOI\): the file is cut short/);
});

// An AVIF's irot and imir: drawn alike in HeadlessChrome 150 (the gate), the size after turning.
test("headless: an AVIF turned and mirrored by irot and imir is drawn so, its size after turning", async () => {
  for (const [name, corners] of Object.entries(AVIF_TURNS)) {
    const image = await decoded(`quad-${name}.avif`);
    assert.deepEqual([image.width, image.height], name.startsWith("irot1") || name === "irot3" ? [16, 24] : [24, 16], `${name} size`);
    const at = [image.at(1, 1), image.at(image.width - 2, 1), image.at(1, image.height - 2), image.at(image.width - 2, image.height - 2)];
    for (const [i, corner] of corners.entries()) near(at[i] ?? [], QUAD_CORNERS[corner], { tolerance: 6, what: `${name}, drawn corner ${i} shows the stored ${corner}` });
  }
});
