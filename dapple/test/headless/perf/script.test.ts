// `cli perf` input scripts: parsing, refusals that name the step, and the
// default script built from a sketch's gestures.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { defaultScript, readScript } from "../../../src/headless/perf/script.js";

function file(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "perf-script-")), "steps.json");
  writeFileSync(path, JSON.stringify(content));
  return path;
}

test("a script reads as steps, in a list or under steps", () => {
  const steps = [
    { do: "wheel", at: [10, 20], dx: 100, ms: 500 },
    { do: "param", name: "cmd", values: ["{i} pan"], ms: 100, every: 20, label: "stream" },
    { do: "idle", ms: 50 },
    { do: "press", name: "reset" },
  ];
  const read = readScript(file({ steps }));
  assert.deepEqual(read.steps[0], { do: "wheel", at: [10, 20], dx: 100, dy: 0, ms: 500 });
  assert.deepEqual(read.steps[1], { do: "param", name: "cmd", values: ["{i} pan"], ms: 100, every: 20, label: "stream" });
  assert.deepEqual(read.steps[3], { do: "press", name: "reset" });
  assert.deepEqual(readScript(file(steps)).steps.length, 4);
});

test("MIGRATION-HINT trigger is now press in a performance script", () => {
  assert.throws(() => readScript(file([{ do: "trigger", name: "reset" }])), /"trigger" was renamed to "press"/u);
});

test("a bad step is refused, naming it", () => {
  assert.throws(() => readScript(file([{ do: "idle", ms: 1 }, { do: "zoom" }])), /step 2: "do" must be one of/u);
  assert.throws(() => readScript(file([{ do: "pinch", at: [1], scale: 2, ms: 10 }])), /step 1\.at must be \[x, y\]/u);
  assert.throws(() => readScript(file({ steps: [] })), /expected a list of steps/u);
  assert.throws(() => readScript(file([{ do: "wheel", at: [1, 1], dx: 1, ms: 500, every: 0 }])), /step 1\.every must be above 0/u);
});

test("the default script uses only the gestures the sketch takes", () => {
  const plain = defaultScript({ size: { width: 400, height: 300 }, gestures: [] }).steps.map((s) => s.do);
  assert.deepEqual(plain, ["idle", "drag", "idle"]);
  const both = defaultScript({ size: { width: 400, height: 300 }, gestures: ["wheel", "pinch"] }).steps.map((s) => s.do);
  assert.deepEqual(both, ["idle", "pinch", "idle", "wheel", "wheel", "drag", "idle", "pinch", "idle"]);
});
