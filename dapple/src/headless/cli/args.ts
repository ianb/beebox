// Argument shapes `parseArgs` cannot read on its own.
import { parseArgs } from "node:util";
import { failedArguments } from "../run-output.js";
import { todayProblem } from "../../core/today.js";
import { CliError } from "../errors.js";

/**
 * `--scene` takes an optional value: alone it outlines every snapshot,
 * `--scene first` only the first one. Rewritten to `--scene=all` and
 * `--scene=first` so `parseArgs` reads it as a string option.
 */
export function sceneArgs(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (const [i, arg] of argv.entries()) {
    if (arg === "first" && argv[i - 1] === "--scene") continue;
    out.push(arg !== "--scene" ? arg : argv[i + 1] === "first" ? "--scene=first" : "--scene=all");
  }
  return out;
}

/** `--date YYYY-MM-DD` (`u.clock.date`), or undefined when not given; anything else is an error. */
export function dateOption(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const problem = todayProblem(value);
  if (problem !== undefined) throw new CliError({ detail: `--date: ${problem}` });
  return value;
}

const options = {
  check: { type: "boolean" },
  moment: { type: "string" },
  ticks: { type: "string" },
  "input-ms": { type: "string" },
  "rest-limit": { type: "string" },
  inputs: { type: "string" },
  out: { type: "string" },
  seed: { type: "string" },
  date: { type: "string" },
  clock: { type: "string" },
  zone: { type: "string" },
  "tick-rate": { type: "string" },
  fps: { type: "string" },
  every: { type: "string" },
  scale: { type: "string" },
  nearest: { type: "boolean" },
  quality: { type: "string" },
  count: { type: "string" },
  crop: { type: "string" },
  labels: { type: "string" },
  tolerance: { type: "string" },
  "min-area": { type: "string" },
  zoom: { type: "string", multiple: true },
  timing: { type: "boolean" },
  tiles: { type: "boolean" },
  outline: { type: "boolean" },
  svg: { type: "boolean" },
  detail: { type: "boolean" },
  hits: { type: "boolean" },
  ratio: { type: "string" },
  scene: { type: "string" },
  "no-scene-lines": { type: "boolean" },
  note: { type: "string" },
  title: { type: "string" },
  name: { type: "string" },
  "no-typecheck": { type: "boolean" },
} as const;

export function parseCommand() {
  const args = sceneArgs(process.argv.slice(2));
  try {
    // MIGRATION-HINT
    for (const arg of args) {
      if (arg === "--") break;
      const flag = arg.split("=")[0];
      // MIGRATION-HINT
      if (flag === "--events") throw new CliError({ detail: "--events was renamed to --inputs" });
      // MIGRATION-HINT
      if (flag === "--frames") throw new CliError({ detail: "--frames was renamed to --ticks" });
      // MIGRATION-HINT
      if (flag === "--fps" && args[0] === "run") throw new CliError({ detail: "run --fps was renamed to --tick-rate" });
    }
    return parseArgs({ args, allowPositionals: true, options });
  } catch (error) {
    if (args[0] === "run") {
      // Recover just the destination on a bad flag. Never recursively clear
      // a path inferred from an invalid command.
      const { values, positionals } = parseArgs({ args, options, strict: false, allowPositionals: true });
      if (values.out === undefined || typeof values.out === "string") {
        failedArguments({ outDir: values.out ?? "out", sketchPath: positionals[1], inputsPath: typeof values.inputs === "string" ? values.inputs : undefined }, error);
      }
    }
    throw error;
  }
}
