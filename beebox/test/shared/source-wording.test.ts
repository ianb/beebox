// # Source trouble wording
//
// One set of plain words for a failing source, shared by the dashboard row
// and the source card page. No internal names reach the person.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { dayWords, failureWords, needsAttention, troubleLine, troubleNeedsAttention, type SourceFailureKind } from "../../src/shared/source-wording.js";

const KINDS: SourceFailureKind[] = ["auth-required", "blocked", "changed", "rate-limited", "unreachable", "gone", "needs-review"];

void test("each failure kind has plain words and a level", async (t) => {
  t.check(KINDS.map((kind) => [failureWords(kind), needsAttention(kind)]), [
    ["logged out", true],
    ["blocked by the site", true],
    ["stopped working after the site changed", true],
    ["rate limited", false],
    ["could not be reached", false],
    ["no longer exists", true],
    ["read something it could not trust", true],
  ]);
});

void test("a day is a UTC calendar day", async (t) => {
  t.check(dayWords("2026-03-03T23:30:00.000Z"), "Mar 3");
});

void test("the trouble line names the whole-source failure first, else the unread parts", async (t) => {
  const since = "2026-03-03T08:00:00.000Z";
  const portal = { name: "portal", failing: { kind: "auth-required" as const, since }, targets: {} };
  t.check([troubleLine(portal), troubleNeedsAttention(portal)], ["portal: logged out since Mar 3", true]);
  const jobs = {
    name: "jobs",
    targets: { a: {}, b: { failing: { kind: "blocked" as const, since } }, c: {}, d: {}, e: {} },
  };
  t.check([troubleLine(jobs), troubleNeedsAttention(jobs)], ["jobs: 1 of 5 parts not read", false]);
  t.check(troubleLine({ name: "ok", targets: { a: {} } }), null);
});
