/**
 * Which sources the monthly `source-review` procedure looks at, and why
 * (plan:source-runs-and-readers, Track G). Pure, over facts already read. A
 * reason is a thing the logs show; whether the source should be fixed,
 * slowed, stopped or left is the agent's and the person's to judge.
 */

import type { SourceStatus } from "../../schemas/source/schema.js";
import type { Change, Episode, RunEntry } from "../sources/state.js";

const DAY_MS = 86_400_000;

const FAILING_DAYS = 14;
const QUIET_DAYS = 60;
/** The window for the reasons that count runs. */
const COUNT_DAYS = 30;
const OVER_READ_RUNS = 200;
const OVER_READ_CHANGE_DAYS = 2;
const FLICKER_RETURNS = 5;
const WARNED_RUNS = 5;
const UNFINISHED_DAYS = 14;
/** A reviewed source is not named again for the same reason for this long. */
export const REVIEWED_DAYS = 180;
/** The most sources one review looks at; the rest come next time. */
const MAX_SOURCES = 3;

export const REASONS = ["failing", "quiet", "over-read", "flicker", "warned", "unfinished"] as const;
export type ReviewReason = (typeof REASONS)[number];

export const OUTCOMES = ["fixed", "asked", "leave", "later"] as const;
export type ReviewOutcome = (typeof OUTCOMES)[number];

/** How one reason was last settled. */
export interface Settled {
  at: string;
  outcome: ReviewOutcome;
  why: string;
}

/** Each reason's own last outcome: settling a new one does not reopen another. */
export type PastReview = Partial<Record<ReviewReason, Settled>>;

export interface SourceFacts {
  name: string;
  status: SourceStatus;
  /** When the card was written, as far as the file says. */
  cardCreated: string;
  episode?: Episode | undefined;
  /** The open failures of the parts it still reads, by name. */
  targetEpisodes: Record<string, Episode>;
  /** The kept run log, oldest first. */
  runs: readonly RunEntry[];
  /** The kept change log, oldest first. */
  changes: readonly Change[];
  /** How long the card keeps a change. */
  changesKeptMs: number;
  past?: PastReview | undefined;
}

export interface NamedReason {
  reason: ReviewReason;
  /** What the logs show, in one line. */
  detail: string;
  /** When it began, for a reason that has a beginning. */
  since?: string;
}

export interface ReviewItem {
  name: string;
  reasons: NamedReason[];
}

const day = (iso: string): string => iso.slice(0, 10);

function failing({ episode, targetEpisodes }: SourceFacts, before: string): NamedReason[] {
  const all = [...(episode === undefined ? [] : [["the whole source", episode] as const]), ...Object.entries(targetEpisodes)];
  const long = all.filter(([, { since }]) => since <= before);
  const first = long.map(([, { since }]) => since).toSorted()[0];
  if (first === undefined) return [];
  return [{ reason: "failing", since: first, detail: long.map(([name, { failure, since }]) => `${name}: ${failure.kind} since ${day(since)}`).join("; ") }];
}

/** The reasons that count runs and changes over the last month. The caller has checked that the run log reaches back that far. */
function counted({ runs, changes }: SourceFacts, { from, changesReach }: { from: string; changesReach: boolean }): NamedReason[] {
  const out: NamedReason[] = [];
  const recentRuns = runs.filter((run) => run.at >= from && run.kind !== "skipped");
  const recent = changes.filter((change) => change.at >= from && change.kind !== "status");
  const changeDays = new Set(recent.map((change) => day(change.at))).size;
  if (changesReach && recentRuns.length >= OVER_READ_RUNS && changeDays <= OVER_READ_CHANGE_DAYS) {
    out.push({ reason: "over-read", detail: `read ${String(recentRuns.length)} times in ${String(COUNT_DAYS)} days; records changed on ${String(changeDays)} of them` });
  }
  const returned = recent.filter((change) => change.kind === "returned").length;
  if (returned >= FLICKER_RETURNS) out.push({ reason: "flicker", detail: `${String(returned)} records were marked gone and came back in ${String(COUNT_DAYS)} days` });
  const byMessage = new Map<string, number>();
  for (const run of recentRuns) for (const message of new Set((run.warnings ?? []).map((w) => `${w.code}: ${w.message}`))) byMessage.set(message, (byMessage.get(message) ?? 0) + 1);
  const usual = [...byMessage].filter(([, count]) => count >= WARNED_RUNS && count * 2 > recentRuns.length);
  if (usual.length > 0) out.push({ reason: "warned", detail: usual.map(([message, count]) => `"${message}" in ${String(count)} of ${String(recentRuns.length)} runs`).join("; ") });
  return out;
}

function reasonsFor(facts: SourceFacts, now: string): NamedReason[] {
  const ago = (days: number): string => new Date(Date.parse(now) - days * DAY_MS).toISOString();
  if (facts.status === "building") {
    return facts.cardCreated <= ago(UNFINISHED_DAYS) ? [{ reason: "unfinished", detail: `still marked building since ${day(facts.cardCreated)}, so its failures alert no one and its watches send nothing` }] : [];
  }
  if (facts.status !== "active") return [];
  const out = failing(facts, ago(FAILING_DAYS));
  // A conclusion from a log that does not reach back is a guess: a short retention, or a new source, says nothing.
  const oldest = facts.runs[0]?.at;
  if (oldest === undefined) return out;
  // To say that nothing changed, the change log must reach back too.
  const changesReach = (days: number): boolean => facts.changesKeptMs >= days * DAY_MS;
  if (oldest <= ago(QUIET_DAYS) && changesReach(QUIET_DAYS) && !facts.changes.some((change) => change.kind !== "status" && change.at >= ago(QUIET_DAYS))) {
    out.push({ reason: "quiet", detail: `no record has changed in ${String(QUIET_DAYS)} days` });
  }
  if (oldest <= ago(COUNT_DAYS)) out.push(...counted(facts, { from: ago(COUNT_DAYS), changesReach: changesReach(COUNT_DAYS) }));
  return out;
}

/** Drop the reasons an earlier review settled. A failure that began after that review is a new one. */
function unsettled(reasons: NamedReason[], { past, now }: { past: PastReview | undefined; now: string }): NamedReason[] {
  return reasons.filter((r) => {
    const settled = past?.[r.reason];
    if (settled === undefined || settled.outcome === "later" || Date.parse(now) - Date.parse(settled.at) >= REVIEWED_DAYS * DAY_MS) return true;
    return r.since !== undefined && r.since > settled.at;
  });
}

const lastReviewed = (past: PastReview | undefined): string => Object.values(past ?? {}).map((settled) => settled.at).toSorted().at(-1) ?? "";

/** The sources to review, the longest unreviewed first. */
export function selectSources(all: readonly SourceFacts[], now: string): ReviewItem[] {
  return all
    .map((facts) => ({ name: facts.name, reasons: unsettled(reasonsFor(facts, now), { past: facts.past, now }), reviewed: lastReviewed(facts.past) }))
    .filter((item) => item.reasons.length > 0)
    .toSorted((a, b) => a.reviewed.localeCompare(b.reviewed) || a.name.localeCompare(b.name))
    .slice(0, MAX_SOURCES)
    .map(({ name, reasons }) => ({ name, reasons }));
}
