// The decode contract, headless (TEA.md, "Images"): a PNG or WebP with a
// non-sRGB profile (Display P3 primaries) decodes to its colours in sRGB, with
// straight alpha; so does a Display P3 AVIF (10-bit); an animated WebP or AVIF
// gives its first frame; an HDR AVIF is refused. Tolerance: 2 levels opaque, 3
// at alpha 128 (the canvas it is read back through holds premultiplied
// values), 4 for the AVIF (lossy, 4:2:0). The browser gives the same values
// for these files (checked in Chrome through bin/browse; see the commit).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import { preloadImages } from "../../../src/scene/images/preload.js";
import type { DecodedImages } from "../../../src/scene/images/preload.js";
import { decodeHeadless } from "../../../src/headless/tea-runtime/image-decode.js";
import { DISPLAY_P3_AS_SRGB, DISPLAY_P3_FIXTURE, DISPLAY_P3_SRGB_TRANSFER_AS_SRGB, P3_COLORANTS, matrixProfile, writePng } from "../../images/png-write.js";

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../fixtures/images/${name}`, import.meta.url)));

async function decoded(name: string): Promise<{ width: number; at: (x: number, y: number) => number[] }> {
  const images: DecodedImages = await preloadImages({ image: fixture(name) }, decodeHeadless);
  const image = images.get("image");
  assert.ok(image !== undefined);
  return { width: image.width, at: (x, y) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)] };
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

test("headless: a 10-bit Display P3 AVIF decodes to its sRGB values", async () => {
  const { at } = await decoded("display-p3.avif");
  for (const [i, srgb] of DISPLAY_P3_SRGB_TRANSFER_AS_SRGB.entries()) {
    for (const y of [4, 12]) near(at(4 + i * 8, y), srgb, { tolerance: 4, what: `block ${i} at y ${y}` });
  }
});

for (const name of ["animated.webp", "animated.avif"]) {
  test(`headless: ${name} draws its first frame (red), as the browser does`, async () => {
    const { at } = await decoded(name);
    near(at(8, 8), [220, 30, 30], { tolerance: 2, what: "the centre" });
  });
}

test("an HDR (PQ) AVIF is refused at preload: the headless decoder draws its coded values, a browser tone-maps them", async () => {
  await assert.rejects(preloadImages({ hdr: fixture("hdr-pq.avif") }, decodeHeadless), (e: unknown) => e instanceof SketchUsageError && /image "hdr" cannot be read: the AVIF file has transfer 16 \(HDR\)/.test(e.message));
});

// A body whose image data is corrupt but present decodes to transparent pixels here
// (Skia decodes lazily and draws nothing); like a truncated body, that is not promised to be caught.
test("headless: a PNG whose header parses but that has no image data is refused at preload", async () => {
  const good = writePng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(255) });
  // The signature and IHDR, and nothing after them.
  const broken = new Uint8Array(good.subarray(0, 33));
  await assert.rejects(preloadImages({ broken }, decodeHeadless), (e: unknown) => e instanceof SketchUsageError && /image "broken": the PNG file does not decode/.test(e.message));
});
