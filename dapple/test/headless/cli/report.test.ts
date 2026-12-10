// `cli run`'s report: warnings are printed and counted after the transcript path but exit 0; an error line exits 1.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reportRun } from "../../../src/headless/cli/report.js";
import type { RunResult } from "../../../src/headless/recorder/frame-recorder.js";

const base: RunResult = { transcriptPath: "out/transcript.md", framesRun: 120, imageCount: 4, errors: [], warnings: [], warnLines: [], warnSummary: [], errorLines: [], captures: [] };

function report(result: RunResult): { lines: string[]; code: 0 | 1 } {
  const lines: string[] = [];
  const code = reportRun(result, { out: (line) => lines.push(`out ${line}`), err: (line) => lines.push(`err ${line}`) });
  return { lines, code };
}

test("a clean run prints the transcript path and exits 0", () => {
  assert.deepEqual(report(base), { lines: ["out out/transcript.md — 120 frames"], code: 0 });
});

test("warn lines alone print each warning and a closing count after the transcript path, and exit 0", () => {
  const { lines, code } = report({ ...base, warnLines: ["frame 10: idle", "frame 40: faint"] });
  assert.equal(code, 0);
  assert.deepEqual(lines, ["err warning: frame 10: idle", "err warning: frame 40: faint", "out out/transcript.md — 120 frames", "err 2 warnings (advisory; frames and transcript are written)"]);
  assert.equal(report({ ...base, warnLines: ["frame 1: x"] }).lines.at(-1), "err 1 warning (advisory; frames and transcript are written)");
});

test("an error line (the sketch's console.error) exits 1, as a failed run does", () => {
  const logged = report({ ...base, errorLines: ["frame 3: broken"] });
  assert.equal(logged.code, 1);
  assert.deepEqual(logged.lines, ["err error: frame 3: broken", "out out/transcript.md — 120 frames"]);
  assert.equal(report({ ...base, errors: ["frame 5: error in draw: TypeError: x"] }).code, 1);
});
