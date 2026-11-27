/**
 * The Docs handler's remote baseline and refusal bookkeeping in `FileState`.
 *
 * The baseline is the remote state the local files were last reconciled
 * with: `lastModified` (Drive's `modifiedTime`) and `extra.headRevisionId`
 * (the Docs API revision). A push compares the remote against it to detect
 * divergence. The rules (plan:gdoc-tabs, Track 2):
 * - Pull moves the baseline to what it just read only while every content
 *   file is clean. A pending edit keeps the old baseline, so a remote change
 *   made meanwhile is still a divergence at the next push.
 * - A push that parks upstream as `.remote.md` records that copy's state in
 *   `extra.parked`; while a `.remote.md` exists the baseline is pinned to it,
 *   so a merge of that copy is checked against the revision it was made from.
 * - `extra.pushRefused` holds the current pass's refusal reason; every push
 *   clears it first.
 */

import { isRecord } from "../../../../shared/is-record.js";
import type { FileState } from "../../types.js";

export interface RemoteState {
  modifiedTime: string;
  /** Null when the Docs API could not be read. */
  revisionId: string | null;
}

const PARKED = "parked";
const REVISION = "headRevisionId";
const PUSH_REFUSED = "pushRefused";

/** The stored Docs API revision of the baseline, if any. */
export function baselineRevision(state: FileState): string | undefined {
  const value = state.extra[REVISION];
  return typeof value === "string" ? value : undefined;
}

/** Set the baseline to `remote`. */
export function setBaseline(state: FileState, remote: RemoteState): void {
  state.lastModified = remote.modifiedTime;
  if (remote.revisionId === null) delete state.extra[REVISION];
  else state.extra[REVISION] = remote.revisionId;
}

/** The current baseline, as recorded. */
export function currentBaseline(state: FileState): RemoteState {
  return { modifiedTime: state.lastModified, revisionId: baselineRevision(state) ?? null };
}

/** Record the remote state of an upstream copy a push just parked. */
export function recordParked(state: FileState, remote: RemoteState): void {
  state.extra[PARKED] = { modifiedTime: remote.modifiedTime, revisionId: remote.revisionId };
}

/** The parked copy's remote state, or null when none was recorded. */
function readParked(state: FileState): RemoteState | null {
  const value = state.extra[PARKED];
  if (!isRecord(value) || typeof value["modifiedTime"] !== "string") return null;
  const revision = value["revisionId"];
  return { modifiedTime: value["modifiedTime"], revisionId: typeof revision === "string" ? revision : null };
}

/**
 * Apply the pull-side baseline rule. `remote` is what this pull read;
 * `parkedCopyExists` says whether a `.remote.md` sits in the attach scope;
 * `dirty` whether any content file has an unpushed edit after this pull.
 */
export function reconcileBaseline(
  state: FileState,
  opts: { remote: RemoteState; parkedCopyExists: boolean; dirty: boolean },
): void {
  if (opts.parkedCopyExists) {
    // A `.remote.md` parked before `parked` was recorded has no known
    // revision: hold the baseline where it is, so the push after the merge
    // compares against it and parks again if the remote moved meanwhile.
    const parked = readParked(state);
    if (parked !== null) setBaseline(state, parked);
    return;
  }
  delete state.extra[PARKED];
  if (!opts.dirty) setBaseline(state, opts.remote);
}

/** Start a push: forget the previous pass's refusal. */
export function clearPushRefusal(state: FileState): void {
  delete state.extra[PUSH_REFUSED];
}

/** Record why this pass's push was refused. */
export function recordPushRefusal(state: FileState, reason: string): void {
  state.extra[PUSH_REFUSED] = reason;
}

/** This pass's push refusal, if any. */
export function pushRefusal(state: FileState): string | undefined {
  const value = state.extra[PUSH_REFUSED];
  return typeof value === "string" ? value : undefined;
}
