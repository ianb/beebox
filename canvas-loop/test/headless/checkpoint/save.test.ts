import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { checkpointPage } from "../../../src/headless/checkpoint/page.js";
import { saveCheckpoint } from "../../../src/headless/checkpoint/save.js";
import { tmpDir } from "../../helpers.js";

test("each run saves a numbered checkpoint with sources, frames and note; the page steps through them", async () => {
  const root = tmpDir();
  const sketchDir = join(root, "sketch");
  const outDir = join(root, "out");
  const checkpoints = join(root, "checkpoints");
  mkdirSync(sketchDir);
  mkdirSync(outDir);
  writeFileSync(join(outDir, "frame-0000.png"), new Canvas(4, 4).toBuffer("image/png"));
  const sketchPath = join(sketchDir, "sketch.ts");
  writeFileSync(sketchPath, "a\nb\n");
  writeFileSync(join(sketchDir, "photo.png"), new Canvas(2, 2).toBuffer("image/png"));
  // Siblings no run could import are skipped: one over 4 MB, and a link out of the directory.
  writeFileSync(join(sketchDir, "huge.png"), new Uint8Array(4_000_001));
  writeFileSync(join(root, "outside.png"), new Canvas(2, 2).toBuffer("image/png"));
  symlinkSync(join(root, "outside.png"), join(sketchDir, "linked.png"));
  saveCheckpoint(checkpoints, { sketchPath, eventsPath: undefined, outDir, args: ["run"], note: "first", errors: [] });
  writeFileSync(sketchPath, "a\nc\nd\n");
  const second = saveCheckpoint(checkpoints, { sketchPath, eventsPath: undefined, outDir, args: ["run"], note: "second", errors: [] });
  assert.ok(second.endsWith("0002"));
  assert.ok(existsSync(join(second, "sources", "sketch.ts")) && existsSync(join(second, "frames", "frame-0000.png")));
  assert.ok(existsSync(join(second, "sources", "photo.png")), "a sibling image is kept, so the checkpoint runs again");
  assert.ok(!existsSync(join(second, "sources", "huge.png")) && !existsSync(join(second, "sources", "linked.png")), "invalid siblings are skipped");
  assert.equal(JSON.parse(readFileSync(join(second, "meta.json"), "utf8")).note, "second");
  const page = await checkpointPage(checkpoints, "test");
  assert.match(page, /data:image\/jpeg;base64,/);
  assert.match(page, /"note":"second"/);
  assert.match(page, /"changes":\[{"file":"sketch.ts","added":2,"removed":1}]/, "b → c, d is +2 −1");
  assert.doesNotMatch(page, /photo\.png/, "the page shows text sources only");
});
