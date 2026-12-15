// Ordered actions plus the run environment captured before init.
import { WallClock, checkedReading, instantMs, type ClockStart } from "../core/wall-clock.js";
import { CliError, InputsFileError } from "./errors.js";
import { parseInputLines } from "./tea-inputs.js";
import type { ScriptEntry } from "./tea-inputs.js";
import { DEFAULT_TODAY, todayProblem } from "../core/today.js";
import type { ParamsDecl } from "../core/tea.js";

/** An inputs file with optional clock, legacy date and motion metadata. */
export interface TeaScript {
  inputs: ScriptEntry[];
  clock?: ClockStart;
  today: string | undefined;
  reducedMotion?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The date of the file's one `today` line, or undefined without one. */
function scriptToday(raw: readonly unknown[]): string | undefined {
  let today: string | undefined;
  for (const [index, entry] of raw.entries()) {
    if (!isRecord(entry) || entry["type"] !== "today") continue;
    const where = `input[${index}]`;
    if (today !== undefined) throw new InputsFileError({ detail: `${where}: a second "today" line; an inputs file has at most one` });
    const extra = Object.keys(entry).filter((key) => key !== "type" && key !== "date");
    if (extra.length > 0) throw new InputsFileError({ detail: `${where}: a "today" line has only "type" and "date"; got ${extra.map((k) => JSON.stringify(k)).join(", ")}` });
    const date = entry["date"];
    const problem = todayProblem(date);
    if (problem !== undefined || typeof date !== "string") throw new InputsFileError({ detail: `${where}: "date": ${problem ?? "not a string"}` });
    today = date;
  }
  return today;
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
  const today = Array.isArray(raw) ? scriptToday(raw) : undefined;
  if (today && clock) throw new InputsFileError({ detail: "cannot combine today and clock-start" });
  if (!clock && inputs.some(e => e.type === "clock" && e.reading)) throw new InputsFileError({ detail: "recorded clock changes need clock-start" });
  return { inputs, today, ...(clock && { clock }), ...(reducedMotion !== undefined && { reducedMotion }) };
}

/**
 * The date a headless run gives `u.clock.date`: `--date`, else the inputs file's
 * `today` line, else `DEFAULT_TODAY`. Both given and different is an error: the
 * recording was made on its date, and a replay on another would not match.
 */
export function runToday(a: { date: string | undefined; recorded: string | undefined }): string {
  const problem = a.date === undefined ? undefined : todayProblem(a.date);
  if (problem !== undefined) throw new CliError({ detail: `--date: ${problem}` });
  if (a.date !== undefined && a.recorded !== undefined && a.date !== a.recorded) {
    throw new CliError({ detail: `--date ${a.date} differs from the inputs file's today line, ${a.recorded}; drop --date to replay the recording, or edit its today line` });
  }
  return a.date ?? a.recorded ?? DEFAULT_TODAY;
}

/** Resolve flags and moment settings before opening a renderer. */
export function clockOptions(
  flags: { date?: string | undefined; instant?: string | undefined; zone?: string | undefined },
  script: Pick<TeaScript, "today" | "clock">,
) {
  const { date, instant, zone } = flags;
  if (script.clock) {
    if (date !== undefined || instant !== undefined || zone !== undefined) throw new CliError({ detail: "cannot override a recorded clock" });
    return { clock: script.clock };
  }
  if (instant !== undefined || zone !== undefined) {
    if (date !== undefined || script.today) throw new CliError({ detail: "--date or recorded today cannot be combined with --clock or --zone" });
    const clock = { instant: instant ?? DEFAULT_TODAY + "T00:00:00Z", zone: zone ?? "UTC" };
    new WallClock("date", clock);
    return { clock };
  }
  return { today: runToday({ date, recorded: script.today }) };
}
