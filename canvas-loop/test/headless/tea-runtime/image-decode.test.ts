// The decode contract, headless (TEA.md, "Images"): a PNG with a non-sRGB
// profile (Display P3 primaries) decodes to its colours in sRGB, with straight
// alpha. Tolerance: 2 levels opaque, 3 at alpha 128 (the canvas it is read
// back through holds premultiplied values).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import { preloadImages } from "../../../src/scene/images/preload.js";
import { decodeHeadless } from "../../../src/headless/tea-runtime/image-decode.js";
import { DISPLAY_P3_AS_SRGB, DISPLAY_P3_FIXTURE, P3_COLORANTS, matrixProfile, writePng } from "../../images/png-write.js";

const FIXTURE = new URL("../../fixtures/images/display-p3.png", import.meta.url);

test("the committed Display P3 fixture is what png-write makes", () => {
  const made = writePng({ ...DISPLAY_P3_FIXTURE, icc: matrixProfile(P3_COLORANTS, "canvas-loop fixture: Display P3 primaries, gamma 2.2") });
  assert.deepEqual(new Uint8Array(readFileSync(FIXTURE)), new Uint8Array(made));
});

test("headless: a Display P3 PNG with semi-transparent pixels decodes to its sRGB values, straight alpha", async () => {
  const image = (await preloadImages({ p3: new Uint8Array(readFileSync(FIXTURE)) }, decodeHeadless)).get("p3");
  assert.ok(image !== undefined);
  const px = (i: number): number[] => [...image.data.subarray(i * 4, i * 4 + 4)];
  for (const [i, srgb] of DISPLAY_P3_AS_SRGB.entries()) {
    for (const [row, alpha, tolerance] of [[0, 255, 2], [1, 128, 3]] as const) {
      const got = px(row * 4 + i);
      assert.equal(got[3], alpha, `pixel ${i} row ${row} alpha`);
      for (const k of [0, 1, 2]) assert.ok(Math.abs((got[k] ?? -99) - (srgb[k] ?? 0)) <= tolerance, `pixel ${i} row ${row}: got ${got.join(",")}, expected ${srgb.join(",")} ±${tolerance}`);
    }
  }
});

// A body whose image data is corrupt but present decodes to transparent pixels here
// (Skia decodes lazily and draws nothing); like a truncated body, that is not promised to be caught.
test("headless: a PNG whose header parses but that has no image data is refused at preload", async () => {
  const good = writePng({ width: 2, height: 2, rgba: new Uint8Array(16).fill(255) });
  // The signature and IHDR, and nothing after them.
  const broken = new Uint8Array(good.subarray(0, 33));
  await assert.rejects(preloadImages({ broken }, decodeHeadless), (e: unknown) => e instanceof SketchUsageError && /image "broken": the PNG file does not decode/.test(e.message));
});
