// # bbx figure run-one: the run's options and the error line for a run that threw
//
// No GPU adapter is the host's problem, not the figure's: the box-figures plan
// (C2) has the text say so, so the agent asks the boxholder instead of
// rewriting a figure that is fine. Every other error keeps its own message.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { NoGpuAdapterError, parseTeaScript, toTeaModule } from "@ianb/dapple/headless";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { INTERNAL_REFUSAL, runFigureOne, runErrorText, runOptions, stateOptions } from "../../../../src/cli/commands/figure/run-one.js";
import type { FigureJob } from "../../../../src/cli/commands/figure/run.js";

void test("No GPU adapter names possible causes and says to ask the boxholder; other errors keep their message", (t) => {
  t.check(
    runErrorText(new NoGpuAdapterError({ transcriptPath: "/box/_tmp/figure-run/Dot/out/transcript.md" })),
    "no GPU adapter: Dawn found no GPU it can use here. Possible causes: no Vulkan driver is installed (on Linux, Mesa's mesa-vulkan-drivers), the driver does not load inside the box's sandbox, or the driver rejects this machine. Ask the boxholder; rewriting the figure will not help.",
  );
  t.check(runErrorText(new Error("initial param \"sped\": the sketch declares no such param")), "initial param \"sped\": the sketch declares no such param");
  t.end();
});

void test("A job file without the parent's token is refused", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-run-one-"));
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }));
  const jobFile = path.join(dir, "job.json");
  await fs.writeFile(jobFile, JSON.stringify({ compiled: path.join(dir, "entry.mjs"), outDir: path.join(dir, "out"), token: "forged" }));
  const out = t.capture(process.stdout, "write");
  await runFigureOne(jobFile);
  const lines = out.args().map(([chunk]) => String(chunk));
  out.restore();
  t.check(lines, [`${JSON.stringify({ errors: [INTERNAL_REFUSAL] })}\n`]);
  t.check(INTERNAL_REFUSAL, "`run-one` is internal: run `bbx figure run <card>`");
});

const job = (over: Partial<FigureJob>): FigureJob => ({
  compiled: "/box/_tmp/job/entry.mjs", sketchPath: "_content/figs/Dot.attach/figure.ts", outDir: "/box/_tmp/job/out", staging: undefined,
  inputs: undefined, ticks: undefined, date: undefined, every: 0, snapshotsOnly: true, scene: false, manifest: false,
  cardDefaults: {}, cardParams: [], overrides: {}, state: undefined, ...over,
});

const module = (accepts: Record<string, unknown>) =>
  toTeaModule({ accepts, size: { width: 10, height: 10 }, init: () => 0, update: (m: unknown) => m, draw: () => null, ...(accepts["time"] === "request" ? { wake: () => "never" } : {}) });

void test("The run's options: --ticks only when given, the inputs file's clock or --date, and its motion line", (t) => {
  const timed = module({ time: "always", params: { speed: { type: "number", min: 0, max: 5, default: 1 }, go: { type: "button" } } });
  const plain = runOptions({ module: timed, job: job({ cardDefaults: { speed: 2, go: true } }), script: parseTeaScript([], timed.params) });
  // No ticks key at all: dapple picks the horizon by the figure's time. A card default for a button is not a start value.
  t.check({ ...plain, module: undefined }, {
    module: undefined, sketchPath: "_content/figs/Dot.attach/figure.ts", outDir: "/box/_tmp/job/out", seed: 42, today: "2026-01-01", tickRate: 60, every: 0, snapshotsOnly: true,
    inputs: [], inputsPath: undefined, initialParams: { speed: 2 }, scene: false,
  });
  const given = runOptions({ module: timed, job: job({ ticks: 30, date: "2026-03-04" }), script: parseTeaScript([], timed.params) });
  t.check({ ticks: given.ticks, today: given.today }, { ticks: 30, today: "2026-03-04" });
  const clocked = module({ time: "always", clock: "minute", motion: true });
  const recorded = parseTeaScript([{ type: "clock-start", instant: "2026-05-06T07:08:00Z", zone: "UTC", reading: { date: "2026-05-06", hour: 7, minute: 8 } }, { type: "motion", reduced: true }], clocked.params);
  const options = runOptions({ module: clocked, job: job({}), script: recorded });
  t.check({ clock: options.clock, today: options.today, reducedMotion: options.reducedMotion }, { clock: { instant: "2026-05-06T07:08:00Z", zone: "UTC", reading: { date: "2026-05-06", hour: 7, minute: 8 } }, today: undefined, reducedMotion: true });
  t.checkThrows(() => runOptions({ module: clocked, job: job({ date: "2026-01-02" }), script: recorded }), "RunOptionsError: --date cannot override the inputs file's clock-start line; drop --date to replay the recording");
  t.end();
});

// `--at` (plan:figure-point-select): everything comes from the saved state, none
// of it from the card or the plain run's defaults, and one snapshot is asked for
// at the press (91 ticks: tick 90 is the last one run). A figure with no time has no tick for that line to carry.
void test("A saved state's options: its seed, start, inputs and position, with the point marked", (t) => {
  const recording = { seed: 7, at: 90, exact: true, params: { speed: 2 }, inputs: [{ tick: 30, type: "param", name: "speed", value: 4 }] };
  const state = { point: { x: 3, y: 4 }, recording };
  const timed = module({ time: "always", params: { speed: { type: "number", min: 0, max: 5, default: 1 } } });
  const options = stateOptions({ module: timed, job: job({}), state });
  t.check({ seed: options.seed, ticks: options.ticks, initialParams: options.initialParams, mark: options.mark, snapshotsOnly: options.snapshotsOnly }, { seed: 7, ticks: 91, initialParams: { speed: 2 }, mark: [3, 4], snapshotsOnly: true });
  t.check(options.inputs?.map((i) => ({ ...i })), [{ tick: 30, type: "param", name: "speed", value: 4 }, { tick: 90, type: "snapshot", label: "point" }]);
  const still = module({ time: "none", params: { speed: { type: "number", min: 0, max: 5, default: 1 } } });
  const untimed = stateOptions({ module: still, job: job({}), state: { ...state, recording: { ...recording, at: 1, inputs: [{ type: "param", name: "speed", value: 4 }] } } });
  t.check(untimed.inputs?.map((i) => ({ ...i })), [{ type: "param", name: "speed", value: 4 }, { type: "snapshot", label: "point" }]);
  t.end();
});
