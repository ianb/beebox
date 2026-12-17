/**
 * bbx source watch <Name> -- <command>: the form a scheduled watch uses.
 *
 * It reads its position (how far it got in the change log) from the
 * schedule's progress (`progress.ts`), pipes the later change lines to the
 * command's stdin, and saves the new position only when the command exits 0.
 * So a command that fails sees the same lines on the next run: delivery is at
 * least once. The scheduler keeps any carry a run wrote whatever the run's
 * outcome, so `watch` alone writes the position, and the command's
 * environment does not contain `BBX_CARRY_OUT`.
 *
 * A watch's first run (no position) passes only the changes made since its
 * schedule card was created, so a new watch does not replay history and does
 * not lose a change that lands before its first tick. Run outside a schedule
 * (no card to date it by), a first run passes nothing. `--after <position>`
 * passes nothing up to that position. When the position does not fit the log
 * (pruned changes, a rebuilt store), it says so on stderr and in the run
 * summary.
 *
 * `--match <text>` passes only record changes whose data contains the text
 * (case ignored; `field=text` tests one top-level field; repeat it for any
 * of several). `--each` runs the
 * command once per change, with the line on stdin and its parts in the
 * environment (`BBX_CHANGE_KIND`, `BBX_CHANGE_ID`, `BBX_CHANGE_TARGET`, and
 * `BBX_RECORD_<FIELD>` for each top-level text or number field), so a watch
 * needs no JSON tool. Under `--each` the position moves past each change the
 * command handled, and stops at the first one it failed on. `--max <n>`
 * bounds what one run passes (`flood.ts`).
 *
 * Exit codes: the command's own; 75 under `--or-skip` when there was nothing
 * to pass; 2 a usage error, or a second watch over one source in one
 * schedule; 1 malformed progress or an unknown source. See
 * plan:web-data-sources (Track C) and plan:source-runs-and-readers.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { MEMORY_ENV } from "../../../core/schedule/memory.js";
import { BOX_DIRS } from "../../../lib/paths/core.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { reportRunSummary } from "../../../core/schedule/summary.js";
import { loadSource, SourceNotFoundError, type DeclaredSource } from "../../../core/sources/declare.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { isHeld, isTrial, reportHeld, somethingToTry, TRIAL_NOTICE, watchEnv } from "./trial.js";
import type { Change } from "../../../core/sources/state.js";
import { formatPosition, gapText, parsePosition, resolvePosition, type LogExtent, type Position, type PositionGap } from "../../../core/sources/position.js";
import { withWatch, type WatchProgress } from "../../../core/sources/progress.js";
import { boxNoticeSender } from "../../../core/sources/respond/send.js";
import type { SendNotice } from "../../../core/sources/respond/deliver.js";
import { loadStore, readChanges } from "../../../core/sources/store/core.js";
import { isRecord } from "../../../shared/is-record.js";
import { routedSender } from "../../lib/notify-route.js";
import { parseKinds } from "./changes.js";
import { handTo, nothingToDo, recordEnv } from "./deliver.js";
import { heldText, holdWatch, isOverLimit, watchLimit } from "./flood.js";
import { carryIn, claimEntry, ownsUnnamedCarry, progressFits, saveProgress } from "./progress.js";

export interface SourceWatchOptions {
  kind: string[];
  match: string[];
  each?: boolean | undefined;
  orSkip?: boolean | undefined;
  dryRun?: boolean | undefined;
  after?: string | undefined;
  max?: string | undefined;
}

export interface SourceWatchInput {
  name: string;
  command: string[];
  options: SourceWatchOptions;
  env: NodeJS.ProcessEnv;
  /** The notice sender; the box's notifications unless a test replaces it. */
  send?: SendNotice;
}

/** The data a record change carries: the record as it is after the change. */
function changeData(change: Change): unknown {
  if (change.kind === "status") return undefined;
  return change.kind === "changed" ? change.after : change.data;
}

/** A change's parts as environment variables, for a command run under `--each`. */
function changeEnv(change: Change): Record<string, string> {
  const out: Record<string, string> = { BBX_CHANGE_KIND: change.kind, BBX_CHANGE_SEQ: String(change.seq) };
  if (change.target !== undefined) out["BBX_CHANGE_TARGET"] = change.target;
  if (change.kind === "status") return { ...out, BBX_CHANGE_STATUS: change.status };
  out["BBX_CHANGE_ID"] = change.id;
  return { ...out, ...recordEnv(changeData(change)) };
}

/** A test for `--match`: text found anywhere in the data, or `field=text` in one top-level field. Case is ignored. */
function matcher(match: string): (change: Change) => boolean {
  const fielded = /^([\w-]+)=(.*)$/s.exec(match);
  const needle = (fielded?.[2] ?? match).toLowerCase();
  const field = fielded?.[1];
  return (change) => {
    const data = changeData(change);
    if (data === undefined) return false;
    const value = field === undefined ? data : isRecord(data) ? data[field] : undefined;
    if (value === undefined) return false;
    return (typeof value === "string" ? value : JSON.stringify(value)).toLowerCase().includes(needle);
  };
}

/**
 * Where a watch with no stored position starts: after the last change made
 * before its schedule card existed. The card's time is the file's creation
 * time; a card rewritten since (a checkout, a restore) reads as newer, which
 * passes fewer changes, never old ones.
 */
async function firstPosition(boxRoot: string, { env, changes, end, activeSince }: { env: NodeJS.ProcessEnv; changes: readonly Change[]; end: number; activeSince: string | undefined }): Promise<number> {
  const schedule = env[MEMORY_ENV.scheduleName];
  if (schedule === undefined || schedule === "") return end;
  let created: string;
  try {
    const stat = await fs.stat(path.join(boxRoot, BOX_DIRS.schedules, `${schedule}.scheduled-script.card`));
    created = new Date(stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs).toISOString();
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return end;
    throw e;
  }
  // A source that was built and then started passes nothing from before it started.
  const from = activeSince !== undefined && activeSince > created ? activeSince : created;
  return changes.findLast((change) => change.at <= from)?.seq ?? (changes[0] === undefined ? end : changes[0].seq - 1);
}

interface Delivery {
  command: string[];
  lines: Change[];
  env: NodeJS.ProcessEnv;
  /** The position when every line is handled. */
  last: number;
  save: (seq: number) => Promise<void>;
}

/** One command run per line. The position moves past each handled line and stops before the first failure. */
async function deliverEach({ command, lines, env, last, save }: Delivery): Promise<number> {
  for (const line of lines) {
    const code = await handTo(command, { lines: [line], env, extraEnv: changeEnv(line) });
    if (code !== 0) {
      await save(line.seq - 1);
      return code;
    }
  }
  await save(last);
  return 0;
}

async function deliverAll({ command, lines, env, last, save }: Delivery): Promise<number> {
  const code = await handTo(command, { lines, env });
  if (code === 0) await save(last);
  return code;
}

/** The validated filter, or a usage message. */
function filterOf(options: SourceWatchOptions): ((change: Change) => boolean) | string {
  const kinds = parseKinds(options.kind);
  if (typeof kinds === "string") return kinds;
  const matchers = options.match.map(matcher);
  return (change) => (kinds.length === 0 || kinds.includes(change.kind)) && (matchers.length === 0 || matchers.some((matches) => matches(change)));
}

/** What this watch remembers from its last run, or an error message. */
async function ownProgress(boxRoot: string, { name, env }: { name: string; env: NodeJS.ProcessEnv }): Promise<{ entry?: WatchProgress; replay?: true } | string> {
  const carry = carryIn(env);
  switch (carry.kind) {
    case "malformed":
      return "this schedule's stored progress is not readable; nothing was read. A script in the same schedule may write BBX_CARRY_OUT; give it a schedule of its own";
    case "progress": {
      const entry = carry.progress.watch?.[name];
      return entry === undefined ? {} : { entry };
    }
    case "unnamed":
      if (!(await ownsUnnamedCarry({ boxRoot, env }))) return { replay: true };
      return { entry: { at: carry.text } };
  }
}

interface Start {
  /** Pass the changes after this one. */
  seq: number;
  gap: PositionGap | null;
  held: WatchProgress["held"];
}

/** Where this run starts: the stored position, or `floor` (`--after`) when that is later. */
function startFrom({ entry, floor, log, dryRun }: { entry: WatchProgress | undefined; floor: Position | null; log: LogExtent; dryRun: boolean }): Start | string | null {
  const from = floor === null ? null : resolvePosition(floor, log);
  // A dry run asked for a place to try from, whatever the stored position is.
  if (from !== null && (dryRun || entry === undefined)) return { seq: from.after, gap: from.gap, held: undefined };
  if (entry === undefined) return null;
  const stored = parsePosition(entry.at);
  if (stored === null) return `this watch's stored position is not a position ("${entry.at}"); nothing was read`;
  const own = resolvePosition(stored, log);
  if (from !== null && from.after > own.after) return { seq: from.after, gap: null, held: undefined };
  return { seq: own.after, gap: own.gap, held: entry.held };
}

interface Options {
  filter: (change: Change) => boolean;
  floor: Position | null;
  limit: number;
}

/** The validated options, or a usage message. */
function checkOptions(options: SourceWatchOptions, command: string[]): Options | string {
  const filter = filterOf(options);
  if (typeof filter === "string") return filter;
  if (command.length === 0) return "give the command to run after --";
  const floor = options.after === undefined ? null : parsePosition(options.after);
  if (options.after !== undefined && floor === null) return `--after takes a position, as bbx source status prints it (got "${options.after}")`;
  if (options.max !== undefined && !/^[1-9]\d*$/.test(options.max)) return `--max takes a number of changes (got "${options.max}")`;
  return { filter, floor, limit: watchLimit({ max: options.max === undefined ? undefined : Number(options.max), each: options.each === true }) };
}

interface WatchRun extends Options, SourceWatchInput {
  source: DeclaredSource;
  remembered: { entry?: WatchProgress; replay?: true };
}

async function watchSource(boxRoot: string, { name, command, options, env, send, filter, floor, limit, source, remembered }: WatchRun): Promise<number> {
  const { storeDir } = source.paths;
  const state = await loadStore(storeDir);
  const { changes, oldestSeq } = await readChanges(storeDir, {});
  // The state file is read first and written last, so the log may already go further.
  const end = Math.max(state.meta.nextSeq - 1, changes.at(-1)?.seq ?? 0);
  const { storeId } = state.meta;
  const orSkip = options.orSkip === true;
  const trial = isTrial(options.dryRun);
  if (trial) console.error(TRIAL_NOTICE);
  const childEnv = watchEnv(env, { trial, state });
  const save = (entry: WatchProgress): Promise<void> => saveProgress({ boxRoot, env: childEnv }, (progress) => withWatch(progress, { source: name, entry }));
  const at = (seq: number): string => formatPosition({ storeId, seq });

  const known = startFrom({ entry: remembered.entry, floor, log: { storeId, end, oldestSeq }, dryRun: trial });
  if (typeof known === "string") {
    console.error(`Error: ${known}`);
    return 1;
  }
  if (known === null && remembered.replay === true) {
    console.error(`source ${name}: this schedule runs several source commands and its old stored position does not say whose it is; every change still kept is passed, so some may repeat`);
  }
  const start: Start = known ?? { seq: remembered.replay === true ? 0 : await firstPosition(boxRoot, { env, changes, end, activeSince: source.fields["active-since"] }), gap: null, held: undefined };
  if (start.gap !== null) {
    const headline = gapText(start.gap, { source: name, who: "this watch" });
    console.error(headline);
    await reportRunSummary(env, { headline, priority: "attention" });
  }
  // The largest entry this run can write, checked before anything is passed or anyone is told.
  if (!trial && !(await progressFits({ boxRoot, env }, (progress) => withWatch(progress, { source: name, entry: { at: at(end), held: { max: limit, told: true } } })))) {
    console.error(`Error: this schedule has no room left to remember how far a watch over ${name} got; give it a schedule of its own`);
    return 1;
  }
  const waiting = changes.filter((change) => change.seq > start.seq && filter(change));
  if (isHeld(source, options.dryRun)) {
    reportHeld(source, waiting);
    return nothingToDo(env, orSkip);
  }
  if (!trial && isOverLimit({ waiting: waiting.length, limit, held: start.held })) {
    const headline = heldText({ source: name, waiting: waiting.length, limit, end: at(end) });
    console.error(headline);
    await reportRunSummary(env, { headline, priority: "attention" });
    const held = await holdWatch({ source: name, cardRel: source.paths.cardRel, schedule: env[MEMORY_ENV.scheduleName], waiting: waiting.length, limit, held: start.held, send: send ?? boxNoticeSender(name, routedSender(boxRoot)) });
    await save({ at: at(start.seq), held });
    return 0;
  }
  // With nothing waiting, a dry run still has something to try the command on.
  const toTry = trial && waiting.length === 0 ? await somethingToTry(state, { storeDir, filter, now: getBoxTimeISO(boxRoot) }) : waiting;
  if (toTry.length === 0) {
    await save({ at: at(end) });
    return nothingToDo(env, orSkip);
  }
  const lines = trial ? toTry.slice(0, limit) : toTry;
  if (lines.length < toTry.length) console.error(`trying the first ${String(lines.length)} of ${String(toTry.length)} changes (--max)`);
  const delivery = { command, lines, env: childEnv, last: end, save: (seq: number) => save({ at: at(seq) }) };
  return options.each === true ? deliverEach(delivery) : deliverAll(delivery);
}

export async function runSourceWatch(boxRoot: string, input: SourceWatchInput): Promise<number> {
  const { name, options, env } = input;
  const checked = checkOptions(options, input.command);
  if (typeof checked === "string") {
    console.error(`Error: ${checked}`);
    return 2;
  }
  const remembered = await ownProgress(boxRoot, { name, env });
  if (typeof remembered === "string") {
    console.error(`Error: ${remembered}`);
    return 1;
  }
  let source: DeclaredSource;
  try {
    source = await loadSource(boxRoot, name);
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
  if (source.status === "stopped" && options.dryRun !== true) {
    console.error(`source ${name} is stopped; nothing was passed and this watch keeps its place`);
    return nothingToDo(env, options.orSkip === true);
  }
  if (options.dryRun !== true && !(await claimEntry(env, `watch ${name}`))) {
    console.error(`Error: this schedule already ran a watch over ${name}; two watches over one source need a schedule each`);
    return 2;
  }
  return watchSource(boxRoot, { ...input, ...checked, source, remembered });
}
