// Set up the headless surface and run one deterministic fold at a time.
import { withRunOutput } from "../run-output.js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError } from "../errors.js";
import { guardParams, startParams } from "./guards.js";
import { TickRecorder } from "../recorder/tick-recorder.js";
import type { RunResult } from "../recorder/tick-recorder.js";
import { runtimeModule } from "../tea-load.js";
import { renderTranscript } from "../transcript.js";
import type { CanvasSize, ParamsDecl, ParamValues } from "../../core/tea.js";
import type { TickSurface } from "../tick-surface.js";
import { NoGpuAdapterError } from "../../scene/errors.js";
import type { PixelsVersion } from "../../scene/nodes.js";
import { validateRun, type TeaRunOptions } from "./run-options.js";
import { TeaRunner, runMeta } from "./fold.js";

const DEFAULT_SIZE: CanvasSize = { width: 400, height: 300 };

export type { TeaRunOptions };

/** A run is in progress in this process (its guards and console capture are process-wide). */
let running = false;

/** The scene surface; undefined when Dawn finds no GPU adapter. */
async function openSurface(options: TeaRunOptions, a: { recorder: TickRecorder; getParams: () => ParamValues<ParamsDecl>; images: Map<string, PixelsVersion> }): Promise<TickSurface | undefined> {
  const { module } = options;
  const size = module.size ?? DEFAULT_SIZE;
  const common = { ...size, host: a.recorder, decl: module.params, getParams: a.getParams, images: a.images, imageNames: Object.keys(module.images ?? {}), outline: options.outline === true, svg: options.svg === true, svgMetadata: options.svgMetadata, hits: options.hits === true };
  // Loaded only here: the scene surface opens Dawn, a native module (`webgpu`).
  const { openSceneSurface } = await import("../scene/surface.js");
  return openSceneSurface({
    ...common, untimed: module.accepts?.time === "none",
    seed: options.seed,
    ratio: options.ratio ?? 1,
    scene: options.scene ?? false,
    detail: options.detail === true,
    sceneLines: options.sceneLines ?? true,
    timing: options.timing === true, tiles: options.tiles === true,
    ...(options.openGpu === undefined ? {} : { openGpu: options.openGpu }),
  });
}

/** No adapter: write the transcript (its header and the failure line), then throw `NoGpuAdapterError` naming it. */
function noAdapter(options: TeaRunOptions): never {
  const transcriptPath = join(options.outDir, "transcript.md");
  const error = new NoGpuAdapterError({ transcriptPath });
  writeFileSync(transcriptPath, renderTranscript(runMeta(options, { adapter: undefined }), [{ kind: "error", tick: undefined, step: "setup", text: `${error.name}: ${error.message}`, at: [] }]));
  throw error;
}

/**
 * Run a TEA figure module through the deterministic fold loop and write out/.
 * A step that throws ends the run: its line is in the transcript and in
 * `RunResult.errors`. Throws for bad options (a starting param the figure
 * would not show) and, after writing the transcript, `NoGpuAdapterError`.
 */
export async function teaRun(options: TeaRunOptions): Promise<RunResult> {
  if (running) throw new CliError({ detail: "teaRun is already running in this process" });
  return withRunOutput(options, () => runPrepared(options));
}

/** The CLI has already prepared the destination before checking and importing the figure. */
export async function runPrepared(options: TeaRunOptions): Promise<RunResult> {
  if (running) throw new CliError({ detail: "teaRun is already running in this process: a run captures the process's console until it ends, so runs go one at a time (await the first, or use a child process)" });
  running = true;
  try {
    const module = runtimeModule(options.module);
    options = { ...options, module, inputs: options.inputs.map((entry) => ({ ...entry })) };
    validateRun(options);
    const state = { params: guardParams(module.params, startParams(module.params, options.initialParams ?? {})) };
    const ratio = options.ratio ?? 1;
    const recorder = new TickRecorder({ outDir: options.outDir, ticks: options.ticks ?? 0, untimed: module.accepts.time === "none", every: options.every, ratio, ...(options.snapshotsOnly === true ? { snapshotsOnly: true } : {}), ...(options.zooms === undefined ? {} : { zooms: options.zooms }) });
    const images = new Map<string, PixelsVersion>();
    const surface = await openSurface(options, { recorder, getParams: () => state.params, images });
    if (surface === undefined) noAdapter(options);
    let runner: TeaRunner;
    try {
      runner = new TeaRunner(options, { recorder, state, surface, images });
    } catch (error) {
      surface.close();
      throw error;
    }
    return await runner.run();
  } finally {
    running = false;
  }
}
