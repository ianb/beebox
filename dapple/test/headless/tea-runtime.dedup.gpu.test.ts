import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { DrawTools } from "../../src/core/tea.js";
import { readDirBytes, readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

// A sketch that renders the exact same tick every time: no motion, no logs.
const staticSketch = toTeaModule({
  accepts: { time: "always" },
  size: { width: 30, height: 30 },
  init: () => ({}),
  update: (model: object) => model,
  draw: (d: DrawTools) => {
    return [
      d.background("#000000"),
      d.circle(15, 15, 6, { fill: "#ff0000" }),
    ];
  },
});

test("identical ticks are captured once and referenced as unchanged", async () => {
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(staticSketch, { outDir: dir, ticks: 6, every: 2 }));

  assert.equal(result.imageCount, 1, "only one PNG is written for identical ticks");
  const files = [...readDirBytes(dir).keys()];
  assert.deepEqual(files, ["captures.json", "tick-0000.png", "transcript.md"], "no duplicate PNGs on disk");

  const transcript = readTranscript(dir);
  assert.ok(transcript.includes("### tick 2 (unchanged)"), "unchanged tick is noted");
  assert.ok(
    transcript.includes("![tick 2](tick-0000.png)"),
    "unchanged tick references the first PNG",
  );
});
