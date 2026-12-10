/**
 * bbx source due <Name> --field <f> --within <dur> -- <command>: a clock
 * watch. It reads the stored records (never the site) and runs the command
 * once for each record whose date field falls inside the window, with the
 * record on stdin and `BBX_RECORD_<FIELD>` in the environment. A record is
 * handed over once per date: the delivered (id, date) pairs are this
 * schedule's carry, so a daily run reminds once, and a date that moves (a
 * renewed book) reminds again. A command that fails leaves its record
 * undelivered for the next run.
 *
 * `--max-age` is the "cannot tell" guard: when the source was last read
 * longer ago than that, exit 3 with an `Inconclusive:` line and run nothing.
 *
 * Exit codes: 0 handled; 75 under `--or-skip` when nothing was due; 3 cannot
 * tell; 2 a usage error; 1 an unknown source; else the failed command's own.
 * See plan:web-data-sources (Track C, clock watches).
 */

import { createHash } from "node:crypto";
import { MEMORY_ENV } from "../../../core/schedule/memory.js";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { readMarks } from "../../../core/sources/marks.js";
import type { StoredRecord } from "../../../core/sources/state.js";
import { loadStore } from "../../../core/sources/store/core.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { INCONCLUSIVE_EXIT_CODE } from "../../../shared/inconclusive.js";
import { isRecord } from "../../../shared/is-record.js";
import { handTo, nothingToDo, recordEnv, saveCarry } from "./deliver.js";
import { durationMs, staleLine } from "./freshness.js";

export interface SourceDueOptions {
  field?: string | undefined;
  within?: string | undefined;
  maxAge?: string | undefined;
  orSkip?: boolean | undefined;
}

export interface SourceDueInput {
  name: string;
  command: string[];
  options: SourceDueOptions;
  env: NodeJS.ProcessEnv;
}

/** The delivered-pair key: short, so a few hundred fit the 4 KB carry. */
function pairKey(record: StoredRecord, date: string): string {
  return createHash("sha256").update(`${record.id}\n${date}`).digest("hex").slice(0, 12);
}

interface Due {
  record: StoredRecord;
  key: string;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HOUR_MS = 3_600_000;
/** The most records one run hands over: their keys must fit the 4 KB schedule carry. */
const MAX_DUE = 300;

/**
 * The span of time a date value covers. A timestamp is an instant. A bare
 * date (`2026-12-10`) is a day in the site's own zone, which the record does
 * not carry, so it covers that calendar day in every zone: from 12 hours
 * before UTC midnight to 14 hours after the UTC day ends. It stays due
 * through its own day wherever the box is.
 */
function dateSpan(value: string): { from: number; to: number } | null {
  const time = Date.parse(value);
  if (Number.isNaN(time)) return null;
  return DATE_ONLY.test(value) ? { from: time - 12 * HOUR_MS, to: time + 38 * HOUR_MS } : { from: time, to: time };
}

/** Active, undismissed records whose `field` is a time from now up to `withinMs` ahead. */
function dueRecords(records: StoredRecord[], { field, now, withinMs, dismissed }: { field: string; now: number; withinMs: number; dismissed: Set<string> }): Due[] {
  const due: Due[] = [];
  for (const record of records) {
    if (record.gone !== undefined || dismissed.has(record.id) || !isRecord(record.data)) continue;
    const value = record.data[field];
    if (typeof value !== "string") continue;
    const span = dateSpan(value);
    if (span === null || span.to < now || span.from > now + withinMs) continue;
    due.push({ record, key: pairKey(record, value) });
  }
  return due;
}

/** The validated options, or a usage message. */
function check(options: SourceDueOptions, command: string[]): { field: string; withinMs: number; maxAgeMs: number | undefined } | string {
  if (options.field === undefined) return "give --field <name>: the record's date field";
  const withinMs = options.within === undefined ? null : durationMs(options.within);
  if (withinMs === null) return "give --within <duration>: how far ahead to look, such as 2d";
  const maxAgeMs = options.maxAge === undefined ? undefined : durationMs(options.maxAge);
  if (maxAgeMs === null) return `--max-age takes a duration such as 2d (got "${options.maxAge ?? ""}")`;
  if (command.length === 0) return "give the command to run after --";
  return { field: options.field, withinMs, maxAgeMs };
}

export async function runSourceDue(boxRoot: string, { name, command, options, env }: SourceDueInput): Promise<number> {
  const checked = check(options, command);
  if (typeof checked === "string") {
    console.error(`Error: ${checked}`);
    return 2;
  }
  let source;
  try {
    source = await loadSource(boxRoot, name);
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
  const state = await loadStore(source.paths.storeDir);
  const now = getBoxTimeISO(boxRoot);
  if (checked.maxAgeMs !== undefined) {
    const stale = staleLine(name, { meta: state.meta, now, maxAgeMs: checked.maxAgeMs });
    if (stale !== null) {
      console.error(stale);
      return INCONCLUSIVE_EXIT_CODE;
    }
  }
  const marks = await readMarks(source.paths.marks);
  const dismissed = new Set([...marks].filter(([, list]) => list.includes("dismissed")).map(([id]) => id));
  const due = dueRecords(state.records, { field: checked.field, now: Date.parse(now), withinMs: checked.withinMs, dismissed });
  if (due.length > MAX_DUE) {
    console.error(`Error: ${due.length} records are due within the window, more than the ${MAX_DUE} one watch can track; use a shorter --within`);
    return 1;
  }
  const delivered = new Set((env[MEMORY_ENV.carryIn] ?? "").split("\n").filter((key) => key !== ""));
  // Keep only pairs still in the window, so the carry does not grow.
  const kept = due.filter((d) => delivered.has(d.key)).map((d) => d.key);
  let failed = 0;
  let handed = 0;
  for (const { record, key } of due) {
    if (delivered.has(key)) continue;
    handed += 1;
    const code = await handTo(command, { lines: [record], env, extraEnv: { BBX_RECORD_ID: record.id, ...recordEnv(record.data) } });
    if (code === 0) kept.push(key);
    else failed = code;
  }
  await saveCarry(env, kept.join("\n"));
  if (failed !== 0) return failed;
  return handed === 0 ? nothingToDo(env, options.orSkip === true) : 0;
}
