/**
 * bbx source due <Name> --field <f> --within <dur> -- <command>: a clock
 * watch. It reads the stored records (never the site) and runs the command
 * once for each record whose date field falls inside the window, with the
 * record on stdin and `BBX_RECORD_<FIELD>` in the environment. A record is
 * handed over once per date: the delivered (id, date) pairs are kept in the
 * schedule's progress (`progress.ts`), so a daily run reminds once, and a date that moves (a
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

import { isHeld, isTrial, reportHeld, TRIAL_NOTICE, watchEnv } from "./trial.js";
import { createHash } from "node:crypto";
import { boxLocalDay } from "../../../core/box/local-day.js";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { readMarks } from "../../../core/sources/marks.js";
import type { StoredRecord } from "../../../core/sources/state.js";
import { loadStore } from "../../../core/sources/store/core.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { INCONCLUSIVE_EXIT_CODE } from "../../../shared/inconclusive.js";
import { isRecord } from "../../../shared/is-record.js";
import { withDue } from "../../../core/sources/progress.js";
import { handTo, nothingToDo, recordEnv } from "./deliver.js";
import { carryIn, claimEntry, ownsUnnamedCarry, progressFits, saveProgress } from "./progress.js";
import { durationMs, staleLine } from "./freshness.js";

export interface SourceDueOptions {
  field?: string | undefined;
  within?: string | undefined;
  maxAge?: string | undefined;
  orSkip?: boolean | undefined;
  dryRun?: boolean | undefined;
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

/**
 * The last good read did not return it: a returned book, or the site's slip.
 * It waits for the next read. Its delivered key is kept meanwhile, so one that
 * comes back does not remind twice.
 */
const isUnsure = ({ record }: Due): boolean => record.missing !== undefined;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

interface Window {
  /** Now, and the far end of the look-ahead, as instants. */
  now: number;
  until: number;
  /** The same two moments as calendar days in the box's timezone. */
  today: string;
  lastDay: string;
}

/**
 * Whether a date value falls in the window. A timestamp is compared as an
 * instant. A bare date (`2026-12-10`) is a calendar day: it is due from the
 * box's today through the box-local day the window ends on, so it stays due
 * all of its own day and is past the day after.
 */
function inWindow(value: string, window: Window): boolean {
  if (DATE_ONLY.test(value)) return value >= window.today && value <= window.lastDay;
  const time = Date.parse(value);
  return !Number.isNaN(time) && time >= window.now && time <= window.until;
}

/** Active, undismissed records whose `field` is a time from now up to `withinMs` ahead. */
function dueRecords(records: StoredRecord[], { field, window, skip }: { field: string; window: Window; skip: (record: StoredRecord) => boolean }): Due[] {
  const due: Due[] = [];
  for (const record of records) {
    if (record.gone !== undefined || skip(record) || !isRecord(record.data)) continue;
    const value = record.data[field];
    if (typeof value !== "string" || !inWindow(value, window)) continue;
    due.push({ record, key: pairKey(record, value) });
  }
  return due;
}

/** The keys delivered on earlier runs, or an error message. */
async function deliveredKeys(boxRoot: string, { key, env }: { key: string; env: NodeJS.ProcessEnv }): Promise<Set<string> | string> {
  const carry = carryIn(env);
  switch (carry.kind) {
    case "malformed":
      return "this schedule's stored progress is not readable; nothing was handed over. A script in the same schedule may write BBX_CARRY_OUT; give it a schedule of its own";
    case "progress":
      return new Set((carry.progress.due?.[key] ?? "").split(" ").filter((part) => part !== ""));
    case "unnamed":
      return new Set((await ownsUnnamedCarry({ boxRoot, env })) ? carry.text.split("\n").filter((part) => part !== "") : []);
  }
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
  if (source.status === "stopped" && options.dryRun !== true) {
    console.error(`source ${name} is stopped; nothing was handed over`);
    return nothingToDo(env, options.orSkip === true);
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
  const trial = isTrial(options.dryRun);
  if (trial) console.error(TRIAL_NOTICE);
  const childEnv = watchEnv(env, { trial, state });
  const marks = await readMarks(source.paths.marks);
  const dismissed = new Set([...marks].filter(([, list]) => list.includes("dismissed")).map(([id]) => id));
  const nowMs = Date.parse(now);
  const until = nowMs + checked.withinMs;
  const window: Window = { now: nowMs, until, today: await boxLocalDay(boxRoot, new Date(nowMs)), lastDay: await boxLocalDay(boxRoot, new Date(until)) };
  // A record of a target the recipe no longer reads is history: nobody is checking whether it is still true.
  const retired = (record: StoredRecord): boolean => record.target !== undefined && state.meta.targets[record.target]?.unreportedSince !== undefined;
  const due = dueRecords(state.records, { field: checked.field, window, skip: (record) => dismissed.has(record.id) || retired(record) });
  // Its own entry for each field and look-ahead: "two days before" and "a week before" are two reminders.
  const key = `${name}/${checked.field}/${options.within ?? ""}`;
  const delivered = await deliveredKeys(boxRoot, { key, env });
  if (typeof delivered === "string") {
    console.error(`Error: ${delivered}`);
    return 1;
  }
  if (!trial && !(await progressFits({ boxRoot, env }, (progress) => withDue(progress, { key, delivered: due.map((d) => d.key) })))) {
    console.error(`Error: ${due.length} records are due within the window, more than this schedule can remember; use a shorter --within, or a schedule of its own for this command`);
    return 1;
  }
  // Keep only pairs still in the window, so the progress does not grow.
  const kept = due.filter((d) => delivered.has(d.key)).map((d) => d.key);
  if (isHeld(source, options.dryRun)) {
    reportHeld(source, due.filter((d) => !delivered.has(d.key) && !isUnsure(d)).map((d) => d.record));
    return nothingToDo(env, options.orSkip === true);
  }
  if (!trial && !(await claimEntry(env, `due ${key}`))) {
    console.error(`Error: this schedule already ran this reminder over ${name} (the same --field and --within); it needs a schedule of its own`);
    return 2;
  }
  let failed = 0;
  let handed = 0;
  for (const { record, key: pair } of due.filter((d) => !isUnsure(d))) {
    if (delivered.has(pair)) continue;
    handed += 1;
    const code = await handTo(command, { lines: [record], env: childEnv, extraEnv: { BBX_RECORD_ID: record.id, ...recordEnv(record.data) } });
    if (code === 0) kept.push(pair);
    else failed = code;
  }
  await saveProgress({ boxRoot, env: childEnv }, (progress) => withDue(progress, { key, delivered: kept }));
  if (failed !== 0) return failed;
  return handed === 0 ? nothingToDo(env, options.orSkip === true) : 0;
}
