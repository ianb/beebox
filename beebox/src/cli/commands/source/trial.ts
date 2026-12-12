/**
 * Trying a watch without telling anyone: `--dry-run`. The command runs for
 * real, with `BBX_NOTIFY_DRY_RUN=1` so `bbx notify` prints its notice and
 * sends nothing, and the watch's position is not kept.
 *
 * A watch over a source still marked `building`, run without the flag (its
 * schedule), is held: the command is not run at all, and the watch prints
 * what it would have passed. A command can write a card or start an agent,
 * and a trial that nobody asked for must do neither. See plan:web-data-sources.
 */

import { MEMORY_ENV } from "../../../core/schedule/memory.js";
import type { DeclaredSource } from "../../../core/sources/declare.js";
import type { Change, StoreState } from "../../../core/sources/state.js";
import { readChanges } from "../../../core/sources/store/core.js";

export const NOTIFY_DRY_RUN_ENV = "BBX_NOTIFY_DRY_RUN";

/** True when the command runs with notices printed and no position kept: `--dry-run`. */
export function isTrial(dryRun: boolean | undefined): boolean {
  return dryRun === true;
}

export const TRIAL_NOTICE = "dry run: notices are printed, not sent, and this watch's position is not kept; anything else the command does still happens";

/** True when the command must not run: the source is still being built and nobody asked for a try. */
export function isHeld(source: DeclaredSource, dryRun: boolean | undefined): boolean {
  return dryRun !== true && source.status === "building";
}

/** Say what a held watch would have passed. The lines go to stdout, as the command would have received them. */
export function reportHeld(source: DeclaredSource, lines: readonly unknown[]): void {
  console.error(`source ${source.name} is still marked building: the command was not run and this watch's position is not kept. It would have received ${String(lines.length)} ${lines.length === 1 ? "line" : "lines"}. Try the command with --dry-run; bbx source start ${source.name} when it works.`);
  for (const line of lines) console.log(JSON.stringify(line));
}

/** What the command may know about the source: its latest result and when it last read. */
export function sourceEnv(state: StoreState): Record<string, string> {
  return { BBX_SOURCE_LATEST: state.meta.latest?.kind ?? "none", BBX_SOURCE_AS_OF: state.meta.lastOk ?? "" };
}

/** The environment for the command: in a trial, no carry file to write and notices in dry-run mode. */
export function watchEnv(env: NodeJS.ProcessEnv, { trial, state }: { trial: boolean; state: StoreState }): NodeJS.ProcessEnv {
  if (!trial) return { ...env, ...sourceEnv(state) };
  const { [MEMORY_ENV.carryOut]: _carryOut, ...rest } = env;
  return { ...rest, ...sourceEnv(state), [NOTIFY_DRY_RUN_ENV]: "1" };
}

/**
 * Something to try a watch on when no change is waiting: the newest stored
 * record that passes the filter, as an `added` change. A new source has only
 * its baseline, which made no change lines.
 */
function sampleChange(state: StoreState, { filter, now }: { filter: (change: Change) => boolean; now: string }): Change | undefined {
  const newest = state.records.filter((r) => r.gone === undefined).toSorted((a, b) => b.lastSeen.localeCompare(a.lastSeen));
  for (const record of newest) {
    const change: Change = { seq: 0, at: now, kind: "added", id: record.id, data: record.data, ...(record.target === undefined ? {} : { target: record.target }) };
    if (filter(change)) return change;
  }
  return undefined;
}

/** For a dry run with no change waiting: the latest change that passes the filter, or a sample from a stored record. */
export async function somethingToTry(state: StoreState, { storeDir, filter, now }: { storeDir: string; filter: (change: Change) => boolean; now: string }): Promise<Change[]> {
  const latest = (await readChanges(storeDir, {})).changes.findLast(filter);
  if (latest !== undefined) {
    console.error(`no change is waiting: trying change ${latest.seq} again`);
    return [latest];
  }
  const sample = sampleChange(state, { filter, now });
  if (sample === undefined) return [];
  console.error(`no change to try: using the stored record ${"id" in sample ? sample.id : ""} as a sample "added" change`);
  return [sample];
}
