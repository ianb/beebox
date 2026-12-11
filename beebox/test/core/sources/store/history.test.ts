// # The store over time: past states and pruning
//
// `recordsAt` (`src/core/sources/store/history.ts`) undoes later changes to
// answer "what did this say then". Retention drops gone records and old log
// lines; active records are never pruned.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { applyRun } from "../../../../src/core/sources/apply/core.js";
import type { SourceDecl } from "../../../../src/core/sources/apply/precheck.js";
import type { RunResult } from "../../../../src/core/sources/result.js";
import { emptyState, type Change, type StoreState } from "../../../../src/core/sources/state.js";
import { loadStore, readChanges, readRuns, saveStore } from "../../../../src/core/sources/store/core.js";
import { pruneLogs, pruneRecords, recordsAt, type RecordRetention } from "../../../../src/core/sources/store/history.js";

const DECL: SourceDecl = { returns: "full-set", schemaHash: "h", validate: () => [] };
const day = (n: number) => `2026-03-${String(n).padStart(2, "0")}T08:00:00.000Z`;
const ok = (records: Array<[string, unknown]>): RunResult => ({ kind: "ok", coverage: "complete", warnings: [], records: records.map(([id, data]) => ({ id, data })) });

/** Apply and save one run per day into `dir`; returns the final state and every change. */
async function history(dir: string, results: RunResult[]): Promise<{ state: StoreState; changes: Change[] }> {
  let state = emptyState();
  const changes: Change[] = [];
  for (const [i, result] of results.entries()) {
    const applied = applyRun(state, { result, decl: DECL, now: day(i + 1) });
    if (!applied.ok) throw new Error("refused");
    state = applied.value.state;
    changes.push(...applied.value.changes);
    await saveStore(dir, applied.value);
  }
  return { state, changes };
}

const RUNS = [ok([["a", 1], ["b", 1]]), ok([["a", 2], ["b", 1], ["c", 1]]), ok([["a", 2], ["c", 1]]), ok([["a", 2], ["b", 3], ["c", 1]])];

async function tmpStore(t: Test): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-store-"));
  t.teardown(() => fs.rm(root, { recursive: true, force: true }));
  return path.join(root, "data");
}

void test("a saved store loads back, and its directory ignores itself", async (t) => {
  const dir = await tmpStore(t);
  const { state, changes } = await history(dir, RUNS);
  t.check(await loadStore(dir), state);
  t.check((await readChanges(dir, {})).changes, changes);
  t.check((await readChanges(dir, { after: 4, kinds: ["returned"] })).changes.map((c) => c.seq), [5]);
  t.check((await readRuns(dir)).map((r) => r.at), [day(1), day(2), day(3), day(4)]);
  t.check(await fs.readFile(path.join(dir, ".gitignore"), "utf8"), "*\n");
  // A store that was never written is empty, not an error.
  t.check(await loadStore(path.join(dir, "missing")), emptyState());
});

void test("recordsAt replays the change log backwards", async (t) => {
  const dir = await tmpStore(t);
  const { state, changes } = await history(dir, RUNS);
  const at = (time: string) => recordsAt(state, { changes, time }).map((r) => [r.id, r.data, r.gone === undefined ? "active" : "gone"]);
  t.check(at(day(1)), [["a", 1, "active"], ["b", 1, "active"]]);
  t.check(at(day(2)), [["a", 2, "active"], ["b", 1, "active"], ["c", 1, "active"]]);
  t.check(at(day(3)), [["a", 2, "active"], ["b", 1, "gone"], ["c", 1, "active"]]);
  t.check(at(day(4)), [["a", 2, "active"], ["b", 3, "active"], ["c", 1, "active"]]);
  t.check(at("2026-02-01T00:00:00.000Z"), []);
});

void test("retention drops gone records and old log lines, and sequence numbers continue", async (t) => {
  const dir = await tmpStore(t);
  const { state } = await history(dir, RUNS.slice(0, 3));
  const retention = { records: { ageMs: 86_400_000 }, changes: 86_400_000, runs: 86_400_000 };
  const prune = (input: { now: string; returns: "recent" | "full-set"; enumerated?: boolean; records?: RecordRetention; retiredAt?: string }): string[] =>
    pruneRecords(state.records, {
      retention: { ...retention, records: input.records ?? retention.records },
      now: input.now,
      returns: input.returns,
      enumerated: () => input.enumerated ?? true,
      retiredAt: () => input.retiredAt,
    }).map((r) => r.id);
  // b left on the 3rd: kept on the 4th, pruned by the 5th.
  t.check(prune({ now: day(4), returns: "full-set" }), ["a", "b", "c"]);
  t.check(prune({ now: "2026-03-05T09:00:00.000Z", returns: "full-set" }), ["a", "c"]);
  // A record still on a full-set site is never pruned, however old. In a windowed source, a record no run has
  // returned for the retention period has scrolled out of the window and goes (a and c were last returned on the 3rd).
  t.check(prune({ now: "2026-06-01T09:00:00.000Z", returns: "full-set" }), ["a", "c"]);
  t.check(prune({ now: "2026-03-04T07:00:00.000Z", returns: "recent" }), ["a", "b", "c"]);
  t.check(prune({ now: "2026-03-05T09:00:00.000Z", returns: "recent" }), []);
  // A failed run or an `unchanged` answer listed nothing, so it forgets nothing: a feed that answers 304 for months keeps its items.
  t.check(prune({ now: "2026-06-01T09:00:00.000Z", returns: "recent", enumerated: false }), ["a", "c"]);
  // A count keeps the records still on the site first, then the ones that left most recently: with room for two, b (gone) has none.
  t.check(prune({ now: day(4), returns: "full-set", records: { count: 2 } }), ["a", "c"]);
  t.check(prune({ now: day(4), returns: "full-set", records: { count: 3 } }), ["a", "b", "c"]);
  // With an age and a count, whichever keeps fewer applies.
  t.check(prune({ now: "2026-03-05T09:00:00.000Z", returns: "full-set", records: { ageMs: 86_400_000, count: 3 } }), ["a", "c"]);
  // `all` keeps everything, however long ago it left.
  t.check(prune({ now: "2026-06-01T09:00:00.000Z", returns: "recent", records: "all" }), ["a", "b", "c"]);
  // Records of a target the recipe stopped reading left when it was retired.
  t.check(prune({ now: "2026-06-01T09:00:00.000Z", returns: "full-set", retiredAt: day(3) }), []);
  t.check(prune({ now: day(4), returns: "full-set", retiredAt: day(3) }), ["a", "b", "c"]);
  await pruneLogs(dir, { retention, now: "2026-03-03T09:00:00.000Z" });
  const kept = await readChanges(dir, {});
  t.check({ seqs: kept.changes.map((c) => c.seq), oldestSeq: kept.oldestSeq }, { seqs: [4], oldestSeq: 4 });
  t.check((await readRuns(dir)).map((r) => r.at), [day(3)]);
  t.check((await loadStore(dir)).meta.nextSeq, 5);
});

void test("a log that is ahead of the state file never has a sequence number reused", async (t) => {
  const dir = await tmpStore(t);
  const { state } = await history(dir, RUNS.slice(0, 2));
  // A crash after the log was appended and before the state file was written: the state still says the old number.
  await fs.writeFile(path.join(dir, "state.json"), JSON.stringify({ ...state.meta, nextSeq: 2 }));
  t.check((await readChanges(dir, {})).changes.map((c) => c.seq), [1, 2, 3]);
  t.check((await loadStore(dir)).meta.nextSeq, 4);
});
