// Ordered actions plus the run environment captured before init.
import { WallClock, checkedReading, instantMs, type ClockStart } from "../core/wall-clock.js";
import { CliError, InputsFileError } from "./errors.js";
import { parseInputLines } from "./tea-inputs.js";
import type { ScriptEntry } from "./tea-inputs.js";
import { DEFAULT_TODAY, todayProblem } from "../core/today.js";
import type { ParamsDecl } from "../core/tea.js";

/** An inputs file with optional clock and motion metadata. */
export interface TeaScript {
  inputs: ScriptEntry[];
  clock?: ClockStart;
  reducedMotion?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Read environment metadata separately from ordered inputs. */
export function parseTeaScript(raw: unknown, decl: ParamsDecl): TeaScript {
  let clock: ClockStart | undefined;
  let reducedMotion: boolean | undefined;
  const actions: unknown = !Array.isArray(raw) ? raw : raw.filter((entry: unknown) => {
    if (isRecord(entry) && entry["type"] === "clock-start") {
      const { instant, zone, reading } = entry;
      if (clock || typeof instant !== "string" || typeof zone !== "string" || Object.keys(entry).length !== 4) {
        throw new InputsFileError({ detail: "expected one clock-start with instant, zone and reading" });
      }
      instantMs(instant);
      clock = { instant, zone, reading: checkedReading(reading) };
      return false;
    }
    if (!isRecord(entry) || entry["type"] !== "motion") return true;
    if (reducedMotion !== undefined || typeof entry["reduced"] !== "boolean" || Object.keys(entry).length !== 2) {
      throw new InputsFileError({ detail: 'expected one motion line with a boolean "reduced" field' });
    }
    reducedMotion = entry["reduced"];
    return false;
  });
  const inputs = parseInputLines(actions, decl);
  if (!clock && inputs.some(e => e.type === "clock" && e.reading)) throw new InputsFileError({ detail: "recorded clock changes need clock-start" });
  return { inputs, ...(clock && { clock }), ...(reducedMotion !== undefined && { reducedMotion }) };
}

/** The date a headless run gives `u.clock.date` without a clock: `--date`, else `DEFAULT_TODAY`. */
export function runToday(date: string | undefined): string {
  const problem = date === undefined ? undefined : todayProblem(date);
  if (problem !== undefined) throw new CliError({ detail: `--date: ${problem}` });
  return date ?? DEFAULT_TODAY;
}

/** Resolve flags and moment settings before opening a renderer. */
export function clockOptions(
  flags: { date?: string | undefined; instant?: string | undefined; zone?: string | undefined },
  script: Pick<TeaScript, "clock">,
) {
  const { date, instant, zone } = flags;
  if (script.clock) {
    if (date !== undefined || instant !== undefined || zone !== undefined) throw new CliError({ detail: "cannot override a recorded clock" });
    return { clock: script.clock };
  }
  if (instant !== undefined || zone !== undefined) {
    if (date !== undefined) throw new CliError({ detail: "--date cannot be combined with --clock or --zone" });
    const clock = { instant: instant ?? DEFAULT_TODAY + "T00:00:00Z", zone: zone ?? "UTC" };
    new WallClock("date", clock);
    return { clock };
  }
  return { today: runToday(date) };
}
