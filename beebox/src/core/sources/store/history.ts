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

/** Which records that left the site are kept. `all`: every one. Else the newest `count`, none older than `ageMs`; whichever keeps fewer. */
export type RecordRetention = "all" | { ageMs?: number; count?: number };

export interface Retention {
  records: RecordRetention;
  /** Milliseconds a change-log line is kept. */
  changes: number;
  runs: number;
}

const DAY_MS = 86_400_000;
/** The logs' retention when the card names none. Record retention has no default: the card states it. */
export const DEFAULT_LOG_RETENTION = { changes: 90 * DAY_MS, runs: 30 * DAY_MS };

function cutoff(now: string, ms: number): string {
  return new Date(Date.parse(now) - ms).toISOString();
}

export interface PruneInput {
  retention: Retention;
  now: string;
  returns: "recent" | "full-set";
  /** True for a record's target when this run listed that part of the site afresh. */
  enumerated: (target: string | undefined) => boolean;
  /** When the recipe stopped reading a record's target, if it did. */
  retiredAt: (target: string | undefined) => string | undefined;
}

/**
 * When a record left the site, or undefined while it is (as far as this run
 * can tell) still there. A gone record left when it was marked. A record of
 * a target the recipe no longer reads left when the target was retired. In a
 * `recent` source nothing is marked gone, so a record left at its last
 * sighting once a run lists its part of the site without it: it scrolled out
 * of the window. A failed run and an `unchanged` answer list nothing, so
 * they say nothing has left.
 */
function leftAt(r: StoredRecord, { now, returns, enumerated, retiredAt }: PruneInput): string | undefined {
  if (r.gone !== undefined) return r.gone.at;
  const retired = retiredAt(r.target);
  if (retired !== undefined) return retired;
  return returns === "recent" && r.lastSeen < now && enumerated(r.target) ? r.lastSeen : undefined;
}

/**
 * Drop the records the card's retention no longer keeps. A record still on
 * the site is never dropped and counts toward `count` first, so `count: 100`
 * on a feed that lists 20 keeps those and the 80 that left most recently.
 */
export function pruneRecords(records: StoredRecord[], input: PruneInput): StoredRecord[] {
  const rule = input.retention.records;
  if (rule === "all") return records;
  const left = new Map<string, string>();
  for (const r of records) {
    const at = leftAt(r, input);
    if (at !== undefined) left.set(r.id, at);
  }
  const before = rule.ageMs === undefined ? undefined : cutoff(input.now, rule.ageMs);
  const room = rule.count === undefined ? Infinity : Math.max(0, rule.count - (records.length - left.size));
  const kept = new Set(
    [...left]
      .filter(([, at]) => before === undefined || at >= before)
      .toSorted((a, b) => b[1].localeCompare(a[1]))
      .slice(0, room)
      .map(([id]) => id),
  );
  return records.filter((r) => !left.has(r.id) || kept.has(r.id));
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
