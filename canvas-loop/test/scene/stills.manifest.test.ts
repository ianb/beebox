// The stills manifest (plan:canvas-loop-tiles, Track 2; format 2,
// plan:canvas-loop-tiles-phase2.subplan): each still built with its tiles or live only
// with why; the reader refuses the rest, format 1 included.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STILL_MANIFEST, readStillManifest, stillTileFile, stillTileFiles } from "../../src/scene/stills/manifest.js";
import type { StillManifest } from "../../src/scene/stills/manifest.js";

const good: StillManifest = { format: 2, stills: { "ground-summer": { built: true, width: 3840, height: 7840, scale: 4, tile: 512, levels: 5, dir: "ground-summer" }, paper: { built: false, why: "3.1% of pixels are transparent" } } };
const built = { built: true, width: 10, height: 4, scale: 2, tile: 512, levels: 1, dir: "ground" };

test("a manifest reads back as written; a built still's tile files, level by level", () => {
  assert.equal(STILL_MANIFEST, "manifest.json");
  assert.equal(stillTileFile({ k: 2, col: 3, row: 11 }), "2/3-11.webp");
  assert.deepEqual(readStillManifest(JSON.stringify(good)), good);
  assert.deepEqual(stillTileFiles({ width: 600, height: 1100, scale: 2 }), ["0/0-0.webp", "0/1-0.webp", "0/0-1.webp", "0/1-1.webp", "0/0-2.webp", "0/1-2.webp", "1/0-0.webp", "1/0-1.webp", "2/0-0.webp"]);
  assert.equal(stillTileFiles({ width: 3840, height: 7840, scale: 4 }).length, 128 + 32 + 8 + 2 + 1);
});

test("each refusal names the field", () => {
  const refused = (raw: unknown, message: RegExp): void => {
    assert.throws(() => readStillManifest(typeof raw === "string" ? raw : JSON.stringify(raw)), message);
  };
  refused("{", /manifest\.json is not JSON/u);
  refused({ format: 1, stills: { ground: { built: true, width: 10, height: 4, scale: 2, file: "ground.webp" } } }, /format must be 2/u);
  refused({ format: 2 }, /stills must be an object of still names/u);
  refused({ format: 2, stills: { Ground: { built: false, why: "x" } } }, /stills\["Ground"\]: not a still name/u);
  refused({ format: 2, stills: { ground: { built: false } } }, /a still that is not built says why/u);
  refused({ format: 2, stills: { ground: { built: "yes" } } }, /built must be true or false/u);
  refused({ format: 2, stills: { ground: { ...built, width: 10.5 } } }, /width and height must be whole numbers/u);
  refused({ format: 2, stills: { ground: { ...built, scale: 0 } } }, /scale must be a number > 0/u);
  refused({ format: 2, stills: { ground: { ...built, tile: 256 } } }, /tile must be 512/u);
  refused({ format: 2, stills: { ground: { ...built, width: 600, levels: 1 } } }, /levels must be 2 for 600×4 texels/u);
  refused({ format: 2, stills: { ground: { ...built, dir: "../x" } } }, /dir must be "ground"/u);
});
