// # Source card page wording
//
// The page turns the server's summary into plain lines: status, the current
// state, each part, record counts, and one row per run.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { countsLine, readerLines, runRows, sourceNameOf, stateLine, statusLine, targetLines, type SourceSummaryData } from "../../src/lib/source-card-text.js";

const NOW = Date.parse("2026-03-05T10:00:00.000Z");
const base: SourceSummaryData = {
  name: "Jobs", cardRel: "_config/sources/Jobs.source.card", status: "active", recipe: "jobs", onDemand: false,
  targets: {}, counts: { active: 12, missing: 2, gone: 3 }, position: "a3f9a2c1:9", readers: [], runs: [],
};

void test("the name is the card's file stem", async (t) => {
  t.check([sourceNameOf("_config/sources/Jobs.source.card"), sourceNameOf("_config/sources/.source.card"), sourceNameOf("Jobs.md")], ["Jobs", null, null]);
});

void test("status in plain words, with the reason", async (t) => {
  t.check([
    statusLine(base),
    statusLine({ status: "stopped", statusReason: "school year ended" }),
    statusLine({ status: "finished" }),
    statusLine({ status: "gone" }),
  ], ["Active", "Stopped: school year ended", "Finished", "No longer exists"]);
});

void test("the current state in one line", async (t) => {
  const lastOk = "2026-03-05T08:00:00.000Z";
  t.check([
    stateLine(base, NOW),
    stateLine({ ...base, latest: "ok", lastOk }, NOW),
    stateLine({ ...base, latest: "auth-required", lastOk, failing: { kind: "auth-required", detail: "logged-out", since: "2026-03-03T08:00:00.000Z" } }, NOW),
    stateLine({ ...base, latest: "unreachable", lastOk }, NOW),
    stateLine({ ...base, latest: "changed", failing: { kind: "changed", detail: "no table", since: "2026-03-04T08:00:00.000Z" } }, NOW),
  ], [
    "Not run yet",
    "Last read 2h ago",
    "Logged out since Mar 3. Last read 2h ago.",
    "Last read 2h ago. The latest attempt failed: could not be reached.",
    "Stopped working after the site changed since Mar 4. Not read yet.",
  ]);
});

void test("each part, counts and runs", async (t) => {
  const summary: SourceSummaryData = {
    ...base,
    targets: {
      globex: { failing: { kind: "blocked", detail: "403", since: "2026-03-04T08:00:00.000Z" } },
      acme: { lastOk: "2026-03-05T09:00:00.000Z" },
    },
    runs: [
      { at: "2026-03-05T09:00:00.000Z", kind: "ok", counts: { returned: 10, added: 2, changed: 1, gone: 1, ended: 1, reappeared: 0 }, failedTargets: { globex: "blocked" }, warnings: [{ code: "w", message: "one row skipped" }] },
      { at: "2026-03-04T09:00:00.000Z", kind: "auth-required" },
      { at: "2026-03-03T09:00:00.000Z", kind: "ok", baseline: true },
    ],
  };
  t.check(targetLines(summary, NOW), [
    { name: "acme", text: "Read 1h ago", failing: false },
    { name: "globex", text: "Blocked by the site since Mar 4", failing: true },
  ]);
  t.check(countsLine(summary.counts), "12 current (2 missing from the last read), 3 no longer on the site");
  t.check(runRows(summary.runs, NOW).map((r) => [r.when, r.outcome, r.read, r.added, r.changed, r.left, r.warnings]), [
    ["1h ago", "Read; 1 part not read", "10", "2", "1", "2", "one row skipped"],
    ["1d ago", "Logged out", "", "", "", "", ""],
    ["2d ago", "First read", "", "", "", "", ""],
  ]);
});

void test("who reads the source, and how far each got", async (t) => {
  const lastRun = "2026-03-05T08:00:00.000Z";
  t.check(readerLines([
    { schedule: "jobs-watch", kind: "watch", enabled: true, lastRun, waiting: 0 },
    { schedule: "jobs-roundup", kind: "watch", enabled: true, lastRun, waiting: 1 },
    { schedule: "jobs-flood", kind: "watch", enabled: true, lastRun, waiting: 412, held: true, lost: { from: 11, to: 60 } },
    { schedule: "jobs-due", kind: "due", enabled: false },
  ], NOW).map((line) => [line.text, line.held]), [
    ["jobs-watch: last ran 2h ago, up to date", false],
    ["jobs-roundup: last ran 2h ago, 1 change not looked at yet", false],
    ["jobs-flood: last ran 2h ago, on hold: more changes came at once than it may pass (412 waiting), 50 older changes deleted before it read them", true],
    ["jobs-due: not run yet, turned off", false],
  ]);
});
