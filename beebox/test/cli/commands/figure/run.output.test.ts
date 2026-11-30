// # bbx figure run: what a run captures and where it keeps it
//
// plan:figure-run-compare. A run captures only its snapshot frames (the last
// frame when the script has none) and lists each one's labels with its image
// path; `--input-frames` restores the input-frame captures.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { existsSync } from "node:fs";
import * as path from "node:path";
import { prepareFigureJob, runFigureJob, type FigureRunResult } from "../../../../src/cli/commands/figure/run.js";
import { snapshotLines } from "../../../../src/cli/commands/figure/command.js";
import { any } from "@ianbicking/tap-check/check";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

const CARD = "_content/figs/Dot.figure.card";
const OUT = path.join("_tmp", "figure-run", "content", "figs", "Dot", "out");

// A sketch whose background darkens with each press it acknowledges.
const ENTRY = `import type { Msg, RootDrawing, Util, View } from "@ianbicking/canvas-loop";
export const canvas = { width: 20, height: 20 };
export function init() { return { n: 0 }; }
export function update(model: { n: number }, msg: Msg, u: Util) {
  if (msg.type === "pointer" && msg.phase === "down") { u.handled("dot"); return { n: model.n + 1 }; }
  return model;
}
export function draw(v: View, model: { n: number }): RootDrawing {
  return [v.background(model.n === 0 ? "#fff" : "#000")];
}
export default (cl: { mountSketch: (m: unknown, o: unknown) => () => void }, ctx: { mount: unknown }) =>
  cl.mountSketch(ctx.mount, { module: { canvas, init, update, draw } });
`;

const PRESS = [{ frame: 2, type: "mousedown", x: 5, y: 5 }, { frame: 3, type: "mouseup", x: 5, y: 5 }];

async function dotBox(t: { teardown: (fn: () => Promise<void>) => void }, events: unknown[]): Promise<string> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write(CARD, "---\ntype: figure\ntitle: Dot\nruntime: canvas-loop\nentry: attach/dot-tea.ts\n---\nA dot.\n");
  await box.write("_content/figs/Dot.attach/dot-tea.ts", ENTRY);
  await box.write("_content/figs/Dot.attach/dot-tea-events.json", JSON.stringify(events));
  return box.root;
}

async function run(boxRoot: string, args: { frames?: number; inputFrames?: boolean; every?: number }): Promise<FigureRunResult> {
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, params: {}, ...args });
  return runFigureJob({ boxRoot, cardRel, job, timeoutMs: 60_000 });
}

void test("Only snapshot frames are captured; the list names each label and its real path, an unchanged one the earlier file", async (t) => {
  const boxRoot = await dotBox(t, [...PRESS, { frame: 4, type: "snapshot", label: "after press" }, { frame: 6, type: "snapshot", label: "still" }, { frame: 6, type: "snapshot", label: "pressed" }]);
  const result = await run(boxRoot, {});
  t.check({ ok: result.ok, errors: result.errors, framesRun: result.framesRun, imageCount: result.imageCount }, { ok: true, errors: [], framesRun: 67, imageCount: 1 });
  const first = path.join(OUT, "frame-0004.png");
  t.check(result.snapshots, [
    { frame: 4, labels: ["after press"], file: first, unchanged: false },
    { frame: 6, labels: ["still", "pressed"], file: first, unchanged: true },
  ]);
  t.check(existsSync(path.join(boxRoot, first)), true);
  t.check(result.peak, { bytes: any(Number), source: "child" });
  t.check(snapshotLines(result.snapshots ?? []), [`frame 4  "after press"       ${first}`, `frame 6  "still", "pressed"  ${first} (unchanged since frame 4)`]);
});

void test("A script with no snapshot captures its last frame and says so; a snapshot past the run's end counts as none", async (t) => {
  const boxRoot = await dotBox(t, [...PRESS, { frame: 50, type: "snapshot" }]);
  const result = await run(boxRoot, { frames: 10 });
  t.check(result.snapshots, [{ frame: 9, labels: [], file: path.join(OUT, "frame-0009.png"), unchanged: false, fallback: true }]);
  t.check(snapshotLines(result.snapshots ?? []), [`frame 9  (final frame; the script has no snapshot)  ${path.join(OUT, "frame-0009.png")}`]);
  t.check(snapshotLines([{ frame: 3, labels: [], file: "f.png", unchanged: false }]), ["frame 3  (no label)  f.png"]);
  t.check(snapshotLines([]), ["no image captured"]);
});

void test("--input-frames captures frame 0, the last frame and each input frame; with --every 30 it is the old capture set", async (t) => {
  const boxRoot = await dotBox(t, [...PRESS, { frame: 4, type: "snapshot", label: "after press" }]);
  t.check((await run(boxRoot, { inputFrames: true })).snapshots?.map((s) => s.frame), [0, 2, 3, 4, 64]);
  t.check((await run(boxRoot, { inputFrames: true, every: 30 })).snapshots?.map((s) => s.frame), [0, 2, 3, 4, 30, 60, 64]);
  t.check((await run(boxRoot, { every: 30 })).snapshots?.map((s) => s.frame), [0, 4, 30, 60]);
});
