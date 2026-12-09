// `cli zoom` names each crop by its rectangle, so a second call with another
// rectangle keeps the first call's crop.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { tmpDir } from "../../helpers.js";

test("two zoom calls on one frame keep both crops, each named by its rectangle", () => {
  const dir = tmpDir();
  const frame = join(dir, "frame-0000.png");
  writeFileSync(frame, new Canvas(40, 30).encodeSync("png"));
  const zoom = (spec: string): void => {
    const run = spawnSync(process.execPath, ["--import", "tsx", "src/headless/cli/main.ts", "zoom", frame, spec], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
  };
  zoom("0,0,10,10");
  zoom("20,10,8,6@4");
  assert.ok(existsSync(join(dir, "frame-0000-crop-0,0,10,10.png")));
  assert.ok(existsSync(join(dir, "frame-0000-crop-20,10,8,6.png")));
});
