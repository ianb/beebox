/**
 * How alerts close: a schedule resolving its conditions, or a person
 * acknowledging.
 *
 * Design: plan:schedule-alert-signal (Track A).
 */

import type { Alert, ClosedBy } from "./schedules.js";
import { readAlerts, writeAlert } from "./schedules-store.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A condition open this long is filed as an issue (`file-standing`). */
export const FILE_AFTER_MS = 7 * DAY_MS;

/** Filing retries daily for this long after its first failure, then stops and
 *  the digest reports it as unfiled — nothing retries forever. */
export const FILING_RETRY_MS = 7 * DAY_MS;

/** Close an open alert, saying who closed it. */
export function closeAlert(alert: Alert, input: { closedBy: ClosedBy; at: string }): Alert {
  return { ...alert, state: "acknowledged", acknowledgedAt: input.at, closedBy: input.closedBy };
}

export interface ResolveSelection {
  /** Only these conditions; empty = every condition. */
  conditions: readonly string[];
  /** Every condition but these. */
  except: readonly string[];
}

/** Which open, conditioned alerts a `resolve` closes. One-off alerts
 *  (condition null) are never touched: only a person closes those. */
export function selectResolved(alerts: readonly Alert[], selection: ResolveSelection): Alert[] {
  return alerts.filter((alert) => {
    if (alert.state !== "open" || alert.condition === null) return false;
    if (selection.except.includes(alert.condition)) return false;
    return selection.conditions.length === 0 || selection.conditions.includes(alert.condition);
  });
}

/** `bin/schedules resolve`: the schedule says these conditions cleared. */
export async function resolveConditions(
  storeRoot: string,
  input: ResolveSelection & { workstream: string; at: string },
): Promise<Alert[]> {
  const closing = selectResolved(await readAlerts(storeRoot, input.workstream), input);
  for (const alert of closing) {
    await writeAlert(storeRoot, closeAlert(alert, { closedBy: "schedule", at: input.at }));
  }
  return closing;
}
