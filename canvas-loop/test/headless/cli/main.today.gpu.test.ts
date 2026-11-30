// `cli run` gives the sketch `u.today`: 2026-01-01 by default, `--date`, or the
// events file's `today` line (a browser recording's date), and names it in the
// transcript header. A bad `--date`, or one that differs from the recording, stops the run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { tmpDir } from "../../helpers.js";

const SKETCH = [
  'import type { Msg, RootDrawing, Util, View } from "@ianbicking/canvas-loop";',
  "export const canvas = { width: 20, height: 20 };",
  "export function init(u: Util): { today: string } { u.log(`init ${u.today}`); return { today: u.today }; }",
  'export function update(model: { today: string }, msg: Msg, u: Util): { today: string } { if (msg.type === "key") u.log(`update ${u.today}`); return model; }',
  'export function draw(v: View): RootDrawing { return v.background("#fff"); }',
  "",
].join("\n");

function setup(): { dir: string; run: (extra: readonly string[]) => { status: number | null; stderr: string; transcript: () => string } } {
  const dir = tmpDir();
  const path = join(dir, "today-tea.ts");
  writeFileSync(path, SKETCH);
  const out = join(dir, "out");
  const run = (extra: readonly string[]): { status: number | null; stderr: string; transcript: () => string } => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/headless/cli/main.ts", "run", path, "--frames", "2", "--out", out, ...extra], { encoding: "utf8" });
    return { status: r.status, stderr: r.stderr, transcript: () => readFileSync(join(out, "transcript.md"), "utf8") };
  };
  return { dir, run };
}

test("cli run: u.today is 2026-01-01 by default and --date otherwise, in init, update and the header", () => {
  const { dir, run } = setup();
  const plain = run([]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.transcript(), /^- today: 2026-01-01$/mu);
  assert.match(plain.transcript(), /init 2026-01-01/u);
  const events = join(dir, "key.json");
  writeFileSync(events, JSON.stringify([{ frame: 1, type: "keydown", key: "a" }]));
  const dated = run(["--no-typecheck", "--date", "2026-11-29", "--events", events]);
  assert.equal(dated.status, 0, dated.stderr);
  assert.match(dated.transcript(), /^- today: 2026-11-29$/mu);
  assert.match(dated.transcript(), /init 2026-11-29/u);
  assert.match(dated.transcript(), /update 2026-11-29/u);
});

test("cli run: a recording replays on its today line; a bad --date or one that differs from it is an error", () => {
  const { dir, run } = setup();
  const recording = join(dir, "recording.json");
  writeFileSync(recording, JSON.stringify([{ type: "today", date: "2026-06-21" }, { frame: 1, type: "keydown", key: "a" }]));
  const replay = run(["--no-typecheck", "--events", recording]);
  assert.equal(replay.status, 0, replay.stderr);
  assert.match(replay.transcript(), /^- today: 2026-06-21$/mu);
  assert.match(replay.transcript(), /update 2026-06-21/u);
  assert.equal(run(["--no-typecheck", "--events", recording, "--date", "2026-06-21"]).status, 0);
  const differs = run(["--no-typecheck", "--events", recording, "--date", "2026-11-29"]);
  assert.equal(differs.status, 1);
  assert.match(differs.stderr, /--date 2026-11-29 differs from the events file's today line, 2026-06-21/u);
  const bad = run(["--no-typecheck", "--date", "2026-02-30"]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /--date: "2026-02-30" is not a calendar date/u);
});
