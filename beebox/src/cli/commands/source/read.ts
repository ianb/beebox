/**
 * bbx source list, status and records: reading sources and their stores.
 * These read the store only; they never reach a site. See
 * plan:web-data-sources (Track C).
 */

import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { readMarks } from "../../../core/sources/marks.js";
import { loadStore, readChanges } from "../../../core/sources/store/core.js";
import { recordsAt } from "../../../core/sources/store/history.js";
import { listSourceNames, summarizeSource, type Failing, type SourceSummary } from "../../../core/sources/summary.js";
import type { SourceReader } from "../../../core/sources/readers.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { INCONCLUSIVE_EXIT_CODE } from "../../../shared/inconclusive.js";
import { formatDuration } from "../../../shared/relative-time.js";
import { durationMs, staleLine } from "./freshness.js";

const ago = (time: string | undefined, now: string): string => (time === undefined ? "never" : `${formatDuration(Date.parse(now) - Date.parse(time))} ago`);

function oneLine(s: SourceSummary, now: string): string {
  const state = s.status === "active" ? (s.latest ?? "not run yet") : s.status;
  const failing = s.failing === undefined ? "" : ` since ${ago(s.failing.since, now)}`;
  const partial = Object.values(s.targets).some((target) => target.failing !== undefined) ? ", some targets failing" : "";
  return `${s.name}: ${state}${failing}${partial}; last read ${ago(s.lastOk, now)}; ${s.counts.active} record(s)`;
}

export async function runSourceList(boxRoot: string, { json }: { json: boolean }): Promise<number> {
  const now = getBoxTimeISO(boxRoot);
  const summaries: SourceSummary[] = [];
  for (const name of await listSourceNames(boxRoot)) summaries.push(await summarizeSource(boxRoot, name));
  if (json) console.log(JSON.stringify(summaries, null, 2));
  else if (summaries.length === 0) console.log("No sources. Create one with: bbx source create <Name> --recipe <recipe> --every <duration> --retain-age <duration>");
  else for (const summary of summaries) console.log(oneLine(summary, now));
  return 0;
}

function responseText({ repairAt, notifiedAt }: Failing): string {
  const woken = repairAt === undefined ? [] : [`repair agent woken ${repairAt}`];
  const told = notifiedAt === undefined ? [] : [`answered ${notifiedAt}`];
  return [...woken, ...told].join("; ") || "no response sent yet";
}

function readerText({ enabled, lastRun, waiting, held, lost }: SourceReader, now: string): string {
  const parts = [lastRun === undefined ? "not run yet" : `last ran ${ago(lastRun, now)}`];
  if (held === true) parts.push("HELD: more changes came at once than it may pass, so it passes none until --max or --after on its schedule card changes");
  if (waiting !== undefined) parts.push(`${String(waiting)} change(s) it has not looked at`);
  if (lost !== undefined) parts.push(`changes ${String(lost.from)} to ${String(lost.to)} were pruned before it read them`);
  if (!enabled) parts.push("its schedule is off");
  return parts.join("; ");
}

function statusLines(s: SourceSummary, now: string): string[] {
  const lines = [oneLine(s, now), `  card: ${s.cardRel}; recipe: ${s.recipe}${s.session === undefined ? "" : `; session: ${s.session}`}${s.onDemand ? "; on demand" : ""}`];
  if (s.statusReason !== undefined) lines.push(`  reason: ${s.statusReason}`);
  if (s.status === "building") lines.push(`  building: failures alert no one and watches send nothing until bbx source start ${s.name}`);
  if (s.failing !== undefined) lines.push(`  failing: ${s.failing.kind} (${s.failing.detail}) since ${s.failing.since}; ${responseText(s.failing)}`);
  for (const [target, state] of Object.entries(s.targets)) {
    const failing = state.unreportedSince !== undefined
      ? `no longer read by the recipe since ${state.unreportedSince}; its records are kept`
      : state.failing === undefined ? "ok" : `${state.failing.kind} (${state.failing.detail}) since ${state.failing.since}`;
    lines.push(`  target ${target}: ${failing}; last read ${ago(state.lastOk, now)}`);
  }
  if (s.counts.missing > 0) lines.push(`  ${s.counts.missing} record(s) missing from the last read; they count as gone when the next good read lacks them too`);
  if (s.counts.gone > 0) lines.push(`  ${s.counts.gone} record(s) no longer on the site are kept as the card's retention says`);
  for (const reader of s.readers) lines.push(`  read by ${reader.schedule} (${reader.kind}): ${readerText(reader, now)}`);
  if (s.readers.length === 0) lines.push("  read by no schedule; a view, a trick or a reader with its own position may read it");
  lines.push(`  position: ${s.position}`);
  for (const run of s.runs) {
    const counts = run.counts === undefined ? "" : ` ${run.counts.returned} read, ${run.counts.added} added, ${run.counts.changed} changed, ${run.counts.gone + run.counts.ended} left`;
    const flags = [run.baseline === true ? "baseline" : "", run.unchanged === true ? "unchanged" : "", run.detail ?? ""].filter((flag) => flag !== "").join(", ");
    lines.push(`  run ${run.at}: ${run.kind}${flags === "" ? "" : ` (${flags})`}${counts}`);
    for (const warning of run.warnings ?? []) lines.push(`    warning ${warning.code}: ${warning.message}`);
  }
  return lines;
}

/** Run `fn`; an unknown source is exit 1 with its message. */
async function orNotFound(fn: () => Promise<number>): Promise<number> {
  try {
    return await fn();
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
}

export async function runSourceStatus(boxRoot: string, { name, json }: { name: string; json: boolean }): Promise<number> {
  return orNotFound(async () => {
    const summary = await summarizeSource(boxRoot, name);
    console.log(json ? JSON.stringify(summary, null, 2) : statusLines(summary, getBoxTimeISO(boxRoot)).join("\n"));
    return 0;
  });
}

export interface SourceRecordsOptions {
  id?: string | undefined;
  at?: string | undefined;
  includeGone?: boolean | undefined;
  marks?: boolean | undefined;
  maxAge?: string | undefined;
}

/**
 * Records as JSONL. The first line is a header: the source, `asOf` (the last
 * successful read) and the latest result kind, so a reader can tell fresh
 * data from old. `--max-age` exits 3 ("cannot tell") when the data is older.
 */
export async function runSourceRecords(boxRoot: string, { name, options }: { name: string; options: SourceRecordsOptions }): Promise<number> {
  const maxAgeMs = options.maxAge === undefined ? undefined : durationMs(options.maxAge);
  const at = options.at === undefined ? undefined : new Date(options.at);
  if (maxAgeMs === null || (at !== undefined && Number.isNaN(at.getTime()))) {
    console.error(`Error: ${maxAgeMs === null ? `--max-age takes a duration such as 2d (got "${options.maxAge ?? ""}")` : `--at takes a time (got "${options.at ?? ""}")`}`);
    return 2;
  }
  return orNotFound(async () => {
    const source = await loadSource(boxRoot, name);
    const state = await loadStore(source.paths.storeDir);
    const now = getBoxTimeISO(boxRoot);
    if (maxAgeMs !== undefined) {
      const stale = staleLine(name, { meta: state.meta, now, maxAgeMs });
      if (stale !== null) {
        console.error(stale);
        return INCONCLUSIVE_EXIT_CODE;
      }
    }
    const log = at === undefined ? null : await readChanges(source.paths.storeDir, {});
    const all = at === undefined || log === null ? state.records : recordsAt(state, { changes: log.changes, time: at.toISOString() });
    // The log reaches back only to its oldest kept line (retention, or a rebaseline): before that the answer is a best effort.
    const reach = log?.changes[0]?.at;
    // A record retention dropped since then cannot be put back either.
    const kept = new Set(state.records.map((r) => r.id));
    const dropped = at !== undefined && (log?.changes ?? []).some((c) => c.kind !== "status" && c.at > at.toISOString() && !kept.has(c.id));
    const approximate = at !== undefined && (reach === undefined || at.toISOString() < reach || dropped);
    if (approximate) console.error(dropped ? `Note: retention has dropped records of ${name} since then; the list for that time is not exact.` : `Note: ${name}'s change log starts at ${reach ?? "no kept change"}; records for an earlier time are not exact.`);
    const marks = options.marks === true ? await readMarks(source.paths.marks) : null;
    const records = all.filter((r) => (options.includeGone === true || r.gone === undefined) && (options.id === undefined || r.id === options.id));
    console.log(JSON.stringify({ source: name, asOf: state.meta.lastOk ?? null, latest: state.meta.latest?.kind ?? null, count: records.length, ...(at === undefined ? {} : { at: at.toISOString(), approximate }) }));
    for (const record of records) console.log(JSON.stringify(marks === null ? record : { ...record, marks: marks.get(record.id) ?? [] }));
    return 0;
  });
}
