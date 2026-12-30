/**
 * Health evaluation for scheduled tasks (see
 * issues/closed/features/2026-05-19-scheduled-task-health-surfacing.md).
 *
 * A task's run state already records when it was last *attempted*
 * (lastRun) and last *succeeded* (lastSuccess); the divergence is the
 * failure signal. The other signal — a task that stopped being
 * attempted at all — is derived here from the task's own schedule:
 * a due occurrence that has gone unserved for longer than a grace
 * period proportional to the task's own cadence.
 *
 * Trust rule (learned the hard way, commit ae6e71bd): never mislabel a
 * deliberate skip as a failure. Tasks that are unrunnable for a
 * declared reason (budget exhausted, missing connector) are "blocked",
 * not "overdue", and disabled/expired tasks are excluded entirely.
 */

import { CronExpressionParser } from "cron-parser";
import { parseScheduleRrule } from "../../scheduled-script-fields.js";
import {
  parseDuration,
  type ParsedScheduledScript,
} from "../../schemas/scheduled-script/schema.js";
import { isWithinBudget, reminderRetryEndsAt } from "../../schemas/scheduled-script/due.js";
import { formatRetryAt } from "../agent/engine-unavailability.js";
import type { ScriptState } from "./state.js";
import { DEFER_REASON_TEXT, foundNothingToDo, type DeferReason } from "./defer-reason.js";
import { isContendedFailure, isStaleLockFailure } from "../../lib/git/core/operations.js";

export { conciseScheduleError } from "../../shared/schedule-error.js";


export type TaskHealthStatus =
  | "ok"
  | "waiting"      // engine unavailable (e.g. quota-exhausted), or the last run was held back (defer marker: budget, judge unavailable, missing key); not failing
  | "inconclusive" // the last run's work completed but its check reached no verdict
  | "failing"      // last run(s) failed
  | "overdue"      // a due occurrence has gone unattempted past grace
  | "blocked"      // unrunnable for a declared reason (budget, connector)
  | "invalid"      // card doesn't parse — can never run
  | "disabled";    // enabled: false, or past its until date

export interface TaskHealth {
  name: string;
  status: TaskHealthStatus;
  description: string | undefined;
  lastRun: string | null;
  lastSuccess: string | null;
  consecutiveFailures: number;
  lastError: string | null;
  /** How long the earliest unserved occurrence has been pending (overdue only). */
  pendingMs?: number;
  /** Why the task can't run (blocked), is disabled, or didn't parse (invalid). */
  reason?: string;
  /** The last run deferred on purpose: its defer marker's reason (`ok` when it found nothing to do, else `waiting`). */
  deferReason?: DeferReason;
  /**
   * Box-relative paths of template files behind this task — its own card, the
   * procedure it runs — that have an upstream update parked in
   * `config/_template-updates/`. Present (non-empty) only when something is
   * waiting: a failing task whose own fix is already on disk, unread. Computed
   * in `health-box.ts` (it needs the box), not by `evaluateTaskHealth`.
   */
  parkedTemplateUpdates?: string[];
  alertedAt: string | null;
  alertedFor: ScriptState["alertedFor"];
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Cap on backwards cron iteration when hunting for the earliest missed
 * occurrence — a minutely cron unattended for days would otherwise walk
 * thousands of steps. Hitting the cap just understates how overdue the
 * task is, which doesn't change the verdict. */
const MAX_OCCURRENCE_SCAN = 200;

export interface EvaluateTaskInput {
  name: string;
  parsed: ParsedScheduledScript;
  state: ScriptState;
  now: Date;
  /** Overdue baseline when the task has never been attempted. */
  cardMtime: Date;
  /** Connectors the task requires that aren't configured (precomputed
   * by the caller — connector config lookup is I/O). */
  missingConnectors: string[];
  /** Set when the box's engine is unavailable (quota-exhausted): the
   * waiting phrase, precomputed once per box by the caller (store lookup
   * is I/O). Suppresses failing/overdue for the episode's duration —
   * a task the engine can't serve is deferred, not unhealthy. */
  engineWaitReason?: string | undefined;
}

/**
 * Classify one task. Precedence: disabled > invalid-input states the
 * caller handles > waiting > failing > blocked > overdue > inconclusive > ok.
 * "Waiting" wins over "failing"/"overdue" per the trust rule above: during an
 * engine outage the task is deferred by the system, not broken. "Failing" wins
 * over "blocked" because failures are what consumed the budget; the
 * blocked reason still rides along in `reason`.
 *
 * "Inconclusive" sits just above "ok" and below everything else: it is a
 * report about the last run's *checker*, not about the task's ability to run,
 * so any live condition (a failure since, a missed occurrence, an exhausted
 * budget) is the more actionable thing to say. It is emphatically not
 * "failing" — a checker that ran out of budget has not found anything wrong,
 * and reporting it as a failure is what taught readers to discount the signal
 * (issues/closed/bugs/2026-08-12-health-masks-review-step-turn-cap.md).
 */
export function evaluateTaskHealth(input: EvaluateTaskInput): TaskHealth {
  const { name, parsed, state, now, cardMtime, missingConnectors } = input;
  const base = {
    name,
    description: parsed.description,
    lastRun: state.lastRun,
    lastSuccess: state.lastSuccess,
    consecutiveFailures: state.consecutiveFailures,
    lastError: state.lastError,
    alertedAt: state.alertedAt,
    alertedFor: state.alertedFor,
  };

  if (!parsed.enabled) {
    return { ...base, status: "disabled", reason: "enabled: false" };
  }
  if (parsed.until && now > new Date(parsed.until)) {
    return { ...base, status: "disabled", reason: `expired (until ${parsed.until})` };
  }
  // A `notify:` card runs no agent, so the engine's wait is not its wait.
  if (input.engineWaitReason !== undefined && parsed.action.kind !== "notify") {
    return { ...base, status: "waiting", reason: input.engineWaitReason };
  }

  let blockedReason: string | undefined;
  if (missingConnectors.length > 0) {
    blockedReason = `missing connectors: ${missingConnectors.join(", ")}`;
  } else if (parsed.budget) {
    const check = isWithinBudget(parsed.budget, { recentRuns: state.recentRuns, now });
    if (!check.allowed) {
      blockedReason = `budget exhausted (${Math.round(check.usedMs / 1000)}s used)`;
    }
  }

  if (state.consecutiveFailures >= 1) {
    // A task that lost a git-index race never got to run its own work, so the
    // reader should not go debugging the task. Contention still counts as a
    // failure (four in a row is worth surfacing), but it says what it is.
    //
    // An ABANDONED lock is the opposite advice. It never clears, so calling it
    // contention tells the reader to wait for something that will not happen —
    // which is exactly how one crashed git cost a box days of failing tasks.
    // The box-level `stale-git-index-lock` health check carries the detail;
    // this only has to stop lying about which condition it is.
    const staleLock = state.lastError !== null && isStaleLockFailure(state.lastError);
    const contended = !staleLock && state.lastError !== null && isContendedFailure(state.lastError);
    const failureReason = retryWindowEnded(parsed, { state, now })
      ?? (staleLock
        ? "blocked by an abandoned .git/index.lock — see the box's stale-git-index-lock health check"
        : contended
          ? "contended — another process held the box's git index"
          : blockedReason);
    return { ...base, status: "failing", ...(failureReason ? { reason: failureReason } : {}) };
  }
  if (blockedReason) {
    return { ...base, status: "blocked", reason: blockedReason };
  }
  if (state.lastResult === "deferred" && state.lastDeferReason !== null) {
    // The run deferred itself. Finding nothing to do (nothing changed, nothing
    // passed the judgment) is the healthy quiet case; a run held back (budget,
    // an unavailable judge, a missing key) waits for its next run.
    const deferReason = state.lastDeferReason;
    const status = foundNothingToDo(deferReason) ? "ok" : "waiting";
    return { ...base, status, deferReason, reason: DEFER_REASON_TEXT[deferReason] };
  }

  const missed = findMissedOccurrence(parsed, { lastRun: state.lastRun, cardMtime, now });
  if (missed) {
    const pendingMs = now.getTime() - missed.dueAt.getTime();
    if (pendingMs > missed.graceMs) {
      return { ...base, status: "overdue", pendingMs };
    }
  }
  if (state.lastResult === "inconclusive") {
    // The reason is the fixed fact; the specifics live in lastError, which
    // every surface renders through conciseScheduleError.
    return {
      ...base,
      status: "inconclusive",
      reason: "last run's check reached no verdict; the work itself completed",
    };
  }
  return { ...base, status: "ok" };
}

/** For a failed `notify:` one-shot past its retry window: says so, with when it ended. */
function retryWindowEnded(
  parsed: ParsedScheduledScript,
  { state, now }: { state: ScriptState; now: Date },
): string | null {
  const endsAt = reminderRetryEndsAt(parsed);
  if (endsAt === null || state.lastResult !== "failure" || state.lastFailureFinal === true || now < endsAt) return null;
  return `retry window ended ${formatRetryAt(endsAt.toISOString())}`;
}

interface MissedOccurrence {
  /** When the earliest unserved occurrence became actionable. */
  dueAt: Date;
  /** How long past dueAt we tolerate before calling the task overdue. */
  graceMs: number;
}

/**
 * Find the earliest schedule occurrence since the last attempt (or card
 * creation, if never attempted) that should have run by now, plus the
 * grace period derived from the task's own cadence. Returns null when
 * nothing is pending — including for on-wakeup-only tasks, which have
 * no intrinsic cadence to be overdue against.
 */
function findMissedOccurrence(
  parsed: ParsedScheduledScript,
  { lastRun, cardMtime, now }: { lastRun: string | null; cardMtime: Date; now: Date },
): MissedOccurrence | null {
  const baseline = lastRun ? new Date(lastRun) : cardMtime;
  let earliest: Date | null = null;
  /** Gap between the missed occurrence and the one before it. */
  let cadenceMs: number | null = null;

  if (parsed.cron) {
    const found = scanCronOccurrences(parsed.cron, { baseline, now, timezone: parsed.timezone });
    if (!found) return null;
    ({ earliest, cadenceMs } = found);
  } else if (parsed.rrule) {
    try {
      const rule = parseScheduleRrule(parsed.rrule, { anchor: baseline, timezone: parsed.timezone });
      const between = rule.between(baseline, now);
      if (between.length === 0) return null;
      earliest = between[0] ?? null;
      const before = earliest ? rule.before(earliest) : null;
      if (earliest && before) cadenceMs = earliest.getTime() - before.getTime();
    } catch (_e) {
      return null; // unparseable rrule is reported as invalid elsewhere, not overdue
    }
  } else if (parsed.at) {
    const atDate = new Date(parsed.at);
    if (lastRun || Number.isNaN(atDate.getTime()) || now < atDate) return null;
    earliest = atDate;
  } else {
    return null; // on-wakeup only — no schedule to be overdue against
  }

  if (!earliest) return null;

  const notBeforeMs = parsed.notBefore ? parseDuration(parsed.notBefore) : 0;
  let dueAt = earliest;
  if (lastRun && notBeforeMs > 0) {
    const notBeforeEnd = new Date(new Date(lastRun).getTime() + notBeforeMs);
    if (notBeforeEnd > dueAt) dueAt = notBeforeEnd;
  }
  if (dueAt > now) return null;

  // Grace scales with the task's own rhythm: half the effective cadence,
  // floored at 30 minutes (absorbs busy-gate deferrals and not-before
  // postponements) and capped at a day (a weekly task a day late is
  // still worth hearing about). One-shots without a cadence get an hour.
  const graceMs =
    cadenceMs !== null
      ? Math.min(Math.max(Math.max(cadenceMs, notBeforeMs) / 2, 30 * MINUTE_MS), DAY_MS)
      : Math.max(HOUR_MS, notBeforeMs / 2);
  return { dueAt, graceMs };
}

function scanCronOccurrences(
  cron: string,
  { baseline, now, timezone }: { baseline: Date; now: Date; timezone: string | undefined },
): { earliest: Date; cadenceMs: number | null } | null {
  let occurrences: Date[];
  try {
    const interval = CronExpressionParser.parse(cron, { currentDate: now, ...(timezone === undefined ? {} : { tz: timezone }) });
    occurrences = [];
    for (let i = 0; i < MAX_OCCURRENCE_SCAN; i++) {
      const t = interval.prev().toDate();
      occurrences.push(t);
      if (t <= baseline) break;
    }
  } catch (_e) {
    return null; // unparseable cron is reported as invalid elsewhere, not overdue
  }
  // occurrences is newest-first; the missed ones are those after baseline
  const missed = occurrences.filter((t) => t > baseline);
  if (missed.length === 0) return null;
  const earliest = missed[missed.length - 1];
  if (!earliest) return null;
  // The occurrence before the earliest missed one, if the scan reached it
  const prior = occurrences.length > missed.length ? occurrences[missed.length] : null;
  const second = missed.length >= 2 ? missed[missed.length - 2] : null;
  const cadenceMs = prior
    ? earliest.getTime() - prior.getTime()
    : second
      ? second.getTime() - earliest.getTime()
      : null;
  return { earliest, cadenceMs };
}
