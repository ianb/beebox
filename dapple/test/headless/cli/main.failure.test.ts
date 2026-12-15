import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { failedArguments, withRunOutput } from "../../../src/headless/run-output.js";
import { tmpDir } from "../../helpers.js";

function setupFailure() {
  const dir = tmpDir();
  const out = join(dir, "output");
  const sketch = join(dir, "figure.ts");
  writeFileSync(join(dir, "dapple.json"), "{}");
  const inputs = join(dir, "inputs.json");
  const transcript = join(out, "transcript.md");
  mkdirSync(out);
  const fails = (args: string[], expected: RegExp): void => {
    writeFileSync(transcript, "stale");
    writeFileSync(join(out, "tick-0000.png"), "stale");
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/headless/cli/main.ts", "run", dir, "--no-typecheck", "--out", out, ...args], { encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(readdirSync(out), ["transcript.md"]);
    assert.match(readFileSync(transcript, "utf8"), expected);
  };
  writeFileSync(sketch, 'throw new Error("import failed")');
  return { fails, sketch, inputs };
}

test("MIGRATION-HINT retired flags name their replacements in the transcript", () => {
  const { fails, inputs } = setupFailure();
  fails(["--events", inputs], /--events was renamed to --inputs/u);
  fails(["--frames=12"], /--frames was renamed to --ticks/u);
  fails(["--fps", "12"], /--fps was renamed to --tick-rate/u);
});

test("failed setup replaces stale ticks and transcript before opening a device", () => {
  const { fails, sketch, inputs } = setupFailure();
  fails([], /import failed/u);
  fails(["--bogus"], /Unknown option/u);
  writeFileSync(sketch, "export const accepts = {}; export function init(){} export function draw(){} export function update(){}");
  fails(["--date", "bad"], /--date/u);
  writeFileSync(inputs, "[");
  fails(["--inputs", inputs], /valid JSON/u);
  writeFileSync(inputs, '[{"tick":0,"type":"bogus"}]');
  fails(["--inputs", inputs], /Invalid inputs file/u);
  writeFileSync(inputs, '[{"tick":0,"type":"wheel","x":1,"y":2,"dy":1}]');
  fails(["--inputs", inputs], /wheel at tick 0 is not allowed by accepts/u);
  writeFileSync(inputs, '[{"tick":1,"type":"keydown","key":"r"}]');
  fails(["--inputs", inputs], /keydown "r" at tick 1 is not allowed by accepts/u);
});

test("a bad destination cannot erase the sketch or replace a file", async () => {
  const dir = tmpDir();
  const sketchPath = join(dir, "sketch.ts");
  const file = join(dir, "other.txt");
  for (const path of [sketchPath, file]) writeFileSync(path, "keep");
  for (const outDir of [dir, file]) {
    const dest = { outDir, sketchPath, inputsPath: undefined };
    await assert.rejects(withRunOutput(dest, () => Promise.resolve()), /dedicated/u);
    assert.throws(() => failedArguments(dest, new Error("bad flag")), /dedicated/u);
  }
  for (const path of [sketchPath, file]) assert.equal(readFileSync(path, "utf8"), "keep");
});
