// `cli run` gives the figure `u.clock.date`: 2026-01-01 by default, `--date`, or the
// inputs file's `today` line (a browser recording's date), and names it in the
// transcript header. A bad `--date`, or one that differs from the recording, stops the run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tmpDir } from "../../helpers.js";

const SKETCH = [
  'import type { Msg, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";',
  'export const accepts = { time: "always", clock: "date", keys: ["a"] } as const;',
  "export const size = { width: 20, height: 20 };",
  "export function init(u: UpdateTools<typeof accepts>): { today: string } { u.log(`init ${u.clock.date}`); return { today: u.clock.date }; }",
  'export function update(model: { today: string }, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): { today: string } { if (msg.type === "key") u.log(`update ${u.clock.date}`); return model; }',
  'export function draw(d: DrawTools): RootDrawing { return d.background("#fff"); }',
  "",
].join("\n");

function setup(): { dir: string; run: (extra: readonly string[]) => { status: number | null; stderr: string; transcript: () => string } } {
  const dir = tmpDir();
  const path = join(dir, "figure.ts");
  writeFileSync(join(dir, "dapple.json"), "{}");
  writeFileSync(path, SKETCH);
  const out = join(dir, "out");
  const run = (extra: readonly string[]): { status: number | null; stderr: string; transcript: () => string } => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/headless/cli/main.ts", "run", dir, "--ticks", "2", "--out", out, ...extra], { encoding: "utf8" });
    return { status: r.status, stderr: r.stderr, transcript: () => readFileSync(join(out, "transcript.md"), "utf8") };
  };
  return { dir, run };
}

test("cli run: u.clock.date is 2026-01-01 by default and --date otherwise, in init, update and the header", () => {
  const { dir, run } = setup();
  const plain = run([]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.transcript(), /^- today: 2026-01-01$/mu);
  assert.match(plain.transcript(), /init 2026-01-01/u);
  const inputs = join(dir, "key.json");
  writeFileSync(inputs, JSON.stringify([{ tick: 1, type: "keydown", key: "a" }]));
  const dated = run(["--no-typecheck", "--date", "2026-11-29", "--inputs", inputs]);
  assert.equal(dated.status, 0, dated.stderr);
  assert.match(dated.transcript(), /^- today: 2026-11-29$/mu);
  assert.match(dated.transcript(), /init 2026-11-29/u);
  assert.match(dated.transcript(), /update 2026-11-29/u);
});

test("cli run: a recording replays on its today line; a bad --date or one that differs from it is an error", () => {
  const { dir, run } = setup();
  const recording = join(dir, "recording.json");
  writeFileSync(recording, JSON.stringify([{ type: "today", date: "2026-06-21" }, { tick: 1, type: "keydown", key: "a" }]));
  const replay = run(["--no-typecheck", "--inputs", recording]);
  assert.equal(replay.status, 0, replay.stderr);
  assert.match(replay.transcript(), /^- today: 2026-06-21$/mu);
  assert.match(replay.transcript(), /update 2026-06-21/u);
  assert.equal(run(["--no-typecheck", "--inputs", recording, "--date", "2026-06-21"]).status, 0);
  const differs = run(["--no-typecheck", "--inputs", recording, "--date", "2026-11-29"]);
  assert.equal(differs.status, 1);
  assert.match(differs.stderr, /--date 2026-11-29 differs from the inputs file's today line, 2026-06-21/u);
  const bad = run(["--no-typecheck", "--date", "2026-02-30"]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--date: "2026-02-30" is not a calendar date/u);
});

test("cli run pins a zoned clock and applies scripted changes before ordinary input", () => {
  const { dir, run } = setup();
  const path = join(dir, "figure.ts");
  writeFileSync(path, SKETCH.replace('clock: "date"', 'clock: "second"')
    .replace('if (msg.type === "key") u.log(`update ${u.clock.date}`);', "u.log(`${msg.type} ${u.clock.date} ${u.clock.hour}:${u.clock.minute}:${u.clock.second}`);"));
  const inputs = join(dir, "clock.json");
  writeFileSync(inputs, JSON.stringify([
    { tick: 1, type: "clock", instant: "2026-01-01T06:00:00Z" },
    { tick: 1, type: "keydown", key: "a" },
  ]));
  const result = run(["--clock", "2026-01-01T05:59:59Z", "--zone", "America/Chicago", "--inputs", inputs]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.transcript(), /tick 2025-12-31 23:59:59.*clock 2026-01-01 0:0:0.*key 2026-01-01 0:0:0/su);
});
