// # applyRun: what one run result does to a source's stored records
//
// `applyRun` (`src/core/sources/apply/core.ts`) is pure. Each test is one rule
// of plan:web-data-sources (Track A): a failure changes no record; the first
// success is a baseline; a record leaves only inside a part of the site the
// run read.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { applyRun, type Applied } from "../../../../src/core/sources/apply/core.js";
import type { SourceDecl } from "../../../../src/core/sources/apply/precheck.js";
import type { RunFailure, RunOk, RunResult, SourceRecord } from "../../../../src/core/sources/result.js";
import { emptyState, type Change, type StoreState } from "../../../../src/core/sources/state.js";

const DECL: SourceDecl = { returns: "full-set", schemaHash: "h1", validate: () => [] };
const RECENT: SourceDecl = { ...DECL, returns: "recent" };
const day = (n: number) => `2026-03-${String(n).padStart(2, "0")}T08:00:00.000Z`;

const rec = (id: string, data: unknown): SourceRecord => ({ id, data });
const inT = (target: string, record: SourceRecord): SourceRecord => ({ ...record, target });
const okRun = (records: SourceRecord[], extra?: Partial<RunOk>): RunOk => ({ kind: "ok", records, coverage: "complete", warnings: [], ...extra });
const LOGGED_OUT: RunFailure = { kind: "auth-required", reason: "logged-out", fixableBy: "person" };
const DOWN: RunFailure = { kind: "unreachable", detail: "HTTP 500" };

/** Apply a run that must not be refused. */
function apply(state: StoreState, input: { result: RunResult; now: string; decl?: SourceDecl }): Applied {
  const applied = applyRun(state, { result: input.result, now: input.now, decl: input.decl ?? DECL });
  if (!applied.ok) throw new Error(`refused: ${JSON.stringify(applied.error)}`);
  return applied.value;
}

/** A change without its time; distributes over the union so each kind keeps its own fields. */
type Timeless = Change extends infer C ? (C extends unknown ? Omit<C, "at"> : never) : never;

/** Apply runs in order, one per day from the 1st, and return each run's changes without `at`. */
function runs(results: RunResult[], decl?: SourceDecl): { state: StoreState; changes: Timeless[][] } {
  let state = emptyState();
  const changes: Timeless[][] = [];
  for (const [i, result] of results.entries()) {
    const applied = apply(state, { result, now: day(i + 1), ...(decl === undefined ? {} : { decl }) });
    state = applied.state;
    changes.push(applied.changes.map(({ at: _at, ...body }) => body));
  }
  return { state, changes };
}

const active = (state: StoreState) => state.records.filter((r) => r.gone === undefined).map((r) => r.id);

void test("rule 1: a failure changes no record and opens one episode", (t) => {
  const { state, changes } = runs([okRun([rec("a", 1)]), LOGGED_OUT, LOGGED_OUT]);
  t.check(changes, [
    [{ seq: 1, kind: "status", status: "baseline" }],
    [{ seq: 2, kind: "status", status: "auth-required", detail: "logged-out" }],
    // The second failed run of the same kind is the same episode.
    [],
  ]);
  t.check(active(state), ["a"]);
  t.check(state.meta.episode, { failure: LOGGED_OUT, since: day(2) });
  t.check(state.meta.lastOk, day(1));
  t.end();
});

void test("rule 1: a different failure kind starts a new episode", (t) => {
  const { state, changes } = runs([LOGGED_OUT, DOWN]);
  t.check(changes[1], [{ seq: 2, kind: "status", status: "unreachable", detail: "HTTP 500" }]);
  t.check(state.meta.episode, { failure: DOWN, since: day(2) });
  t.end();
});

void test("rule 2: a declared account must be reported and must match", (t) => {
  const decl: SourceDecl = { ...DECL, account: "Priya Marlowe" };
  const missing = apply(emptyState(), { result: okRun([rec("a", 1)]), now: day(1), decl });
  t.check(missing.result, { kind: "changed", detail: "recipe did not report the account" });
  const wrong = apply(emptyState(), { result: okRun([rec("a", 1)], { account: "Tomas Marlowe" }), now: day(1), decl });
  t.check(wrong.result, { kind: "auth-required", reason: "wrong-account", fixableBy: "person" });
  t.check(wrong.state.records, []);
  const right = apply(emptyState(), { result: okRun([rec("a", 1)], { account: "Priya Marlowe" }), now: day(1), decl });
  t.check(active(right.state), ["a"]);
  // An `unchanged` answer is checked too.
  const unchanged = apply(right.state, { result: okRun([], { unchanged: true }), now: day(2), decl });
  t.check(unchanged.result.kind, "changed");
  t.end();
});

void test("rule 3: unchanged moves the last-ok time and no record's times", (t) => {
  const { state, changes } = runs([okRun([rec("a", 1)]), okRun([], { unchanged: true })]);
  t.check(changes[1], []);
  t.check(state.meta.lastOk, day(2));
  t.check(state.records, [{ id: "a", data: 1, firstSeen: day(1), lastSeen: day(1) }]);
  t.end();
});

void test("rule 3: unchanged with nothing verified is a changed failure", (t) => {
  const first = apply(emptyState(), { result: okRun([], { unchanged: true }), now: day(1) });
  t.check(first.result, { kind: "changed", detail: "unchanged with nothing verified" });
  // A full set whose last success read only some targets has not been verified whole.
  const partial = runs([okRun([inT("x", rec("a", 1))], { coverage: { targets: { x: "ok", y: DOWN } } })]);
  const second = apply(partial.state, { result: okRun([], { unchanged: true }), now: day(2) });
  t.check(second.result.kind, "changed");
  t.end();
});

void test("rule 4: the first successful run is a baseline with no added changes", (t) => {
  const first = apply(emptyState(), { result: okRun([rec("a", 1), rec("b", 2)]), now: day(1) });
  t.check(first.changes, [{ seq: 1, at: day(1), kind: "status", status: "baseline" }]);
  t.check(first.runEntry, { at: day(1), kind: "ok", baseline: true, counts: { returned: 2, added: 0, changed: 0, gone: 0, ended: 0, reappeared: 0 } });
  t.check(active(first.state), ["a", "b"]);
  t.end();
});

void test("rule 5: a keep record stands for the stored one; an unknown keep is a recipe bug", (t) => {
  // Trace 3: A kept, B re-read and changed, nothing gone.
  const { state, changes } = runs([okRun([rec("a", 1), rec("b", 2)]), okRun([{ id: "a", keep: true }, rec("b", 3)])]);
  t.check(changes[1], [{ seq: 2, kind: "changed", id: "b", before: 2, after: 3 }]);
  t.check(state.records, [
    { id: "a", data: 1, firstSeen: day(1), lastSeen: day(2) },
    { id: "b", data: 3, firstSeen: day(1), lastSeen: day(2) },
  ]);
  const unknown = apply(state, { result: okRun([{ id: "zz", keep: true }]), now: day(3) });
  t.check(unknown.result, { kind: "changed", detail: "keep for an id the store does not hold: zz" });
  t.check(active(unknown.state), ["a", "b"]);
  t.end();
});

void test("rule 6: recent adds and changes, and nothing is ever gone", (t) => {
  const { state, changes } = runs([okRun([rec("a", 1), rec("b", 2)]), okRun([rec("b", 20), rec("c", 3)])], RECENT);
  t.check(changes[1], [
    { seq: 2, kind: "changed", id: "b", before: 2, after: 20 },
    { seq: 3, kind: "added", id: "c", data: 3 },
  ]);
  t.check(active(state), ["a", "b", "c"]);
  t.end();
});

void test("rule 7: a complete full set marks an absent record gone", (t) => {
  const { state, changes } = runs([okRun([rec("a", 1), rec("b", 2)]), okRun([rec("b", 2)])]);
  t.check(changes[1], [{ seq: 2, kind: "gone", id: "a", data: 1 }]);
  t.check(state.records[0], { id: "a", data: 1, firstSeen: day(1), lastSeen: day(1), gone: { at: day(2), kind: "gone" } });
  t.end();
});

void test("rule 8, trace 1: a failed target's records stay until that target is read again", (t) => {
  const both = { targets: { A: "ok" as const, B: "ok" as const } };
  const { state, changes } = runs([
    okRun([inT("A", rec("a1", 1)), inT("B", rec("b1", 1)), inT("B", rec("b2", 2))], { coverage: both }),
    okRun([inT("A", rec("a1", 1))], { coverage: { targets: { A: "ok", B: DOWN } } }),
    okRun([inT("A", rec("a1", 1)), inT("B", rec("b1", 1))], { coverage: both }),
  ]);
  t.check(changes[1], [{ seq: 2, kind: "status", status: "unreachable", target: "B", detail: "HTTP 500" }]);
  t.check(changes[2], [
    { seq: 3, kind: "status", status: "ok", target: "B" },
    { seq: 4, kind: "gone", id: "b2", target: "B", data: 2 },
  ]);
  t.check(state.meta.targets, { A: { lastOk: day(3) }, B: { lastOk: day(3) } });
  t.end();
});

void test("rule 8: the run entry and target state name the failed target", (t) => {
  const first = okRun([inT("A", rec("a1", 1)), inT("B", rec("b1", 1))], { coverage: { targets: { A: "ok", B: "ok" } } });
  const { state } = runs([first]);
  const second = apply(state, { result: okRun([inT("A", rec("a1", 1))], { coverage: { targets: { A: "ok", B: DOWN } } }), now: day(2) });
  t.check(second.runEntry, {
    at: day(2),
    kind: "ok",
    counts: { returned: 1, added: 0, changed: 0, gone: 0, ended: 0, reappeared: 0 },
    failedTargets: { B: "unreachable" },
    warnings: [{ code: "partial", message: "not read this run: B" }],
  });
  t.check(second.state.meta.targets, { A: { lastOk: day(2) }, B: { lastOk: day(1), episode: { failure: DOWN, since: day(2) } } });
  t.check(second.state.records[1]?.lastSeen, day(1));
  t.end();
});

void test("rule 8: a record with no target, or of a failed target, is a changed failure", (t) => {
  const noTarget = apply(emptyState(), { result: okRun([rec("a", 1)], { coverage: { targets: { A: "ok" } } }), now: day(1) });
  t.check(noTarget.result, { kind: "changed", detail: "record a names no target in a by-target result" });
  const failed = apply(emptyState(), { result: okRun([inT("B", rec("b", 1))], { coverage: { targets: { B: DOWN } } }), now: day(1) });
  t.check(failed.result.kind, "changed");
  t.end();
});

void test("rule 8: a target read for the first time is a baseline for its records", (t) => {
  const { changes } = runs([
    okRun([inT("A", rec("a1", 1))], { coverage: { targets: { A: "ok" } } }),
    okRun([inT("A", rec("a1", 1)), inT("C", rec("c1", 1)), inT("A", rec("a2", 2))], { coverage: { targets: { A: "ok", C: "ok" } } }),
  ]);
  t.check(changes[1], [
    { seq: 2, kind: "status", status: "baseline", target: "C" },
    { seq: 3, kind: "added", id: "a2", target: "A", data: 2 },
  ]);
  t.end();
});

void test("rule 9: an absent record past its end has ended, only inside a covered part", (t) => {
  const decl: SourceDecl = { ...DECL, ends: "start" };
  const past = { start: "2026-03-01T18:00:00Z" };
  const future = { start: "2026-03-20" };
  const today = { start: "2026-03-02" };
  const first = okRun([rec("past", past), rec("future", future), rec("today", today)]);
  const { changes } = runs([first, okRun([])], decl);
  t.check(changes[1], [
    { seq: 2, kind: "ended", id: "past", data: past },
    { seq: 3, kind: "gone", id: "future", data: future },
    // A bare date ends when its day does: on the 2nd, a class dated the 2nd that vanished was canceled.
    { seq: 4, kind: "gone", id: "today", data: today },
  ]);
  const uncovered = runs([first, okRun([])], { ...decl, returns: "recent" });
  t.check(uncovered.changes[1], []);
  t.end();
});

void test("rule 10: a gone record that appears again has returned", (t) => {
  const { state, changes } = runs([okRun([rec("a", 1)]), okRun([]), okRun([rec("a", 5)])]);
  t.check(changes[2], [{ seq: 3, kind: "returned", id: "a", data: 5, before: 1 }]);
  t.check(state.records, [{ id: "a", data: 5, firstSeen: day(1), lastSeen: day(3) }]);
  t.end();
});

void test("rule 10, trace 2: auth-required, then unchanged, then a new id", (t) => {
  const { changes } = runs([okRun([rec("a", 1)]), LOGGED_OUT, okRun([], { unchanged: true }), okRun([rec("a", 1), rec("b", 2)])], RECENT);
  t.check(changes.slice(1), [
    [{ seq: 2, kind: "status", status: "auth-required", detail: "logged-out" }],
    [{ seq: 3, kind: "status", status: "ok" }],
    [{ seq: 4, kind: "added", id: "b", data: 2 }],
  ]);
  t.end();
});

void test("rule 11: a schema edit that stored records fail refuses the run", (t) => {
  const { state } = runs([okRun([rec("a", { n: 1 }), rec("b", { n: "two" })])]);
  const strict: SourceDecl = { ...DECL, schemaHash: "h2", validate: (data) => (JSON.stringify(data).includes("two") ? ["n: must be a number"] : []) };
  t.check(applyRun(state, { result: okRun([rec("a", { n: 1 })]), decl: strict, now: day(2) }), {
    ok: false,
    error: { kind: "schema-mismatch", count: 1, messages: ["n: must be a number"] },
  });
  // The check comes before an `unchanged` answer too.
  t.check(applyRun(state, { result: okRun([], { unchanged: true }), decl: strict, now: day(2) }).ok, false);
  // An edit every stored record passes is taken.
  const loose = apply(state, { result: okRun([], { unchanged: true }), decl: { ...DECL, schemaHash: "h3" }, now: day(2) });
  t.check(loose.state.meta.schemaHash, "h3");
  t.end();
});

void test("rule 11: returned records that fail the schema make the run a changed failure", (t) => {
  const decl: SourceDecl = { ...DECL, validate: (data) => (data === 2 ? ["must be odd"] : []) };
  const applied = apply(emptyState(), { result: okRun([rec("a", 1), rec("b", 2)]), now: day(1), decl });
  t.check(applied.result, { kind: "changed", detail: "1 record(s) do not match the schema: b: must be odd" });
  t.end();
});

void test("rule 12: a first read after failures on an empty store is ok, then baseline", (t) => {
  const { changes } = runs([DOWN, okRun([rec("a", 1)])]);
  t.check(changes[1], [
    { seq: 2, kind: "status", status: "ok" },
    { seq: 3, kind: "status", status: "baseline" },
  ]);
  t.end();
});

void test("rule 14: more than half of the covered records leaving in one run is a warning", (t) => {
  const { state } = runs([okRun([rec("a", 1), rec("b", 1), rec("c", 1), rec("d", 1)])]);
  const applied = apply(state, { result: okRun([rec("a", 1)]), now: day(2) });
  t.check(applied.runEntry.warnings, [{ code: "count-fell", message: "3 of 4 records left in one run" }]);
  t.end();
});

void test("a record id returned twice is a changed failure", (t) => {
  const applied = apply(emptyState(), { result: okRun([rec("a", 1), rec("a", 2)]), now: day(1) });
  t.check(applied.result, { kind: "changed", detail: "record id a returned twice" });
  t.end();
});

void test("equal fingerprints mean unchanged whatever the data says", (t) => {
  const { changes } = runs([
    okRun([{ id: "a", data: "summary one", fingerprint: "f" }]),
    okRun([{ id: "a", data: "summary two", fingerprint: "f" }]),
    okRun([{ id: "a", data: "summary two", fingerprint: "g" }]),
  ]);
  t.check(changes.slice(1), [[], [{ seq: 2, kind: "changed", id: "a", before: "summary two", after: "summary two" }]]);
  t.end();
});

void test("a target the recipe stops listing is marked unreported, keeps its records, and comes back when listed", (t) => {
  const first = okRun([inT("A", rec("a1", 1)), inT("B", rec("b1", 1))], { coverage: { targets: { A: "ok", B: "ok" } } });
  const onlyA = okRun([inT("A", rec("a1", 1))], { coverage: { targets: { A: "ok" } } });
  const { state, changes } = runs([first, onlyA, onlyA]);
  // B was taken out of the params: nothing of B's is gone, and B stops counting toward freshness from the 2nd.
  t.check(changes.slice(1), [[], []]);
  t.check(active(state), ["a1", "b1"]);
  t.check(state.meta.targets, { A: { lastOk: day(3) }, B: { lastOk: day(1), unreportedSince: day(2) } });
  const back = apply(state, { result: first, now: day(4) });
  t.check(back.state.meta.targets, { A: { lastOk: day(4) }, B: { lastOk: day(4) } });
  t.end();
});

void test("a windowed list notes the first read that left a record off, and a keep can move a record's target", (t) => {
  const both = { targets: { A: "ok" as const, B: "ok" as const } };
  const { state } = runs([
    okRun([inT("A", rec("a1", 1)), inT("B", rec("b1", 1))], { coverage: both }),
    // a1 is off the list on the 2nd. B is down, so nothing is said about b1.
    okRun([], { coverage: { targets: { A: "ok", B: DOWN } } }),
    // Still off on the 3rd: the date stays the first one.
    okRun([inT("B", rec("b1", 1))], { coverage: both }),
  ], RECENT);
  t.check(state.records.map((r) => [r.id, r.offSince ?? null, r.gone ?? null]), [["a1", day(2), null], ["b1", null, null]]);
  // A record that comes back is on the list again; a `keep` that names another target moves it there.
  const back = apply(state, { result: okRun([{ id: "a1", keep: true, target: "B" }, inT("B", rec("b1", 1))], { coverage: both }), now: day(4), decl: RECENT });
  t.check(back.state.records.map((r) => [r.id, r.target, r.offSince ?? null]), [["a1", "B", null], ["b1", "B", null]]);
  t.end();
});
