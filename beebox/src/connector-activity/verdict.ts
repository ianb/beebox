/**
 * Decide, from a connector's activity record, whether it has gone quiet or
 * keeps failing. Pure: the scheduler alert, the dashboard check and the
 * dismiss action all call it with what they read.
 *
 * The rule (boxholder decision, 2026-09-18) prefers silence to a false alarm,
 * which on a real box is worse than no alarm: the box-growth level warning
 * that fired forever taught the boxholder to ignore the dashboard.
 *
 * - Only **run days** count — days with at least one sync attempt. A week with
 *   the scheduler stopped neither extends nor breaks a stretch.
 * - **failing**: the latest run days, at least 2 of them, errored on every
 *   attempt, for at least 24 hours: two failures either side of midnight are
 *   not two days of failing (boxholder decision, 2026-12-28). Once open, the episode lasts while at least 90% of the attempts on
 *   the last two run days errored, and its start reaches back over earlier run
 *   days that were as bad. One lucky sync in a month of errors neither ends
 *   the episode nor starts a new one. Two days, so that a day whose first sync
 *   succeeded does not end it either.
 * - **quiet**: the latest run days with a successful sync (`ok > 0`) brought
 *   no new items. A run day whose attempts all errored or skipped is passed
 *   over; the failing check covers errors, and a skip already says why.
 * - Only a **steady producer** can be quiet: history reaching at least 21 days
 *   before the quiet stretch, and new items on at least 60% of the 28
 *   calendar days before it. The denominator is calendar days on purpose: a
 *   connector that runs three times a week reaches at most 12 of 28 and is
 *   never watched; a scheduler outage in the baseline lowers the ratio, which
 *   errs toward silence.
 * - The quiet stretch is too long when it exceeds max(2, 2 × the longest run
 *   of no-new-item days in the baseline).
 * - An open episode does not age out: once quiet, a connector stays quiet
 *   until new items arrive, even after its baseline leaves the 60-day record.
 */

import { assertNever } from "../shared/invariant.js";
import { addDays, type ActivityFile, type ConnectorDay, type ConnectorEpisode, type ErrorRun } from "./core.js";
import { dayWords } from "../shared/source-wording.js";
import { plural } from "../shared/plural.js";

const BASELINE_DAYS = 28;
const MIN_HISTORY_DAYS = 21;
const MIN_PRODUCING_SHARE = 0.6;
const MIN_ALLOWED_QUIET_DAYS = 2;
const MIN_FAILING_DAYS = 2;
const MIN_FAILING_MS = 24 * 60 * 60_000;
const MOSTLY_FAILING_SHARE = 0.9;

export type ConnectorVerdict =
  | { kind: "healthy" }
  | { kind: "unwatched" }
  | {
      kind: "quiet";
      since: string;
      quietDays: number;
      /** Quiet run days this connector's own baseline allows; null once the baseline has aged out. */
      allowedDays: number | null;
    }
  | FailingVerdict;

export interface FailingVerdict {
  kind: "failing";
  since: string;
  failingDays: number;
  /** Every attempt in the stretch errored; false when a few succeeded. */
  everySync: boolean;
  /** Something was still created or updated during the stretch. */
  someUpdated: boolean;
  lastError: string;
}

interface VerdictInput {
  days: Record<string, ConnectorDay>;
  /** Box-local `YYYY-MM-DD`; days after it are ignored. */
  today: string;
  /** The errors since the last successful sync, or null when it succeeded. */
  errorRun: ErrorRun | null;
  /** The stored episode, so an open one continues instead of aging out. */
  openEpisode: Pick<ConnectorEpisode, "kind" | "since"> | null;
}

type Entry = [day: string, record: ConnectorDay];

/** The trailing entries that satisfy `matches`, oldest first; stops at the first that doesn't. */
function trailing(entries: Entry[], matches: (record: ConnectorDay) => boolean): Entry[] {
  const out: Entry[] = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (entry === undefined || !matches(entry[1])) break;
    out.unshift(entry);
  }
  return out;
}

function mostlyFailing(records: ConnectorDay[]): boolean {
  const runs = records.reduce((sum, record) => sum + record.runs, 0);
  const errored = records.reduce((sum, record) => sum + record.errored, 0);
  return runs > 0 && errored / runs >= MOSTLY_FAILING_SHARE;
}

/** The failing verdict, or null when the connector is not in a failing stretch. */
function failingVerdict(runDays: Entry[], input: VerdictInput): FailingVerdict | null {
  const run = input.errorRun;
  const opens = run !== null
    && Date.parse(run.to) - Date.parse(run.from) >= MIN_FAILING_MS
    && trailing(runDays, (record) => record.errored === record.runs).length >= MIN_FAILING_DAYS;
  const continues = input.openEpisode?.kind === "failing" && mostlyFailing(runDays.slice(-2).map(([, record]) => record));
  if (!opens && !continues) return null;
  const latest = runDays.at(-1);
  // A latest day that is not itself mostly failing (one good sync so far) still
  // belongs to the stretch the episode continues.
  const earlier = trailing(runDays.slice(0, -1), (record) => mostlyFailing([record]));
  const stretch = latest === undefined ? earlier : [...earlier, latest];
  const first = stretch[0];
  if (first === undefined) return null;
  const since = episodeSince(input, { kind: "failing", since: first[0] });
  // An open episode can start before this stretch, across a day with more
  // successes. The words speak of every day from `since` on.
  const covered = runDays.filter(([day]) => day >= since);
  return {
    kind: "failing",
    since,
    failingDays: covered.length,
    everySync: covered.every(([, record]) => record.errored === record.runs),
    someUpdated: covered.some(([, record]) => record.created + record.updated > 0),
    lastError: covered.findLast(([, record]) => record.lastError !== null)?.[1].lastError ?? "no error message recorded",
  };
}

/** Allowed quiet run days from the 28 calendar days before `since`, or null when not a steady producer. */
function allowedQuietDays(runDays: Entry[], since: string): number | null {
  const oldest = runDays[0]?.[0];
  if (oldest === undefined || oldest > addDays(since, -MIN_HISTORY_DAYS)) return null;
  const start = addDays(since, -BASELINE_DAYS);
  const baseline = runDays.filter(([day]) => day >= start && day < since);
  const producing = baseline.filter(([, record]) => record.newItems > 0).length;
  if (producing < Math.ceil(BASELINE_DAYS * MIN_PRODUCING_SHARE)) return null;
  let longestGap = 0;
  let gap = 0;
  for (const [, record] of baseline) {
    if (record.ok === 0) continue;
    gap = record.newItems === 0 ? gap + 1 : 0;
    longestGap = Math.max(longestGap, gap);
  }
  return Math.max(MIN_ALLOWED_QUIET_DAYS, 2 * longestGap);
}

/** Continue an open episode of the same kind: keep its start day. */
function episodeSince(input: VerdictInput, computed: Pick<ConnectorEpisode, "kind" | "since">): string {
  const open = input.openEpisode;
  return open !== null && open.kind === computed.kind && open.since < computed.since ? open.since : computed.since;
}

export function connectorVerdict(input: VerdictInput): ConnectorVerdict {
  const runDays = Object.entries(input.days)
    .filter(([day, record]) => day <= input.today && record.runs > 0)
    .toSorted(([a], [b]) => a.localeCompare(b));

  const failing = failingVerdict(runDays, input);
  if (failing !== null) return failing;

  const activeDays = runDays.filter(([, record]) => record.ok > 0);
  const quiet = trailing(activeDays, (record) => record.newItems === 0);
  const firstQuiet = quiet[0];
  if (firstQuiet === undefined) return activeDays.length === 0 ? { kind: "unwatched" } : { kind: "healthy" };

  const stretchStart = firstQuiet[0];
  if (input.openEpisode?.kind === "quiet") {
    return {
      kind: "quiet",
      since: episodeSince(input, { kind: "quiet", since: stretchStart }),
      quietDays: quiet.length,
      allowedDays: allowedQuietDays(runDays, stretchStart),
    };
  }
  const allowed = allowedQuietDays(runDays, stretchStart);
  if (allowed === null) return { kind: "unwatched" };
  if (quiet.length <= allowed) return { kind: "healthy" };
  return { kind: "quiet", since: stretchStart, quietDays: quiet.length, allowedDays: allowed };
}

/**
 * The stored episode after this verdict: unchanged while the same episode
 * continues (so its notification and dismissal stick), fresh when a new one
 * starts, and gone when the condition clears. A start day that moves back, as
 * more of the stretch is recognized, is still the same episode.
 */
export function nextEpisode(previous: ConnectorEpisode | null, verdict: ConnectorVerdict): ConnectorEpisode | null {
  if (verdict.kind === "healthy" || verdict.kind === "unwatched") return null;
  if (previous !== null && previous.kind === verdict.kind) {
    return previous.since === verdict.since ? previous : { ...previous, since: verdict.since };
  }
  return { kind: verdict.kind, since: verdict.since, notifiedAt: null, dismissedAt: null };
}

/** What the stretch's syncs did, true of all of them: "has failed every sync". */
export function failingWords(verdict: FailingVerdict): string {
  if (!verdict.everySync) return "has had errors on almost every sync";
  return verdict.someUpdated ? "has had errors on every sync" : "has failed every sync";
}

/** One line for the boxholder, used by the dashboard check and the schedule promotion. */
export function describeVerdict(connector: string, verdict: ConnectorVerdict): string | null {
  switch (verdict.kind) {
    case "healthy":
    case "unwatched":
      return null;
    case "quiet": {
      const usual = verdict.allowedDays === null
        ? ""
        : ` (more than ${plural(verdict.allowedDays, "day")} without something new is unusual for it)`;
      return `${connector} has brought in nothing new on its last ${plural(verdict.quietDays, "day")} of syncing since ${dayWords(verdict.since)}${usual}. Syncs are still succeeding, so check whether a filter, permission or upstream change stopped it.`;
    }
    case "failing": {
      const some = verdict.someUpdated ? " Some items did update in that time." : "";
      return `${connector} ${failingWords(verdict)} on its last ${plural(verdict.failingDays, "day")} of running, since ${dayWords(verdict.since)}.${some} Last error: ${verdict.lastError}`;
    }
    default:
      return assertNever(verdict);
  }
}

export interface ConnectorEpisodeState {
  connector: string;
  verdict: ConnectorVerdict;
  /** The stored episode after this verdict; null when nothing is wrong. */
  episode: ConnectorEpisode | null;
}

/** Every connector's verdict and resulting episode, computed from one read of the record. */
export function evaluateConnectors(file: ActivityFile, today: string): ConnectorEpisodeState[] {
  return Object.entries(file.connectors)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([connector, activity]) => {
      const verdict = connectorVerdict({ days: activity.days, today, errorRun: activity.errorRun ?? null, openEpisode: activity.episode });
      return { connector, verdict, episode: nextEpisode(activity.episode, verdict) };
    });
}

/** The record with every connector's stored episode brought up to date. */
export function withEpisodes(file: ActivityFile, states: readonly ConnectorEpisodeState[]): ActivityFile {
  const connectors = { ...file.connectors };
  for (const { connector, episode } of states) {
    const activity = connectors[connector];
    if (activity !== undefined) connectors[connector] = { ...activity, episode };
  }
  return { ...file, connectors };
}
