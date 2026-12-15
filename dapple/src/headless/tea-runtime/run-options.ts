import { DEFAULT_TODAY, todayProblem } from "../../core/today.js";
import { CliError } from "../errors.js";
import { WallClock, type ClockStart } from "../../core/wall-clock.js";
import { checkActions } from "../input-gate.js";
// The options of one headless run (`teaRun`): what the CLI, `examples check`,
// Bee Box's `bbx figure run` and the tests pass.
import type { GpuHandle } from "../../device/open.js";
import type { Zoom } from "../recorder/zoom.js";
import type { ScriptEntry } from "../tea-inputs.js";
// Type-only: the loader owns LoadedTeaModule (see tea-load.ts for why it
// lives there and not here).
import type { LoadedTeaModule } from "../tea-load.js";

export interface TeaRunOptions {
  module: LoadedTeaModule;
  sketchPath: string;
  outDir: string;
  /** Exact simulated horizon. Omit for the mode's default. */
  ticks?: number;
  /** Maximum deliveries per automatic or explicit wait for rest. */
  restLimit?: number;
  /** Spacing for the audio track of an untimed sequence. */
  inputMs?: number;
  seed: number;
  /** `u.clock.date`, `"YYYY-MM-DD"` (`--date`, or the inputs file's `today` line: `runToday`). Default `DEFAULT_TODAY`. */
  today?: string;
  clock?: ClockStart | { instant: string; zone: string };
  /** Fixed for the run, visible only with accepts.motion. */
  reducedMotion?: boolean;
  tickRate: number;
  every: number;
  /** Capture only snapshot ticks (and every `every`-th), or the last tick when there is no snapshot: `RecorderDeps.snapshotsOnly`. */
  snapshotsOnly?: boolean;
  /** Regions to write as enlarged crops beside every snapshot (`--zoom`). */
  zooms?: readonly Zoom[];
  /** Add a timing summary line to the transcript (`--timing`); the scene renderer adds its counts per snapshot. */
  timing?: boolean;
  /** Every symbol through kept tiles, never meshes (`--tiles`), to compare the paths. */
  tiles?: boolean;
  /** Outline debug boxes, controls, clips and placed symbols over each image (`--outline`). */
  outline?: boolean;
  /** Scene renderer: report where each snapshot's drawing is spent, by figure line and symbol (`--detail`). */
  detail?: boolean;
  /** Also write each snapshot as SVG, from the same scene (`--svg`). */
  svg?: boolean;
  svgMetadata?: { title?: string; description?: string };
  /** Draw what a click at each integer point would hit over each snapshot, with a line of each name's area (`--hits`). */
  hits?: boolean;
  inputs: readonly ScriptEntry[];
  inputsPath: string | undefined;
  /** Start params other than the declared defaults (checked against the declaration). */
  initialParams?: Readonly<Record<string, number | boolean | string>>;
  /** Scene renderer: device pixels per canvas pixel (`--ratio`, default 1). */
  ratio?: number;
  /** Scene renderer: write each snapshot's scene outline (true), only the first one's ("first"), or none (`--scene`). */
  scene?: boolean | "first";
  /** With `scene`, end each node's line with `@file:line`, where the figure made it (default true; `--no-scene-lines` turns it off). */
  sceneLines?: boolean;
  /** Scene renderer, tests: open the GPU device another way. Default: the process's one device. */
  openGpu?: () => Promise<GpuHandle | undefined>;
  /** A slow run's progress (`120/700 ticks, 30 s`), given every `PROGRESS_EVERY_MS` once the run has taken that long; the CLI writes it to stderr. */
  progress?: (line: string) => void;
}

/** Check the whole script before the first attempt to acquire a device. */
export function validateRun(options: TeaRunOptions): void {
  const { module } = options;
  if (!(Number.isFinite(options.tickRate) && options.tickRate > 0)) throw new CliError({ detail: `tickRate must be a positive number (got ${options.tickRate}): divide the tick number by the tick rate to get seconds` });
  const todayWrong = options.today === undefined ? undefined : todayProblem(options.today);
  if (todayWrong !== undefined) throw new CliError({ detail: `today: ${todayWrong}` });
  const clock = runClock(options);
  for (const e of options.inputs) if (e.type === "clock") clock?.sample(e);
  checkActions(module, options.inputs);
  validatePositions(options);
}

function validatePositions(options: TeaRunOptions): void {
  const { module, inputs, ticks, restLimit } = options;
  if (ticks !== undefined && (!Number.isSafeInteger(ticks) || ticks < 1)) throw new CliError({ detail: "--ticks must be a positive safe integer" });
  if (restLimit !== undefined && (!Number.isSafeInteger(restLimit) || restLimit < 1)) throw new CliError({ detail: "--rest-limit must be a positive safe integer" });
  const none = module.accepts?.time === "none";
  if (options.inputMs !== undefined && (!none || !Number.isSafeInteger(options.inputMs) || options.inputMs < 1)) throw new CliError({ detail: "--input-ms requires an untimed run and a positive whole number of milliseconds" });
  if (none && ticks !== undefined) throw new CliError({ detail: "this figure has no time. Omit --ticks and use an ordered sequence." });
  validateSteps({ inputs, none, ticks });
}

function validateSteps({ inputs, none, ticks }: { inputs: readonly ScriptEntry[]; none: boolean; ticks: number | undefined }): void {
  const timeline = inputs[0]?.tick !== undefined;
  for (const [i, e] of inputs.entries()) {
    const error = (detail: string): never => { throw new CliError({ detail: `input[${i}]: ${detail}` }); };
    if ((e.tick !== undefined) !== timeline) error("cannot mix a timeline and a sequence");
    if (none && timeline) error(`${e.type} at tick ${e.tick}: this figure has no time. Remove the tick field from every entry to use an ordered sequence.`);
    if (none && e.type === "advance") error(`advance by ${e.ticks} ticks: this figure has no time. Replace this entry with ${JSON.stringify({ type: "snapshot", label: e.label })} to capture the current drawing.`);
    if (e.tick !== undefined && (e.tick < 0 || !Number.isSafeInteger(e.tick + 1) || e.tick >= (ticks ?? Infinity))) error(`tick ${e.tick} lies outside the run. Extend --ticks to at least ${e.tick + 1}.`);
    if (e.type === "advance" && (!Number.isSafeInteger(e.ticks) || e.ticks < 1)) error("advance needs a positive safe integer number of ticks");
  }
}

export function runClock(options: TeaRunOptions): WallClock | undefined {
  const grain = options.module.accepts?.clock;
  if (options.clock && options.today !== undefined) throw new CliError({ detail: "cannot combine clock and today" });
  if (!grain && options.clock && "reading" in options.clock) throw new CliError({ detail: "recorded clock requires accepts.clock" });
  return grain ? new WallClock(grain, options.clock ?? { instant: (options.today ?? DEFAULT_TODAY) + "T00:00:00Z", zone: "UTC" }) : undefined;
}
