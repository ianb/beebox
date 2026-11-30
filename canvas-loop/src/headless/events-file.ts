// An events file whole: its events (tea-events.ts) and its `today` line, the
// `u.today` a recording was made with, which the browser recorder writes first.
// `{ "type": "today", "date": "YYYY-MM-DD" }` has no frame; a file has at most
// one. A file without one replays on `--date` or `DEFAULT_TODAY`.
import { CliError, EventScriptError } from "./errors.js";
import { parseEventLines } from "./tea-events.js";
import type { TeaScriptEvent } from "./tea-events.js";
import { DEFAULT_TODAY, todayProblem } from "../core/today.js";
import type { ParamsDecl } from "../core/tea.js";

/** An events file: its events, and the date its `today` line names, if it has one. */
export interface TeaScript {
  events: TeaScriptEvent[];
  today: string | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The date of the file's one `today` line, or undefined without one. */
function scriptToday(raw: readonly unknown[]): string | undefined {
  let today: string | undefined;
  for (const [index, entry] of raw.entries()) {
    if (!isRecord(entry) || entry["type"] !== "today") continue;
    const where = `event[${index}]`;
    if (today !== undefined) throw new EventScriptError({ detail: `${where}: a second "today" line; an events file has at most one` });
    const extra = Object.keys(entry).filter((key) => key !== "type" && key !== "date");
    if (extra.length > 0) throw new EventScriptError({ detail: `${where}: a "today" line has only "type" and "date"; got ${extra.map((k) => JSON.stringify(k)).join(", ")}` });
    const date = entry["date"];
    const problem = todayProblem(date);
    if (problem !== undefined || typeof date !== "string") throw new EventScriptError({ detail: `${where}: "date": ${problem ?? "not a string"}` });
    today = date;
  }
  return today;
}

/** Validate an events file against the sketch's param declaration: its events (as `parseTeaEvents` reads them) and its `today` line. */
export function parseTeaScript(raw: unknown, decl: ParamsDecl): TeaScript {
  const events = parseEventLines(raw, decl);
  return { events, today: Array.isArray(raw) ? scriptToday(raw) : undefined };
}

/**
 * The date a headless run gives `u.today`: `--date`, else the events file's
 * `today` line, else `DEFAULT_TODAY`. Both given and different is an error: the
 * recording was made on its date, and a replay on another would not match.
 */
export function runToday(a: { date: string | undefined; recorded: string | undefined }): string {
  const problem = a.date === undefined ? undefined : todayProblem(a.date);
  if (problem !== undefined) throw new CliError({ detail: `--date: ${problem}` });
  if (a.date !== undefined && a.recorded !== undefined && a.date !== a.recorded) {
    throw new CliError({ detail: `--date ${a.date} differs from the events file's today line, ${a.recorded}; drop --date to replay the recording, or edit its today line` });
  }
  return a.date ?? a.recorded ?? DEFAULT_TODAY;
}
