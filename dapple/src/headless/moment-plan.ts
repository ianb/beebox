// A manifest moment as the run it names, with no file access: the headless
// runner (`momentRun`, which reads the sibling inputs file) and a browser
// mount that starts at a moment (`attachFigure`'s `moment`, given the file's
// content) replay the same plan.
import type { AcceptsDecl, GesturesDecl, KeysDecl, ParamsDecl } from "../core/tea.js";
import { todayProblem } from "../core/today.js";
import { CliError } from "./errors.js";
import { parseTeaScript, clockOptions } from "./inputs-file.js";
import { startParams } from "./tea-runtime/start-params.js";

/** A named recipe in `dapple.json`: the settings a run starts with, the inputs it replays and where it stops. */
export interface MomentRecipe {
  /** A sibling inputs file. */
  inputs?: string;
  /** The last position the run visits: a tick of a timed figure, a count of inputs for one without time. */
  at?: number;
  seed?: number;
  clock?: { date: string } | { instant: string; zone?: string };
  /** Starting values, before `init`. */
  params?: Record<string, number | boolean | string>;
  reducedMotion?: boolean;
}

/** What the plan reads of a figure: its declarations. */
export interface MomentContract {
  accepts?: AcceptsDecl;
  params: ParamsDecl;
  keys?: KeysDecl;
  gestures?: GesturesDecl;
}

export function fail(detail: string): never {
  throw new CliError({ detail: "dapple.json: " + detail });
}

/** `value` as a record, with only the `allowed` fields when given. */
export function fields(value: unknown, ...[name, allowed]: [string, string[]?]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(name + " must be an object");
  if (allowed) for (const k of Object.keys(value)) if (!allowed.includes(k)) fail(`unknown field ${name}.${k}`);
  return Object.fromEntries(Object.entries(value));
}

function checkClock(value: unknown, name: string): void {
  const clock = fields(value, name + ".clock", ["date", "instant", "zone"]);
  if ("date" in clock) {
    const problem = todayProblem(clock.date);
    if (problem || Object.keys(clock).length !== 1) fail(name + ".clock: " + (problem ?? "date means UTC midnight"));
  } else {
    if (typeof clock.instant !== "string" || ("zone" in clock && typeof clock.zone !== "string")) fail(name + ".clock needs an instant and optional zone");
    clockOptions({ instant: clock.instant, zone: typeof clock.zone === "string" ? clock.zone : undefined }, {});
  }
}

/** A recipe's own fields, as the manifest check and a mount given a recipe both read them. */
export function checkMoment(value: unknown, name: string): void {
  const m = fields(value, name, ["at", "inputs", "seed", "clock", "params", "reducedMotion"]);
  if ("inputs" in m && (typeof m.inputs !== "string" || !/^[^/\\]+\.json$/u.test(m.inputs) || m.inputs === "dapple.json")) fail(name + ".inputs must name a sibling JSON file");
  if ("at" in m && (typeof m.at !== "number" || !Number.isSafeInteger(m.at + 1) || m.at < 0)) fail(name + ".at must be a nonnegative position");
  if ("seed" in m && !Number.isSafeInteger(m.seed)) fail(name + ".seed must be a safe integer");
  if ("reducedMotion" in m && typeof m.reducedMotion !== "boolean") fail(name + ".reducedMotion must be boolean");
  if ("clock" in m) checkClock(m.clock, name);
  if ("params" in m) {
    for (const v of Object.values(fields(m.params, name + ".params"))) {
      if (typeof v !== "boolean" && typeof v !== "string" && !Number.isFinite(v)) fail(name + ".params requires scalar settings");
    }
  }
}

/**
 * The run a moment names: its inputs up to `at`, the horizon, and the settings
 * before `init`. `inputs` is the parsed content of the recipe's inputs file
 * (`undefined` or `[]` when it names none).
 */
export function momentPlan(a: { module: MomentContract; moment: MomentRecipe; name: string; inputs: unknown }) {
  const { module, name, moment: m } = a;
  const script = parseTeaScript(a.inputs === undefined ? [] : a.inputs, module.params);
  const clock = clockOptions(m.clock ?? {}, script);
  if (m.reducedMotion !== undefined && script.reducedMotion !== undefined && m.reducedMotion !== script.reducedMotion) fail("motion differs from recording");
  const initialParams = m.params ?? {};
  startParams(module.params, initialParams);
  const none = module.accepts?.time === "none";
  const at = m.at;
  let inputs = script.inputs;
  if (at !== undefined && none) {
    let i = 0;
    // A snapshot or a rest is an observation, not an action: neither counts.
    inputs = inputs.filter(e => e.type === "snapshot" || e.type === "rest" ? i <= at : ++i <= at);
    if (at > i) fail(name + ".at exceeds the number of inputs");
  } else if (at !== undefined && inputs[0]?.tick !== undefined) inputs = inputs.filter(e => e.tick !== undefined && e.tick <= at);
  return { inputs, ...clock, seed: m.seed ?? 42, initialParams, reducedMotion: m.reducedMotion ?? script.reducedMotion ?? false,
    ...(!none && at !== undefined && { ticks: at + 1 }) };
}
