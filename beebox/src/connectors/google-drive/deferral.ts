/**
 * A Drive file a pass left for the next one because Google refused requests
 * for the rate. Waiting is normal for a while; a file that has waited longer
 * than {@link MAX_DEFERRAL_MS} is a failure, so a quota that never recovers is
 * reported. `FileState.extra.deferredSince` holds the first deferral and goes
 * when the file next syncs.
 */

import type { FileState } from "./types.js";

const DEFERRED_SINCE = "deferredSince";
const MAX_DEFERRAL_MS = 6 * 60 * 60_000;

export function deferredSince(state: FileState | undefined): string | null {
  const value = state?.extra[DEFERRED_SINCE];
  return typeof value === "string" ? value : null;
}

/** Record that this pass left the file, keeping the time of the first deferral. */
export function markDeferred(state: FileState, since: string): string {
  const first = deferredSince(state) ?? since;
  state.extra[DEFERRED_SINCE] = first;
  return first;
}

export function clearDeferred(state: FileState): void {
  delete state.extra[DEFERRED_SINCE];
}

/**
 * Add a synced file's deferral to the pass's report: always to `deferred`, and
 * to `failures` once the wait is no longer normal. False when it was not deferred.
 */
export function reportDeferral(
  file: { relPath: string; since: string | null; now: Date },
  report: { deferred: string[]; failures: string[] },
): boolean {
  const { relPath, since, now } = file;
  if (since === null) return false;
  report.deferred.push(relPath);
  if (now.getTime() - Date.parse(since) > MAX_DEFERRAL_MS) {
    report.failures.push(`${relPath} has waited since ${since}: Google keeps refusing requests because of its rate limit (429)`);
  }
  return true;
}
