// The stills manifest (plan:canvas-loop-tiles, Track 2): format 1, each still
// built with its image or live only with why; the reader refuses the rest.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STILL_MANIFEST, readStillManifest, stillFile } from "../../src/headless/stills/manifest.js";
import type { StillManifest } from "../../src/headless/stills/manifest.js";

const good: StillManifest = { format: 1, stills: { "ground-summer": { built: true, width: 3840, height: 7840, scale: 4, file: "ground-summer.webp" }, paper: { built: false, why: "3.1% of pixels are transparent" } } };

test("a manifest reads back as written", () => {
  assert.equal(STILL_MANIFEST, "manifest.json");
  assert.equal(stillFile("ground-summer"), "ground-summer.webp");
  assert.deepEqual(readStillManifest(JSON.stringify(good)), good);
});

test("each refusal names the field", () => {
  const refused = (raw: unknown, message: RegExp): void => {
    assert.throws(() => readStillManifest(typeof raw === "string" ? raw : JSON.stringify(raw)), message);
  };
  refused("{", /manifest\.json is not JSON/u);
  refused({ format: 2, stills: {} }, /format must be 1/u);
  refused({ format: 1 }, /stills must be an object of still names/u);
  refused({ format: 1, stills: { Ground: { built: false, why: "x" } } }, /stills\["Ground"\]: not a still name/u);
  refused({ format: 1, stills: { ground: { built: false } } }, /a still that is not built says why/u);
  refused({ format: 1, stills: { ground: { built: "yes" } } }, /built must be true or false/u);
  refused({ format: 1, stills: { ground: { built: true, width: 10.5, height: 4, scale: 2, file: "ground.webp" } } }, /width and height must be whole numbers/u);
  refused({ format: 1, stills: { ground: { built: true, width: 10, height: 4, scale: 0, file: "ground.webp" } } }, /scale must be a number > 0/u);
  refused({ format: 1, stills: { ground: { built: true, width: 10, height: 4, scale: 2, file: "../x.webp" } } }, /file must be "ground\.webp"/u);
});
