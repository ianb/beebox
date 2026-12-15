// # bbx figure run: what a run captures and where it keeps it
//
// plan:figure-run-compare. A run captures only its snapshots (the last image
// when the script has none) and lists each one's labels with its image path;
// `--capture-inputs` restores dapple's full capture policy.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { existsSync, promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { prepareFigureJob, runFigureJob, type FigureRunResult } from "../../../../src/cli/commands/figure/run.js";
import { snapshotLines } from "../../../../src/cli/commands/figure/command.js";
import { any, containing } from "@ianbicking/tap-check/check";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

const CARD = "_content/figs/Dot.figure.card";
const OUT = path.join("_tmp", "figure-run", "content", "figs", "Dot", "out");

// A figure whose background darkens with each press it acknowledges.
const ENTRY = (time: "always" | "none"): string => `import type { AcceptsDecl, DrawTools, Msg, RootDrawing, UpdateTools } from "@ianb/dapple";
export const size = { width: 20, height: 20 };
export const accepts = { ${time === "always" ? 'time: "always", ' : ""}pointer: ["down"] } as const satisfies AcceptsDecl;
export function init() { return { n: 0 }; }
export function update(model: { n: number }, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>) {
  if (msg.type === "pointer" && msg.phase === "down") { u.handled("dot"); return { n: model.n + 1 }; }
  return model;
}
export function draw(d: DrawTools<typeof accepts>, model: { n: number }): RootDrawing {
  return [d.background(model.n === 0 ? "#fff" : "#000")];
}
export default (dapple: { mountFigure: (m: unknown, o: unknown) => () => void }, { mount, figure }: { mount: unknown; figure: { params: unknown } }) =>
  dapple.mountFigure(mount, { initialParams: figure.params });
`;

const PRESS = [{ tick: 2, type: "mousedown", x: 5, y: 5 }];

async function dotBox(t: { teardown: (fn: () => Promise<void>) => void }, a: { inputs: unknown[]; time?: "none" }): Promise<string> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write(CARD, "---\ntype: figure\ntitle: Dot\nruntime: dapple\nentry: attach/figure.ts\n---\nA dot.\n");
  await box.write("_content/figs/Dot.attach/figure.ts", ENTRY(a.time ?? "always"));
  await box.write("_content/figs/Dot.attach/inputs.json", JSON.stringify(a.inputs));
  return box.root;
}

async function run(boxRoot: string, args: { ticks?: number; captureInputs?: boolean; every?: number; out?: string }): Promise<FigureRunResult> {
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, params: {}, ...args });
  return runFigureJob({ boxRoot, cardRel, job, timeoutMs: 60_000 });
}

void test("Only snapshots are captured; the list names each label and its real path, an unchanged one the earlier file", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [...PRESS, { tick: 4, type: "snapshot", label: "after press" }, { tick: 6, type: "snapshot", label: "still" }, { tick: 6, type: "snapshot", label: "pressed" }] });
  const result = await run(boxRoot, {});
  // No --ticks: dapple's default horizon for a figure whose time is "always".
  t.check({ ok: result.ok, errors: result.errors, ticksRun: result.ticksRun, inputsRun: result.inputsRun, imageCount: result.imageCount }, { ok: true, errors: [], ticksRun: 120, inputsRun: undefined, imageCount: 1 });
  const first = path.join(OUT, "tick-0004.png");
  t.check(result.snapshots, [
    { tick: 4, labels: ["after press"], file: first, unchanged: false },
    { tick: 6, labels: ["still", "pressed"], file: first, unchanged: true },
  ]);
  t.check(existsSync(path.join(boxRoot, first)), true);
  t.check(result.peak, { bytes: any(Number), source: "child" });
  t.check(snapshotLines(result.snapshots ?? [], "tick"), [`tick 4  "after press"       ${first}`, `tick 6  "still", "pressed"  ${first} (unchanged since tick 4)`]);
});

void test("A run where no snapshot ran captures its last image and says so; a snapshot past the run's end is an error", async (t) => {
  const boxRoot = await dotBox(t, { inputs: PRESS });
  const result = await run(boxRoot, { ticks: 10 });
  t.check(result.snapshots, [{ tick: 9, labels: [], file: path.join(OUT, "tick-0009.png"), unchanged: false, fallback: true }]);
  t.check(snapshotLines(result.snapshots ?? [], "tick"), [`tick 9  (last image; no snapshot ran)  ${path.join(OUT, "tick-0009.png")}`]);
  t.check(snapshotLines([{ tick: 3, labels: [], file: "f.png", unchanged: false }], "tick"), ["tick 3  (no label)  f.png"]);
  t.check(snapshotLines([], "tick"), ["no image captured"]);
  await fs.writeFile(path.join(boxRoot, "_content/figs/Dot.attach/inputs.json"), JSON.stringify([...PRESS, { tick: 50, type: "snapshot" }]));
  const late = await run(boxRoot, { ticks: 10 });
  t.check({ ok: late.ok, errors: late.errors, notes: late.notes }, { ok: false, errors: [any(String).includes("tick 50 lies outside the run")], notes: ["memory guard off: no cgroup limit", "the run failed in setup, so the previous output is unchanged"] });
  // The previous run's output stays: dapple's stub transcript was not published.
  t.check(await fs.readdir(path.join(boxRoot, OUT)), containing(["tick-0009.png"]));
});

void test("--capture-inputs captures tick 0, the last tick and each input tick; --every adds every Nth tick", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [...PRESS, { tick: 4, type: "snapshot", label: "after press" }] });
  t.check((await run(boxRoot, { captureInputs: true })).snapshots?.map((s) => s.tick), [0, 2, 4, 119]);
  t.check((await run(boxRoot, { captureInputs: true, every: 30 })).snapshots?.map((s) => s.tick), [0, 2, 4, 30, 60, 90, 119]);
  t.check((await run(boxRoot, { every: 30 })).snapshots?.map((s) => s.tick), [0, 4, 30, 60, 90]);
});

void test("A figure with no time runs its inputs in order: no ticks, each capture named by its input", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [{ type: "snapshot", label: "before" }, { type: "mousedown", x: 5, y: 5 }, { type: "snapshot", label: "pressed" }], time: "none" });
  const result = await run(boxRoot, {});
  t.check({ ok: result.ok, errors: result.errors, ticksRun: result.ticksRun, inputsRun: result.inputsRun }, { ok: true, errors: [], ticksRun: 0, inputsRun: 1 });
  t.check(result.snapshots?.map((s) => ({ tick: s.tick, labels: s.labels, file: path.basename(s.file) })), [
    { tick: 0, labels: ["before"], file: "input-0000-before.png" },
    { tick: 1, labels: ["pressed"], file: "input-0001-pressed.png" },
  ]);
  t.check(snapshotLines(result.snapshots ?? [], "input")[1], `input 1  "pressed"  ${path.join(OUT, "input-0001-pressed.png")}`);
  // --ticks reaches dapple, which refuses it for a figure with no time.
  const ticked = await run(boxRoot, { ticks: 5 });
  t.check(ticked.errors, [any(String).includes("this figure has no time. Omit --ticks")]);
});

void test("--out publishes the run into a new folder and leaves no staging folder beside it", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [...PRESS, { tick: 4, type: "snapshot", label: "after press" }] });
  const result = await run(boxRoot, { out: "_tmp/cmp/before" });
  const image = path.join("_tmp", "cmp", "before", "tick-0004.png");
  t.check({ ok: result.ok, transcript: result.transcript, files: result.snapshots?.map((s) => s.file) }, { ok: true, transcript: path.join("_tmp", "cmp", "before", "transcript.md"), files: [image] });
  t.check(existsSync(path.join(boxRoot, image)), true);
  t.check(await fs.readdir(path.join(boxRoot, "_tmp", "cmp")), ["before"]);
  // The card's default output folder is untouched.
  t.check(existsSync(path.join(boxRoot, OUT)), false);
});

void test("--out refuses an existing folder, empty or not, a symlinked parent, and a second run to a reserved name", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [] });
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
  const first = await prepareFigureJob({ boxRoot, card: CARD, params: {}, ticks: 1, out: "_tmp/cmp/twice" });
  await t.checkThrows(() => prepareFigureJob({ boxRoot, card: CARD, params: {}, ticks: 1, out: "_tmp/cmp/twice" }), "FigureRunError: --out _tmp/cmp/twice: already exists; name a new folder");
  t.check((await runFigureJob({ boxRoot, cardRel: first.cardRel, job: first.job, timeoutMs: 60_000 })).ok, true);
});

void test("--out: a file written into the reserved folder stops the publish, and both folders stay, named in the error", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [] });
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, params: {}, ticks: 1, out: "_tmp/cmp/raced" });
  await fs.writeFile(path.join(job.outDir, "intruder.txt"), "x");
  const result = await runFigureJob({ boxRoot, cardRel, job, timeoutMs: 60_000 });
  t.check({ ok: result.ok, transcript: result.transcript, snapshots: result.snapshots }, { ok: false, transcript: undefined, snapshots: undefined });
  t.check(result.errors, [any(String).includes("could not publish the run's output _tmp/cmp/.figure-staging-").includes("/out to _tmp/cmp/raced (").includes("both are left as they are")]);
  t.check((await fs.readdir(path.join(boxRoot, "_tmp", "cmp"))).map((n) => n.replace(/staging-.*/u, "staging-")).toSorted(), [".figure-staging-", "raced"]);
  t.check(await fs.readdir(job.outDir), ["intruder.txt"]);
});

void test("--out: a run stopped before its transcript leaves neither the folder nor its staging", async (t) => {
  const boxRoot = await dotBox(t, { inputs: [] });
  await fs.writeFile(path.join(boxRoot, "_content/figs/Dot.attach/figure.ts"), ENTRY("always").replace("return { n: 0 };", "let i = 0; while (i >= 0) i++; return { n: 0 };"));
  const { cardRel, job } = await prepareFigureJob({ boxRoot, card: CARD, params: {}, ticks: 1, out: "_tmp/cmp/stopped" });
  const result = await runFigureJob({ boxRoot, cardRel, job, timeoutMs: 3000 });
  t.check(result.errors, [any(String).includes("stopped after 3 s")]);
  t.check(await fs.readdir(path.join(boxRoot, "_tmp", "cmp")), []);
});

void test("Labels outside ASCII survive a child result longer than one pipe read", async (t) => {
  // Over 64 KB of two-byte characters: some pipe read boundary falls inside one.
  const labels = Array.from({ length: 40 }, (_, i) => `${String(i)} ${"é".repeat(1000)}`);
  const boxRoot = await dotBox(t, { inputs: labels.map((label, i) => ({ tick: i + 1, type: "snapshot", label })) });
  const result = await run(boxRoot, { ticks: 42 });
  t.check(result.snapshots?.flatMap((s) => s.labels), labels);
});
