// # What of a run to believe
//
// A record is gone after two good reads without it. A part of the site that
// lost more than half of its records at once is a failed read of that part. A
// bad record does not cost the good ones. `applyRun` is pure; these are the
// rules of plan:source-runs-and-readers (Tracks C and D).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import { applyRun, type Applied, type ApplyInput } from "../../../../src/core/sources/apply/core.js";
import type { SourceDecl } from "../../../../src/core/sources/apply/precheck.js";
import { parseRunResult, type RunFailure, type RunOk, type SourceRecord } from "../../../../src/core/sources/result.js";
import { emptyState, type StoreState } from "../../../../src/core/sources/state.js";

const DECL: SourceDecl = { returns: "full-set", schemaHash: "h1", goneAfter: 2, ends: "ends", validate: (data) => (data === "bad" ? ["must be good"] : []) };
const day = (n: number): string => `2026-03-${String(n).padStart(2, "0")}T08:00:00.000Z`;
const DOWN: RunFailure = { kind: "unreachable", detail: "HTTP 500" };

const rec = (id: string, data: unknown): SourceRecord => ({ id, data });
const list = (prefix: string, [from, to]: [number, number]): SourceRecord[] => Array.from({ length: to - from + 1 }, (_, i) => rec(`${prefix}${String(from + i)}`, "good"));
const inT = (target: string, records: SourceRecord[]): SourceRecord[] => records.map((record) => ({ ...record, target }));
const okRun = (records: SourceRecord[], extra?: Partial<RunOk>): RunOk => ({ kind: "ok", records, coverage: "complete", warnings: [], ...extra });
const both = ([a, b]: [SourceRecord[], SourceRecord[]], extra?: Partial<RunOk>): RunOk => okRun([...inT("A", a), ...inT("B", b)], { coverage: { targets: { A: "ok", B: "ok" } }, ...extra });

function apply(state: StoreState, input: Omit<ApplyInput, "decl"> & { decl?: SourceDecl }): Applied {
  const applied = applyRun(state, { ...input, decl: input.decl ?? DECL });
  if (!applied.ok) throw new Error(`refused: ${JSON.stringify(applied.error)}`);
  return applied.value;
}

/** Apply runs one per day from the 1st. Each run's changes as "kind id", failures as the kind and detail. */
function days(results: (RunOk | RunFailure)[], decl?: SourceDecl): { state: StoreState; said: string[][] } {
  let state = emptyState();
  const said: string[][] = [];
  for (const [i, result] of results.entries()) {
    const applied = apply(state, { result, now: day(i + 1), ...(decl === undefined ? {} : { decl }) });
    state = applied.state;
    said.push(applied.changes.map((c) => (c.kind === "status" ? `${c.status}${c.target === undefined ? "" : ` ${c.target}`}` : `${c.kind} ${c.id}`)));
  }
  return { state, said };
}

const missing = (state: StoreState): string[] => state.records.filter((r) => r.missing !== undefined).map((r) => r.id);
const gone = (state: StoreState): string[] => state.records.filter((r) => r.gone !== undefined).map((r) => r.id);

void test("a record absent once is missing and nothing is said; absent twice in a row it is gone", (t) => {
  const all = list("e", [1, 6]);
  // e1 is left out once and returns. e2 is left out on the 4th and 5th.
  const { state, said } = days([okRun(all), okRun(all.slice(1)), okRun(all), okRun(all.filter((r) => r.id !== "e2")), okRun(all.filter((r) => r.id !== "e2"))]);
  t.check(said, [["baseline"], [], [], [], ["gone e2"]]);
  t.check([missing(state), gone(state)], [[], ["e2"]]);
  t.check(state.records.find((r) => r.id === "e2")?.gone, { at: day(5), kind: "gone" });
  t.end();
});

void test("a failed read between two good ones says nothing about a missing record", (t) => {
  const run = (b: SourceRecord[] | RunFailure): RunOk => "kind" in b ? okRun(inT("A", list("a", [1, 1])), { coverage: { targets: { A: "ok", B: b } } }) : both([list("a", [1, 1]), b]);
  const { state, said } = days([run(list("b", [1, 6])), run(list("b", [2, 6])), run(DOWN), run(list("b", [2, 6]))]);
  t.check(said.slice(1), [[], ["unreachable B"], ["ok B", "gone b1"]]);
  t.check(gone(state), ["b1"]);
  t.end();
});

void test("an item whose own date has passed has ended at once; the card can ask for one read, or three", (t) => {
  const dated = [rec("past", { ends: "2026-03-01" }), ...list("e", [1, 5])];
  // Read on the 3rd: "past" was over on the 1st.
  t.check(days([okRun(dated), okRun(dated), okRun(dated.slice(1))]).said[2], ["ended past"]);
  const less = okRun(list("e", [2, 6]));
  t.check(days([okRun(list("e", [1, 6])), less], { ...DECL, goneAfter: 1 }).said[1], ["gone e1"]);
  t.check(days([okRun(list("e", [1, 6])), less, less, less], { ...DECL, goneAfter: 3 }).said.slice(1), [[], [], ["gone e1"]]);
  t.end();
});

void test("a part that lost more than half at once is not believed; the other parts are", (t) => {
  const before = both([list("a", [1, 10]), list("b", [1, 3])]);
  const { state } = days([before]);
  // A returns 4 of 10 and a newcomer; B has a new record. The recipe's cursor and `finished` came with a read that was refused.
  const result = both([[...list("a", [1, 4]), ...list("new", [1, 1])], list("b", [1, 4])], { cursor: "page-2", finished: { reason: "all read" } });
  const applied = apply(state, { result, now: day(2) });
  t.check(applied.changes.map(({ at: _at, seq: _seq, ...change }) => change), [
    { kind: "status", status: "needs-review", target: "A", detail: "6 of 10 records are not in this read" },
    { kind: "added", id: "b4", data: "good", target: "B" },
  ]);
  t.check(applied.state.records.filter((r) => r.target === "A").map((r) => [r.id, r.lastSeen, r.missing]), list("a", [1, 10]).map((r) => [r.id, day(1), undefined]));
  t.check(applied.state.meta.cursor, undefined);
  t.check(applied.result, { kind: "ok", records: inT("B", list("b", [1, 4])), warnings: [], coverage: { targets: { A: { kind: "needs-review", detail: "6 of 10 records are not in this read" }, B: "ok" } } });
  t.end();
});

void test("a source without targets fails whole; half, a small part, and a windowed list are ordinary", (t) => {
  t.check(days([okRun(list("e", [1, 10])), okRun(list("e", [1, 4]))]).said[1], ["needs-review"]);
  t.check(days([okRun(list("e", [1, 10])), okRun(list("e", [1, 5]))]).said[1], []);
  // One of two left: that is what two records do.
  t.check(missing(days([okRun(list("e", [1, 2])), okRun(list("e", [1, 1]))]).state), ["e2"]);
  t.check(days([okRun(list("e", [1, 10])), okRun(list("e", [11, 20]))], { ...DECL, returns: "recent" }).said[1], list("e", [11, 20]).map((r) => `added ${r.id}`));
  // Two drops of 4 in 10: the second read lacks 8 of 10, counting those already missing.
  t.check(days([okRun(list("e", [1, 10])), okRun(list("e", [1, 6])), okRun(list("e", [1, 2]))]).said.slice(1), [[], ["needs-review"]]);
  // A term ended: dates that passed explain the drop.
  const term = list("e", [1, 10]).map((r) => rec(r.id, { ends: "2026-03-01" }));
  t.check(days([okRun(term), okRun(term), okRun(term.slice(8))]).said[2], term.slice(0, 8).map((r) => `ended ${r.id}`));
  t.end();
});

void test("accepting a drop takes the one that was seen, and the next read agrees with it", (t) => {
  const { state } = days([both([list("a", [1, 10]), list("b", [1, 1])])]);
  const read = (n: number): RunOk => both([list("a", [1, n]), list("b", [1, 1])]);
  // The agent counted 4 on the site. A read with 3 is a worse one.
  t.check(applyRun(state, { result: read(3), now: day(2), decl: DECL, acceptDrop: { target: "A", remaining: 4 } }), { ok: false, error: { kind: "fewer-than-seen", returned: 3, remaining: 4 } });
  t.check(applyRun(state, { result: read(4), now: day(2), decl: DECL, acceptDrop: { target: "C", remaining: 4 } }), { ok: false, error: { kind: "no-such-part", target: "C", targets: ["A", "B"] } });
  const accepted = apply(state, { result: read(4), now: day(2), acceptDrop: { target: "A", remaining: 4 } });
  t.check([accepted.accepted, accepted.changes.map((c) => c.kind), gone(accepted.state)], [6, Array.from({ length: 6 }, () => "gone" as const), list("a", [5, 10]).map((r) => r.id)]);
  // The next scheduled read of the same 4 finds nothing wrong.
  t.check(apply(accepted.state, { result: read(4), now: day(3) }).changes, []);
  // Most came back by the time the agent ran: nothing to accept, and the ordinary rule holds for the rest.
  const recovered = apply(state, { result: read(8), now: day(2), acceptDrop: { target: "A", remaining: 4 } });
  t.check([recovered.accepted, recovered.changes, missing(recovered.state)], [0, [], ["a9", "a10"]]);
  t.end();
});

void test("another part cannot take a record out of a part that was not believed", (t) => {
  const { state } = days([both([list("a", [1, 10]), list("b", [1, 1])])]);
  // B now lists a10 too. Applied, it would move out of A, whose records are to stand.
  const applied = apply(state, { result: both([list("a", [1, 2]), [...list("b", [1, 1]), rec("a10", "other")]]), now: day(2) });
  t.check(applied.state.records.find((r) => r.id === "a10"), { id: "a10", data: "good", target: "A", firstSeen: day(1), lastSeen: day(1) });
  t.check(applied.runEntry.warnings?.map((w) => w.code), ["held-elsewhere", "partial"]);
  t.end();
});

void test("one bad record is set aside: what was stored stands, and the rest is applied", (t) => {
  const { state } = days([okRun(list("e", [1, 6]))]);
  const applied = apply(state, { result: okRun([rec("e1", "bad"), ...list("e", [2, 7]), rec("e9", "bad")].slice(0, 7)), now: day(2) });
  // e1 is neither changed nor missing.
  t.check([applied.changes.map((c) => c.kind), missing(applied.state)], [["added"], []]);
  t.check(applied.state.records.find((r) => r.id === "e1"), { id: "e1", data: "good", firstSeen: day(1), lastSeen: day(1) });
  t.check(applied.runEntry.warnings, [{ code: "bad-records", message: "1 record(s) do not match the schema: e1: must be good; what was stored for them stands" }]);
  // A bad copy of a record that is gone does not bring it back.
  const goneState = days([okRun(list("e", [1, 6])), okRun(list("e", [2, 6])), okRun(list("e", [2, 6]))]).state;
  t.check(apply(goneState, { result: okRun([rec("e1", "bad"), ...list("e", [2, 6])]), now: day(4) }).changes, []);
  t.end();
});

void test("a part that is mostly bad fails, and only that part", (t) => {
  const bad = (n: number): SourceRecord[] => list("x", [1, n]).map((r) => rec(r.id, "bad"));
  const run = (a: SourceRecord[]): string[] => {
    const { result } = apply(emptyState(), { result: both([a, list("b", [1, 1])]), now: day(1) });
    return result.kind === "ok" && result.coverage !== "complete" ? Object.values(result.coverage.targets).map((o) => (o === "ok" ? "ok" : o.kind)) : [result.kind];
  };
  // Two of thirty is a tenth or less; two of ten is not. A part whose only record is bad has nothing to keep.
  t.check([run([...list("a", [1, 28]), ...bad(2)]), run([...list("a", [1, 8]), ...bad(2)]), run(bad(1))], [["ok", "ok"], ["changed", "ok"], ["changed", "ok"]]);
  t.end();
});

void test("an id returned twice: the same content is one record, different content is a bad one", (t) => {
  const same = apply(emptyState(), { result: okRun([...list("e", [1, 3]), rec("e1", "good")]), now: day(1) });
  t.check([same.state.records.length, same.runEntry.warnings?.map((w) => w.code)], [3, ["repeated-records"]]);
  const differ = apply(emptyState(), { result: okRun([...list("e", [1, 3]), rec("e1", "other")]), now: day(1) });
  t.check([differ.state.records.map((r) => r.id), differ.runEntry.warnings?.[0]?.message], [["e2", "e3"], "record e1 returned twice; what was stored for them stands"]);
  t.end();
});

void test("an item with no id is one bad record in the part it names, not an invalid run", (t) => {
  const parsed = parseRunResult({ ...both([list("a", [1, 3]), list("b", [1, 1])]), records: [...inT("A", list("a", [1, 3])), { target: "A", data: 1 }, ...inT("B", list("b", [1, 1]))] });
  if (!parsed.ok) throw new Error(parsed.detail);
  t.check(parsed.malformed, [{ target: "A", message: any(String).includes("needs an id") }]);
  const applied = apply(emptyState(), { result: parsed.result, malformed: parsed.malformed, now: day(1) });
  t.check([applied.state.records.length, applied.runEntry.warnings?.map((w) => w.code)], [4, ["bad-records"]]);
  t.end();
});

// Found in review: B's rows hid A's drop from the check and were then discarded, so two such reads announced all of A as gone.
void test("a part that failed cannot vouch for another part's records, nor lose them", (t) => {
  const { state } = days([both([list("a", [1, 4]), list("b", [1, 4])])]);
  // A is empty. B lists A's records as its own, and is too broken to believe.
  const broken = both([[], [...list("a", [1, 4]), rec("x", "bad"), rec("y", "bad")]]);
  const first = apply(state, { result: broken, now: day(2) });
  t.check(first.changes.map((c) => (c.kind === "status" ? `${c.status} ${c.target ?? ""}` : c.kind)), ["needs-review A", "changed B"]);
  t.check(apply(first.state, { result: broken, now: day(3) }).changes, []);
  // One of A's six is seen only in B, which failed: A does not lose it, and does not count it as missing.
  const six = days([both([list("a", [1, 6]), list("b", [1, 4])])]).state;
  const partly = apply(six, { result: both([list("a", [1, 5]), [rec("a6", "good"), rec("x", "bad"), rec("y", "bad")]]), now: day(2) });
  t.check([missing(partly.state), partly.state.records.find((r) => r.id === "a6")?.target], [[], "A"]);
  t.end();
});

void test("a known record with a broken field was seen: it is neither missing nor gone", (t) => {
  let { state } = days([okRun(list("a", [1, 5]))]);
  for (const n of [2, 3]) {
    const parsed = parseRunResult({ ...okRun([]), records: [{ id: "a1", data: "good", fingerprint: 7 }, ...list("a", [2, 5])] });
    if (!parsed.ok) throw new Error(parsed.detail);
    const applied = apply(state, { result: parsed.result, malformed: parsed.malformed, now: day(n) });
    t.check(applied.changes, []);
    state = applied.state;
  }
  t.check([missing(state), gone(state)], [[], []]);
  t.end();
});

void test("a drop is not settled by a read whose part was not believed", (t) => {
  const { state } = days([both([list("a", [1, 10]), list("b", [1, 1])])]);
  const applied = apply(state, { result: both([[rec("a1", "bad"), rec("a2", "bad")], list("b", [1, 1])]), now: day(2), acceptDrop: { target: "A", remaining: 4 } });
  t.check([applied.accepted, gone(applied.state)], [undefined, []]);
  // B failed, and it lists a5: that one is neither counted nor gone.
  const beside = both([list("a", [1, 4]), [rec("a5", "good"), rec("x", "bad"), rec("y", "bad")]]);
  const accepted = apply(state, { result: beside, now: day(2), acceptDrop: { target: "A", remaining: 4 } });
  t.check([accepted.accepted, gone(accepted.state)], [5, ["a6", "a7", "a8", "a9", "a10"]]);
  t.end();
});

// A repaired recipe is judged by what it returned. After the rules, a candidate that reads 4 of 10 looks like "nothing changed".
void test("the evidence for a dry run is what the recipe returned, before the rules", (t) => {
  const { state } = days([both([list("a", [1, 10]), list("b", [1, 2])])]);
  const applied = apply(state, { result: both([[...list("a", [1, 3]), rec("a4", "bad")], list("b", [1, 1])]), now: day(2) });
  t.check(applied.evidence, { absent: [...list("a", [5, 10]), ...list("b", [2, 2])].map((r) => r.id), bad: [{ id: "a4", why: "must be good" }] });
  t.end();
});
