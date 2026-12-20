// The checks of a run's script before anything is opened: shared by the headless
// runner and a browser mount that starts at a moment, so it names only what the
// checks read (no recorder, no device).
import { DEFAULT_TODAY, todayProblem } from "../../core/today.js";
import { CliError } from "../errors.js";
import { WallClock, type ClockStart } from "../../core/wall-clock.js";
import { checkActions } from "../input-gate.js";
import type { ScriptEntry } from "../tea-inputs.js";
import type { LoadedTeaModule } from "../tea-load.js";
import type { SizeExport } from "../../core/figure-size.js";
import { runSize } from "./start-params.js";

/** What the checks read of a run's options. */
export interface RunCheck {
  module: Pick<LoadedTeaModule, "accepts" | "keys" | "gestures" | "params"> & { size?: SizeExport | undefined };
  initialParams?: Readonly<Record<string, number | boolean | string>> | undefined;
  ticks?: number | undefined;
  restLimit?: number | undefined;
  inputMs?: number | undefined;
  today?: string | undefined;
  clock?: ClockStart | { instant: string; zone: string } | undefined;
  tickRate: number;
  inputs: readonly ScriptEntry[];
}

/** Check the whole script before the first attempt to acquire a device. */
export function validateRun(options: RunCheck): void {
  const { module } = options;
  if (!(Number.isFinite(options.tickRate) && options.tickRate > 0)) throw new CliError({ detail: `tickRate must be a positive number (got ${options.tickRate}): divide the tick number by the tick rate to get seconds` });
  const todayWrong = options.today === undefined ? undefined : todayProblem(options.today);
  if (todayWrong !== undefined) throw new CliError({ detail: `today: ${todayWrong}` });
  const clock = runClock(options);
  for (const e of options.inputs) if (e.type === "clock") clock?.sample(e);
  checkActions(module, options.inputs);
  // A size function that throws or returns a bad size stops the run here, before a device opens.
  runSize(options);
  validatePositions(options);
}

function validatePositions(options: RunCheck): void {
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

export function runClock(options: RunCheck): WallClock | undefined {
  const grain = options.module.accepts?.clock;
  if (options.clock && options.today !== undefined) throw new CliError({ detail: "cannot combine clock and today" });
  if (!grain && options.clock && "reading" in options.clock) throw new CliError({ detail: "recorded clock requires accepts.clock" });
  return grain ? new WallClock(grain, options.clock ?? { instant: (options.today ?? DEFAULT_TODAY) + "T00:00:00Z", zone: "UTC" }) : undefined;
}
