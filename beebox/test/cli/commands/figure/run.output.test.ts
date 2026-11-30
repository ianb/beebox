// # bbx figure run: what a run captures and where it keeps it
//
// plan:figure-run-compare. A run captures only its snapshot frames (the last
// frame when the script has none) and lists each one's labels with its image
// path; `--input-frames` restores the input-frame captures.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { existsSync, promises as fs } from "node:fs";
import * as os from "node:os";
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

async function run(boxRoot: string, args: { frames?: number; inputFrames?: boolean; every?: number; out?: string }): Promise<FigureRunResult> {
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

void test("A run where no snapshot ran captures its last frame and says so; a snapshot past the run's end counts as none", async (t) => {
  const boxRoot = await dotBox(t, [...PRESS, { frame: 50, type: "snapshot" }]);
  const result = await run(boxRoot, { frames: 10 });
  t.check(result.snapshots, [{ frame: 9, labels: [], file: path.join(OUT, "frame-0009.png"), unchanged: false, fallback: true }]);
  t.check(snapshotLines(result.snapshots ?? []), [`frame 9  (final frame; no snapshot ran)  ${path.join(OUT, "frame-0009.png")}`]);
  t.check(snapshotLines([{ frame: 3, labels: [], file: "f.png", unchanged: false }]), ["frame 3  (no label)  f.png"]);
  t.check(snapshotLines([]), ["no image captured"]);
});

void test("--input-frames captures frame 0, the last frame and each input frame; with --every 30 it is the old capture set", async (t) => {
  const boxRoot = await dotBox(t, [...PRESS, { frame: 4, type: "snapshot", label: "after press" }]);
  t.check((await run(boxRoot, { inputFrames: true })).snapshots?.map((s) => s.frame), [0, 2, 3, 4, 64]);
  t.check((await run(boxRoot, { inputFrames: true, every: 30 })).snapshots?.map((s) => s.frame), [0, 2, 3, 4, 30, 60, 64]);
  t.check((await run(boxRoot, { every: 30 })).snapshots?.map((s) => s.frame), [0, 4, 30, 60]);
});

void test("--out publishes the run into a new folder and leaves no staging folder beside it", async (t) => {
  const boxRoot = await dotBox(t, [...PRESS, { frame: 4, type: "snapshot", label: "after press" }]);
  const result = await run(boxRoot, { out: "_tmp/cmp/before" });
  const frame = path.join("_tmp", "cmp", "before", "frame-0004.png");
  t.check({ ok: result.ok, transcript: result.transcript, files: result.snapshots?.map((s) => s.file) }, { ok: true, transcript: path.join("_tmp", "cmp", "before", "transcript.md"), files: [frame] });
  t.check(existsSync(path.join(boxRoot, frame)), true);
  t.check(await fs.readdir(path.join(boxRoot, "_tmp", "cmp")), ["before"]);
  // The card's default output folder is untouched.
  t.check(existsSync(path.join(boxRoot, OUT)), false);
});

void test("--out refuses an existing folder, empty or not, a symlinked parent, and a second run to a reserved name", async (t) => {
  const boxRoot = await dotBox(t, []);
  await fs.mkdir(path.join(boxRoot, "_tmp", "cmp", "empty"), { recursive: true });
  await fs.mkdir(path.join(boxRoot, "_tmp", "cmp", "full"));
  await fs.writeFile(path.join(boxRoot, "_tmp", "cmp", "full", "keep.txt"), "kept");
  await t.checkThrows(() => run(boxRoot, { out: "_tmp/cmp/empty" }), "FigureRunError: --out _tmp/cmp/empty: already exists; name a new folder");
  await t.checkThrows(() => run(boxRoot, { out: "_tmp/cmp/full" }), "FigureRunError: --out _tmp/cmp/full: already exists; name a new folder");
  t.check(await fs.readdir(path.join(boxRoot, "_tmp", "cmp", "empty")), []);
  t.check(await fs.readFile(path.join(boxRoot, "_tmp", "cmp", "full", "keep.txt"), "utf8"), "kept");
  await fs.symlink(os.tmpdir(), path.join(boxRoot, "_tmp", "away"));
  await t.checkThrows(() => run(boxRoot, { out: "_tmp/away/x" }), "FigureRunError: --out _tmp/away/x: _tmp/away is a symlink; name a path of plain folders");
  await t.checkThrows(() => run(boxRoot, { out: "_content/x" }), "FigureRunError: --out _content/x: must be under _tmp/, such as _tmp/cmp/legend-before");
  const first = await prepareFigureJob({ boxRoot, card: CARD, params: {}, frames: 1, out: "_tmp/cmp/twice" });
  await t.checkThrows(() => prepareFigureJob({ boxRoot, card: CARD, params: {}, frames: 1, out: "_tmp/cmp/twice" }), "FigureRunError: --out _tmp/cmp/twice: already exists; name a new folder");
  t.check((await runFigureJob({ boxRoot, cardRel: first.cardRel, job: first.job, timeoutMs: 60_000 })).ok, true);
});

void test("--out: a file written into the reserved folder stops the publish, and both folders stay, named in the error", async (t) => {
  const boxRoot = await dotBox(t, []);
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, params: {}, frames: 1, out: "_tmp/cmp/raced" });
  await fs.writeFile(path.join(job.outDir, "intruder.txt"), "x");
  const result = await runFigureJob({ boxRoot, cardRel, job, timeoutMs: 60_000 });
  t.check({ ok: result.ok, transcript: result.transcript, snapshots: result.snapshots }, { ok: false, transcript: undefined, snapshots: undefined });
  t.check(result.errors, [any(String).includes("could not publish the run's output _tmp/cmp/.figure-staging-").includes("/out to _tmp/cmp/raced (").includes("both are left as they are")]);
  t.check((await fs.readdir(path.join(boxRoot, "_tmp", "cmp"))).map((n) => n.replace(/staging-.*/u, "staging-")).toSorted(), [".figure-staging-", "raced"]);
  t.check(await fs.readdir(job.outDir), ["intruder.txt"]);
});

void test("--out: a run stopped before its transcript leaves neither the folder nor its staging", async (t) => {
  const boxRoot = await dotBox(t, []);
  await fs.writeFile(path.join(boxRoot, "_content/figs/Dot.attach/dot-tea.ts"), ENTRY.replace("return { n: 0 };", "let i = 0; while (i >= 0) i++; return { n: 0 };"));
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, params: {}, frames: 1, out: "_tmp/cmp/stopped" });
  const result = await runFigureJob({ boxRoot, cardRel, job, timeoutMs: 3000 });
  t.check(result.errors, [any(String).includes("stopped after 3 s")]);
  t.check(await fs.readdir(path.join(boxRoot, "_tmp", "cmp")), []);
});

void test("Labels outside ASCII survive a child result longer than one pipe read", async (t) => {
  // Over 64 KB of two-byte characters: some pipe read boundary falls inside one.
  const labels = Array.from({ length: 40 }, (_, i) => `${String(i)} ${"é".repeat(1000)}`);
  const boxRoot = await dotBox(t, labels.map((label, i) => ({ frame: i + 1, type: "snapshot", label })));
  const result = await run(boxRoot, { frames: 42 });
  t.check(result.snapshots?.flatMap((s) => s.labels), labels);
});
