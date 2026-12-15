// `cli run`'s report: warnings are printed and counted after the transcript path but exit 0; an error line exits 1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reportRun } from "../../../src/headless/cli/report.js";
import type { RunResult } from "../../../src/headless/recorder/tick-recorder.js";

const base: RunResult = { transcriptPath: "out/transcript.md", ticksRun: 120, imageCount: 0, imageFiles: [], errors: [], warnings: [], warnLines: [], warnSummary: [], errorLines: [], captures: [] };

function report(result: RunResult): { lines: string[]; code: 0 | 1 } {
  const lines: string[] = [];
  const code = reportRun(result, { out: (line) => lines.push(`out ${line}`), err: (line) => lines.push(`err ${line}`) });
  return { lines, code };
}

test("a clean run prints the transcript path and exits 0", () => {
  assert.deepEqual(report(base), { lines: ["out out/transcript.md — 120 ticks"], code: 0 });
});

test("warn lines alone print each warning and a closing count after the transcript path, and exit 0", () => {
  const { lines, code } = report({ ...base, warnLines: ["tick 10: idle", "tick 40: faint"] });
  assert.equal(code, 0);
  assert.deepEqual(lines, ["err warning: tick 10: idle", "err warning: tick 40: faint", "out out/transcript.md — 120 ticks", "err 2 warnings (advisory, see USING.md#run-warnings)"]);
  assert.equal(report({ ...base, warnLines: ["tick 1: x"] }).lines.at(-1), "err 1 warning (advisory, see USING.md#run-warnings)");
});

test("an error line (the sketch's console.error) exits 1, as a failed run does", () => {
  const logged = report({ ...base, errorLines: ["tick 3: broken"] });
  assert.equal(logged.code, 1);
  assert.deepEqual(logged.lines, ["err error: tick 3: broken", "out out/transcript.md — 120 ticks"]);
  assert.equal(report({ ...base, errors: ["tick 5: error in draw: TypeError: x"] }).code, 1);
});

test("report names written images in order and abbreviates only above twelve", () => {
  const files = ["input-0000-start.png", "input-0000-zoom1.png", "input-0000-start.svg"];
  assert.equal(report({ ...base, imageFiles: files }).lines.at(-1), "out 3 images: out/input-0000-start.png out/input-0000-zoom1.png out/input-0000-start.svg");
  const many = Array.from({ length: 13 }, (_, i) => i + ".png");
  assert.equal(report({ ...base, imageFiles: many.slice(0, 12) }).lines.at(-1)?.split("out/").length, 13);
  assert.equal(report({ ...base, imageFiles: many }).lines.at(-1), "out 13 images: out/0.png out/1.png out/2.png out/3.png … out/9.png out/10.png out/11.png out/12.png");
});

test("suggest a sheet only above two written snapshots, excluding zooms and SVGs", () => {
  const imageFiles = ["tick-0000.png", "tick-0000-zoom1.png", "tick-0000.svg"];
  for (const imageCount of [1, 2, 3]) {
    if (imageCount > 1) imageFiles.push(`tick-000${imageCount - 1}.png`);
    const { lines } = report({ ...base, imageCount, imageFiles });
    assert.deepEqual(lines.slice(2), imageCount > 2 ? ["out View snapshots together: dapple sheet out"] : []);
  }
  const custom = report({ ...base, imageCount: 3, imageFiles, transcriptPath: "my run/transcript.md" });
  assert.equal(custom.lines.at(-1), "out View snapshots together: dapple sheet 'my run'");
});
