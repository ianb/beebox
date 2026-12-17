// # Which sources the monthly review looks at
//
// `selectSources` (`src/core/source-review/select.ts`) is pure. Each reason is
// what the logs show. A log that does not reach back over a rule's window says
// nothing. See plan:source-runs-and-readers (Track G).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { selectSources, type SourceFacts } from "../../../src/core/source-review/select.js";
import type { Change, Episode, RunEntry } from "../../../src/core/sources/state.js";

const NOW = "2026-06-01T07:00:00.000Z";
const ago = (days: number): string => new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
const runsEvery = (days: number, { from, warning }: { from: number; warning?: string }): RunEntry[] =>
  Array.from({ length: Math.floor(from / days) + 1 }, (_, i) => ({ at: ago(from - i * days), kind: "ok", ...(warning === undefined ? {} : { warnings: [{ code: "w", message: warning }] }) }));
const change = (days: number, kind: "added" | "returned"): Change => kind === "added" ? { kind, id: "x", data: 1, seq: 1, at: ago(days) } : { kind, id: "x", data: 1, before: 1, seq: 1, at: ago(days) };
const down = (days: number): Episode => ({ failure: { kind: "unreachable", detail: "HTTP 500" }, since: ago(days) });

/** A healthy daily source that changed yesterday. */
const healthy: SourceFacts = { name: "jobs", status: "active", cardCreated: ago(100), targetEpisodes: {}, runs: runsEvery(1, { from: 90 }), changes: [change(1, "added")], changesKeptMs: 90 * 86_400_000 };
const reasons = (facts: Partial<SourceFacts>): string[] => selectSources([{ ...healthy, ...facts }], NOW).flatMap((item) => item.reasons.map((r) => `${r.reason}: ${r.detail}`));

void test("a healthy source is not named, nor one that was stopped", (t) => {
  t.check([reasons({}), reasons({ status: "stopped", changes: [] })], [[], []]);
  t.end();
});

void test("each reason, at its limit", (t) => {
  t.check(reasons({ targetEpisodes: { acme: down(14), globex: down(13) } }), ["failing: acme: unreachable since 2026-05-18"]);
  t.check(reasons({ changes: [change(61, "added")] }), ["quiet: no record has changed in 60 days"]);
  t.check(reasons({ changes: [change(59, "added")] }), []);
  // Hourly, and something changed on one day.
  t.check(reasons({ runs: runsEvery(1 / 24, { from: 40 }), changes: [change(3, "added")] }), ["over-read: read 721 times in 30 days; records changed on 1 of them"]);
  t.check(reasons({ changes: [2, 4, 6, 8, 10].map((days) => change(days, "returned")) }), ["flicker: 5 records were marked gone and came back in 30 days"]);
  t.check(reasons({ runs: runsEvery(1, { from: 90, warning: "2 skipped" }) }), ['warned: "w: 2 skipped" in 31 of 31 runs']);
  // A draft that never ran has no log at all.
  t.check(reasons({ status: "building", cardCreated: ago(20), runs: [], changes: [] }), ["unfinished: still marked building since 2026-05-12, so its failures alert no one and its watches send nothing"]);
  t.end();
});

void test("a log that does not reach back says nothing", (t) => {
  // Twenty days old: it has not been quiet for sixty.
  t.check(reasons({ runs: runsEvery(1 / 24, { from: 20 }), changes: [] }), []);
  t.check(reasons({ runs: runsEvery(1, { from: 40 }), changes: [] }), []);
  // Changes are kept for a week: the one ten days ago is deleted, and the source is not quiet.
  t.check(reasons({ changes: [], changesKeptMs: 7 * 86_400_000 }), []);
  // A repeated warning is in the run log, which does reach back.
  t.check(reasons({ changes: [], changesKeptMs: 7 * 86_400_000, runs: runsEvery(1, { from: 90, warning: "2 skipped" }) }), ['warned: "w: 2 skipped" in 31 of 31 runs']);
  t.end();
});

void test("a settled reason is quiet for six months; a new reason, a new failure and \"later\" are not", (t) => {
  const past = (days: number, outcome: "leave" | "later") => ({ past: { quiet: { at: ago(days), outcome, why: "seasonal" }, failing: { at: ago(days), outcome, why: "seasonal" } } });
  const quiet = { changes: [] };
  t.check([reasons({ ...quiet, ...past(30, "leave") }), reasons({ ...quiet, ...past(181, "leave") }), reasons({ ...quiet, ...past(30, "later") })].map((r) => r.map((line) => line.split(":")[0])), [[], ["quiet"], ["quiet"]]);
  t.check(reasons({ ...past(30, "leave"), episode: down(40) }), []);
  t.check(reasons({ ...past(30, "leave"), episode: down(20) }), ["failing: the whole source: unreachable since 2026-05-12"]);
  t.end();
});

void test("at most three, the longest unreviewed first", (t) => {
  const named = (name: string, at?: string): SourceFacts => ({ ...healthy, name, changes: [], ...(at === undefined ? {} : { past: { quiet: { at, outcome: "later", why: "" } } }) });
  t.check(selectSources([named("a", ago(30)), named("b", ago(60)), named("c"), named("d", ago(90))], NOW).map((item) => item.name), ["c", "d", "b"]);
  t.end();
});
