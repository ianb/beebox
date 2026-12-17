/**
 * The words a source card's page shows, from the server's summary
 * (`source.summary`): status, current state, per-part state, counts and the
 * run table's rows. Pure, with the clock passed in, so the wording is tested
 * without rendering. Failure names come from `@shared/source-wording`, the
 * same words the dashboard's health row uses.
 */

import { formatAgo } from "@shared/relative-time";
import { dayWords, failureWords, type SourceFailureKind } from "@shared/source-wording";
import type { RouterOutput } from "./trpc/client";

export type SourceSummaryData = RouterOutput["source"]["summary"];
type RunData = SourceSummaryData["runs"][number];

const CARD_SUFFIX = ".source.card";

function capitalize(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

const agoWords = (iso: string, now: number): string => formatAgo(new Date(iso).getTime(), now);

/** The source's name: its card file's stem. Null when the path is not a source card. */
export function sourceNameOf(cardPath: string): string | null {
  const file = cardPath.split("/").pop() ?? "";
  if (!file.endsWith(CARD_SUFFIX) || file.length === CARD_SUFFIX.length) return null;
  return file.slice(0, -CARD_SUFFIX.length);
}

/** "Active", or "Stopped: the school year ended". */
export function statusLine(summary: Pick<SourceSummaryData, "status" | "statusReason">): string {
  const words = ((): string => {
    switch (summary.status) {
      case "building": return "Being set up";
      case "active": return "Active";
      case "stopped": return "Stopped";
      case "finished": return "Finished";
      case "gone": return "No longer exists";
    }
  })();
  return summary.statusReason === undefined || summary.statusReason.trim() === "" ? words : `${words}: ${summary.statusReason}`;
}

/** What is wrong, in one phrase: "Logged out since Mar 3". */
function failingWords(failing: { kind: SourceFailureKind; since: string }): string {
  return `${capitalize(failureWords(failing.kind))} since ${dayWords(failing.since)}`;
}

/** The source's current state in one line. */
export function stateLine(summary: SourceSummaryData, now: number): string {
  if (summary.latest === undefined) return "Not run yet";
  const lastRead = summary.lastOk === undefined ? null : `Last read ${agoWords(summary.lastOk, now)}`;
  if (summary.failing !== undefined) {
    const problem = failingWords(summary.failing);
    return lastRead === null ? `${problem}. Not read yet.` : `${problem}. ${lastRead}.`;
  }
  if (summary.latest !== "ok") {
    const attempt = `The latest attempt failed: ${failureWords(summary.latest)}`;
    return lastRead === null ? `${attempt}.` : `${lastRead}. ${attempt}.`;
  }
  return lastRead ?? "Read";
}

export interface TargetLine {
  name: string;
  text: string;
  failing: boolean;
}

/** One line per part of the source, in name order. */
export function targetLines(summary: SourceSummaryData, now: number): TargetLine[] {
  return Object.entries(summary.targets).toSorted(([a], [b]) => a.localeCompare(b)).map(([name, target]) => {
    if (target.failing !== undefined) return { name, text: failingWords(target.failing), failing: true };
    return { name, text: target.lastOk === undefined ? "Not read yet" : `Read ${agoWords(target.lastOk, now)}`, failing: false };
  });
}

/** "12 current (2 missing from the last read), 3 no longer on the site". */
export function countsLine(counts: SourceSummaryData["counts"]): string {
  const missing = counts.missing === 0 ? "" : ` (${String(counts.missing)} missing from the last read)`;
  return `${String(counts.active)} current${missing}, ${String(counts.gone)} no longer on the site`;
}

export interface ReaderLine {
  key: string;
  text: string;
  /** It passes nothing until someone acts. */
  held: boolean;
}

/** One line per schedule that reads the source: "jobs-watch: last ran 2h ago, up to date". */
export function readerLines(readers: SourceSummaryData["readers"], now: number): ReaderLine[] {
  return readers.map((reader) => {
    const parts = [reader.lastRun === undefined ? "not run yet" : `last ran ${agoWords(reader.lastRun, now)}`];
    if (reader.held === true) parts.push(`on hold: more changes came at once than it may pass (${String(reader.waiting ?? 0)} waiting)`);
    else if (reader.waiting !== undefined) parts.push(reader.waiting === 0 ? "up to date" : `${String(reader.waiting)} ${reader.waiting === 1 ? "change" : "changes"} not looked at yet`);
    if (reader.lost !== undefined) parts.push(`${String(reader.lost.to - reader.lost.from + 1)} older changes deleted before it read them`);
    if (!reader.enabled) parts.push("turned off");
    return { key: `${reader.schedule}/${reader.kind}`, text: `${reader.schedule}: ${parts.join(", ")}`, held: reader.held === true };
  });
}

export interface RunRow {
  key: string;
  when: string;
  outcome: string;
  read: string;
  added: string;
  changed: string;
  left: string;
  warnings: string;
}

function outcomeWords(run: RunData): string {
  const failedParts = Object.keys(run.failedTargets ?? {}).length;
  switch (run.kind) {
    case "ok": {
      const base = run.baseline === true ? "First read" : run.unchanged === true ? "Read, no change" : "Read";
      return failedParts === 0 ? base : `${base}; ${String(failedParts)} ${failedParts === 1 ? "part" : "parts"} not read`;
    }
    case "skipped": return "Skipped";
    case "auth-required":
    case "blocked":
    case "changed":
    case "rate-limited":
    case "unreachable":
    case "needs-review":
    case "gone": return capitalize(failureWords(run.kind));
  }
}

/** The latest runs as table rows; counts are blank for a run that read nothing. */
export function runRows(runs: SourceSummaryData["runs"], now: number): RunRow[] {
  return runs.map((run) => {
    const num = (value: number | undefined): string => (value === undefined ? "" : String(value));
    const counts = run.counts;
    return {
      key: run.at,
      when: agoWords(run.at, now),
      outcome: outcomeWords(run),
      read: num(counts?.returned),
      added: num(counts?.added),
      changed: num(counts?.changed),
      left: num(counts === undefined ? undefined : counts.gone + counts.ended),
      warnings: (run.warnings ?? []).map((w) => w.message).join("; "),
    };
  });
}
