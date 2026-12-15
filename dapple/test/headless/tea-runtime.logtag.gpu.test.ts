import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Msg } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

const module = toTeaModule({
  accepts: { time: "always" },
  size: { width: 20, height: 20 },
  init: () => ({ tick: 0 }),
  update: (model: { tick: number }, msg: Msg) => (msg.type === "tick" ? { tick: msg.tick } : model),
  draw: (d: { background: (c: string) => unknown; log: (...a: unknown[]) => void }, model: { tick: number }) => {
    if (model.tick === 2) console.log("via-console");
    if (model.tick === 3) d.log("via-log");
    return d.background("#000000");
  },
});

test("log lines are tagged with the tick they happened during", async () => {
  const dir = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: dir, ticks: 5 }));
  const transcript = readTranscript(dir);
  assert.ok(transcript.includes("**[tick 2]** log: via-console"), "console.log routed and tagged");
  assert.ok(transcript.includes("**[tick 3]** log: via-log"), "d.log() tagged with its tick");
});

test("logs before a draw that throws reach the transcript, in call order with console output", async () => {
  const failing = toTeaModule({
    accepts: { time: "always" },
    size: { width: 20, height: 20 },
    init: () => ({}),
    update: (model: object) => model,
    draw: (d: { log: (...a: unknown[]) => void }) => {
      d.log("first");
      console.log("second");
      d.log("third");
      throw new RangeError("boom");
    },
  });
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(failing, { outDir: dir, ticks: 1 }));
  assert.equal(result.errors.length, 1);
  const transcript = readTranscript(dir);
  const at = ["log: first", "log: second", "log: third", "error in draw: RangeError: boom"].map((line) => transcript.indexOf(line));
  assert.ok(at.every((i, k) => i >= 0 && (k === 0 || i > (at[k - 1] ?? 0))), `in call order: ${JSON.stringify(at)}\n${transcript}`);
});
