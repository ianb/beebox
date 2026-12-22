/**
 * The child half of `bbx figure run`: import a compiled figure entry, run it
 * with dapple's headless runner (`teaRun`: the scene renderer on Dawn),
 * and print one JSON result line. Runs in
 * its own process so the parent can kill a figure that never returns.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { manifestFacts, momentPlan, NoGpuAdapterError, parseTeaScript, runToday, teaRun, toTeaModule, type LoadedTeaModule, type RunResult, type TeaRunOptions, type TeaScript } from "@ianb/dapple/headless";
import type { ParamsDecl } from "@ianb/dapple";
import { errorMessage } from "../../../shared/error-guards.js";
import { isRecord } from "../../../shared/is-record.js";
import type { FigureJob } from "./run.js";
import { JOB_TOKEN_ENV, type FigureJobFile } from "./run-job.js";
import { POINT_LABEL, writeRunRecord } from "./run-record.js";

/** Bee Box runs every figure with this seed and tick rate, so two runs compare. */
const SEED = 42;
const TICK_RATE = 60;

/** Type `--params` strings by the module's declaration; card defaults pass through for declared, valued params. */
function initialParams(decl: ParamsDecl, job: FigureJob): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries(job.cardDefaults)) {
    const param = decl[name];
    if (param !== undefined && param.type !== "button") out[name] = value;
  }
  for (const [name, raw] of Object.entries(job.overrides)) {
    const param = decl[name];
    // Unknown names and buttons go through as strings; the runner names the problem.
    if (param?.type === "number") out[name] = Number(raw);
    else if (param?.type === "boolean") out[name] = raw === "true" || raw === "1" ? true : raw === "false" || raw === "0" ? false : raw;
    else out[name] = raw;
  }
  return out;
}

/**
 * One warning naming the card params the module does not declare, or none.
 * Such a param sets no control and does not reach this run; a factory may
 * still read it from `figure.params`, so it is reported here, once per run,
 * and not in the browser.
 */
function undeclaredCardParams(decl: ParamsDecl, cardParams: readonly string[]): string[] {
  const missing = cardParams.filter((name) => decl[name] === undefined);
  if (missing.length === 0) return [];
  return [`card params not in the figure's accepts.params: ${missing.join(", ")}. They set no control and are not set in this run; the factory still reads them from figure.params`];
}

class RunOptionsError extends Error {
  constructor(options: { detail: string }) {
    super(options.detail);
    this.name = "RunOptionsError";
  }
}

/**
 * The `teaRun` options for a job: `ticks` only when the caller gave
 * `--ticks` (an untimed figure refuses it, and each kind of time has its own
 * default), the inputs file's recorded clock (else `--date`) and its motion
 * preference, and the host's fixed seed and tick rate.
 */
export function runOptions(a: { module: LoadedTeaModule; job: FigureJob; script: TeaScript }): TeaRunOptions {
  const { module, job, script } = a;
  if (script.clock !== undefined && job.date !== undefined) throw new RunOptionsError({ detail: "--date cannot override the inputs file's clock-start line; drop --date to replay the recording" });
  const time = script.clock === undefined ? { today: runToday(job.date) } : { clock: script.clock };
  return {
    module,
    sketchPath: job.sketchPath,
    outDir: job.outDir,
    ...(job.ticks === undefined ? {} : { ticks: job.ticks }),
    seed: SEED,
    ...time,
    ...(script.reducedMotion === undefined ? {} : { reducedMotion: script.reducedMotion }),
    tickRate: TICK_RATE,
    every: job.every,
    snapshotsOnly: job.snapshotsOnly,
    inputs: script.inputs,
    inputsPath: job.inputs,
    initialParams: initialParams(module.params, job),
    scene: job.scene,
  };
}

/**
 * The options that replay a saved state (`--at`): its own seed, starting params,
 * clock, motion and inputs, up to its position, then one labeled snapshot there
 * with the point ringed.
 */
export function stateOptions(a: { module: LoadedTeaModule; job: FigureJob; state: NonNullable<FigureJob["state"]> }): TeaRunOptions {
  const { module, job, state } = a;
  const { seed, at, params, inputs } = state.recording;
  const snapshot = { type: "snapshot", label: POINT_LABEL, ...(module.accepts?.time === "none" ? {} : { tick: at }) };
  const plan = momentPlan({ module, moment: { seed, at, params }, name: "figure state", inputs: [...inputs, snapshot] });
  return { module, sketchPath: job.sketchPath, outDir: job.outDir, tickRate: TICK_RATE, every: job.every, snapshotsOnly: job.snapshotsOnly, inputsPath: undefined, scene: job.scene, ...plan, mark: [state.point.x, state.point.y] };
}

/**
 * The library's capture when no snapshot ran (`snapshotsOnly`): the last
 * position, with no label. Only that capture is marked, and only when the
 * script holds no snapshot (a `rest` or `advance` entry asks for one too); an unlabeled `d.snapshot()` on the last position
 * looks the same and is marked too.
 */
function fallbackCapture(options: TeaRunOptions, result: RunResult): RunResult["captures"][number] | undefined {
  if (options.snapshotsOnly !== true || options.inputs.some((entry) => entry.type === "snapshot" || entry.type === "rest" || entry.type === "advance")) return undefined;
  const last = result.inputsRun ?? result.ticksRun - 1;
  const capture = result.captures.at(-1);
  return capture !== undefined && capture.tick === last && capture.labels.length === 0 && result.captures.every((c) => c.labels.length === 0) ? capture : undefined;
}

/**
 * The error line for a run that threw. No GPU adapter is the host's problem,
 * not the figure's, so its text says to ask the boxholder.
 */
export function runErrorText(error: unknown): string {
  if (error instanceof NoGpuAdapterError) {
    return "no GPU adapter: Dawn found no GPU it can use here. Possible causes: no Vulkan driver is installed (on Linux, Mesa's mesa-vulkan-drivers), the driver does not load inside the box's sandbox, or the driver rejects this machine. Ask the boxholder; rewriting the figure will not help.";
  }
  return errorMessage(error);
}

function isJob(value: unknown): value is FigureJobFile {
  return isRecord(value) && typeof value["compiled"] === "string" && typeof value["outDir"] === "string";
}

/** The refusal for a call that did not come from `figure run`. */
export const INTERNAL_REFUSAL = "`run-one` is internal: run `bbx figure run <card>`";

/** This process's peak resident memory so far, in bytes (`maxRSS` is in KB, on Linux and macOS). */
function peakBytes(): number {
  return process.resourceUsage().maxRSS * 1024;
}

const print = (line: Record<string, unknown>): void => {
  process.stdout.write(`${JSON.stringify(line)}\n`);
};

/** The job's figure module, or the error line already printed. */
async function importEntry(job: FigureJobFile): Promise<Record<string, unknown> | undefined> {
  let imported: unknown;
  try {
    imported = await import(pathToFileURL(job.compiled).href);
  } catch (error) {
    const hint = /is not defined/u.test(errorMessage(error)) ? " (browser-only code such as window, document or matchMedia must stay inside the default export's factory)" : "";
    print({ errors: [`loading the entry failed: ${errorMessage(error)}${hint}`], peakBytes: peakBytes() });
    return undefined;
  }
  if (isRecord(imported)) return imported;
  print({ errors: ["the entry has no exports"], peakBytes: peakBytes() });
  return undefined;
}

/**
 * Run the job in `jobFile`; prints `{ transcript?, ticksRun?, inputsRun?, imageCount?, captures?, facts?, errors, warnings?, peakBytes? }`
 * as the last stdout line. `transcript` is present only for a run that wrote a real one: a run that failed in
 * setup leaves only dapple's stub, which must not replace a previous output. `facts` are the manifest's generated fields.
 */
export async function runFigureOne(jobFile: string): Promise<void> {
  const parsed: unknown = JSON.parse(await fs.readFile(jobFile, "utf8"));
  if (!isJob(parsed)) {
    print({ errors: ["figure run-one: malformed job file"] });
    return;
  }
  // Handshake variable set only by runFigureJob for its own child; not configuration, so it bypasses lib/env.ts.
  const token = process.env[JOB_TOKEN_ENV];
  if (token === undefined || token === "" || parsed.token !== token) {
    print({ errors: [INTERNAL_REFUSAL] });
    return;
  }
  const job = parsed;
  const imported = await importEntry(job);
  if (imported === undefined) return;
  // Named before the run, so a run that fails (no GPU) still reports them.
  let warnings: string[] = [];
  let facts: ReturnType<typeof manifestFacts> | undefined;
  try {
    const module = toTeaModule(imported);
    facts = manifestFacts(module);
    warnings = undeclaredCardParams(module.params, job.cardParams);
    const raw: unknown = job.inputs === undefined ? [] : JSON.parse(await fs.readFile(job.inputs, "utf8"));
    const options = job.state === undefined ? runOptions({ module, job, script: parseTeaScript(raw, module.params) }) : stateOptions({ module, job, state: job.state });
    const result = await teaRun(options);
    const fallback = fallbackCapture(options, result);
    const captures = result.captures.map((c) => ({ ...c, ...(c === fallback ? { fallback: true } : {}) }));
    // Beside the transcript, for `bbx figure diff`: the captures by label, with each image's file in this folder (format 1's field names).
    await writeRunRecord(job.outDir, { format: 1, entry: job.sketchPath, framesRun: result.inputsRun ?? result.ticksRun, ok: result.errors.length === 0 && result.errorLines.length === 0, captures: result.captures.map((c) => ({ frame: c.tick, labels: c.labels, file: path.basename(c.file), fallback: c === fallback })) });
    print({
      transcript: result.transcriptPath,
      ticksRun: result.ticksRun,
      ...(result.inputsRun === undefined ? {} : { inputsRun: result.inputsRun }),
      imageCount: result.imageCount,
      captures,
      facts,
      errors: [...result.errors, ...result.errorLines],
      warnings: [...warnings, ...result.warnLines],
      peakBytes: peakBytes(),
    });
  } catch (error) {
    // No adapter: the runner wrote a full transcript (its header and the failure line) before it threw.
    const transcript = error instanceof NoGpuAdapterError ? { transcript: error.transcriptPath } : {};
    print({ ...transcript, ...(facts === undefined ? {} : { facts }), errors: [runErrorText(error)], warnings, peakBytes: peakBytes() });
  }
}
