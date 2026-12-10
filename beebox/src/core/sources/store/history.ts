/**
 * The store over time: the records as they stood at a past moment, and
 * pruning by retention. See plan:web-data-sources (Track A).
 */

import * as path from "node:path";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { assertNever } from "../../../shared/invariant.js";
import { ChangeSchema, RunEntrySchema, type Change, type StoredRecord, type StoreState } from "../state.js";
import { readJsonl, STORE_FILES, toJsonl } from "./core.js";

/**
 * The records as they stood at `time`, by undoing every later change, newest
 * first. A record whose first sighting is later than `time` is dropped (a
 * baseline stores records with no `added` change). Changes that retention
 * pruned cannot be undone, so the answer is exact only back to the oldest
 * kept change.
 */
export function recordsAt(state: StoreState, { changes, time }: { changes: readonly Change[]; time: string }): StoredRecord[] {
  const byId = new Map(state.records.map((r) => [r.id, r]));
  const later = changes.filter((c) => c.at > time).toSorted((a, b) => b.seq - a.seq);
  for (const change of later) {
    if (change.kind === "status") continue;
    const current = byId.get(change.id);
    if (current === undefined) continue;
    switch (change.kind) {
      case "added":
        byId.delete(change.id);
        break;
      case "changed":
        byId.set(change.id, { ...current, data: change.before });
        break;
      case "gone":
      case "ended": {
        const { gone: _gone, ...rest } = current;
        byId.set(change.id, rest);
        break;
      }
      case "returned":
        byId.set(change.id, { ...current, data: change.before, gone: { at: time, kind: "gone" } });
        break;
      default:
        assertNever(change);
    }
  }
  return [...byId.values()].filter((r) => r.firstSeen <= time);
}

export interface Retention {
  /** Milliseconds a gone record is kept after it left. */
  records: number;
  changes: number;
  runs: number;
}

const DAY_MS = 86_400_000;
export const DEFAULT_RETENTION: Retention = { records: 90 * DAY_MS, changes: 90 * DAY_MS, runs: 30 * DAY_MS };

function cutoff(now: string, ms: number): string {
  return new Date(Date.parse(now) - ms).toISOString();
}

export interface PruneInput {
  retention: Retention;
  now: string;
  returns: "recent" | "full-set";
  /** True for a record's target when this run listed that part of the site afresh. */
  enumerated: (target: string | undefined) => boolean;
}

/**
 * Drop records past retention. A record that left the site goes when it has
 * been gone that long. In a `recent` source nothing is ever marked gone, so a
 * record goes when no run has returned it for that long and this run listed
 * its part of the site without it: it scrolled out of the window. A failed
 * run and an `unchanged` answer list nothing, so they forget nothing. A
 * record still on a `full-set` site is never pruned.
 */
export function pruneRecords(records: StoredRecord[], { retention, now, returns, enumerated }: PruneInput): StoredRecord[] {
  const before = cutoff(now, retention.records);
  return records.filter((r) => {
    if (r.gone !== undefined) return r.gone.at >= before;
    return returns === "full-set" || r.lastSeen >= before || !enumerated(r.target);
  });
}

async function pruneLog<T extends { at: string }>(file: string, { lines, before }: { lines: T[]; before: string }): Promise<void> {
  const kept = lines.filter((line) => line.at >= before);
  if (kept.length < lines.length) await writeFileAtomic(file, { content: toJsonl(kept) });
}

/** Rewrite the change log and run log without lines past retention. Sequence numbers are not reused. */
export async function pruneLogs(dir: string, { retention, now }: { retention: Retention; now: string }): Promise<void> {
  const changesFile = path.join(dir, STORE_FILES.changes);
  const runsFile = path.join(dir, STORE_FILES.runs);
  await pruneLog(changesFile, { lines: await readJsonl(changesFile, ChangeSchema), before: cutoff(now, retention.changes) });
  await pruneLog(runsFile, { lines: await readJsonl(runsFile, RunEntrySchema), before: cutoff(now, retention.runs) });
}
