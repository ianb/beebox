// Matching a step's observations against its expectations: counts (exact and
// ranges), patterns a notice must and must not match, files, source status
// and the request ceiling, each with its evidence line.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { evaluateStep, stepEvidence, type StepObservation } from "../../../../src/dev/build-eval/cli/expectations.js";

const notice = (title: string, body: string): StepObservation["notices"][number] => ({ title, body, loudness: "loud", source: "schedule:w" });

const observed: StepObservation = {
  notices: [notice("Two nights free at A08", "Book: http://127.0.0.1:9/book/A08")],
  files: { "_content/calendar": [{ path: "2027/class.event.card", text: "title: Wheel class" }] },
  sourceStatus: "larkspur: failing since 10:00 (unreachable)",
  requests: 3,
};

void test("every check passes", (t) => {
  const checks = evaluateStep(
    {
      notices: 1,
      noticeIncludes: [/A08/, /\/book\/A08/],
      noticeExcludes: [/A11/],
      files: [{ dir: "_content/calendar", name: /\.event\.card$/, contains: /Wheel/, present: true }],
      sourceStatus: [/unreachable/],
      maxRequests: 3,
    },
    observed,
  );
  t.check(checks.map((c) => `${c.check}: ${String(c.pass)}`), [
    "notices: true",
    "notice includes: true",
    "notice includes: true",
    "notice excludes: true",
    "file present: true",
    "source status: true",
    "requests: true",
  ]);
  t.end();
});

void test("failures name what was seen", (t) => {
  const checks = evaluateStep({ notices: { max: 0 }, noticeExcludes: [/A08/], files: [{ dir: "_content/calendar", name: /event/, present: false }], maxRequests: 0 }, observed);
  t.check(checks.map((c) => c.pass), [false, false, false, false]);
  t.check(stepEvidence(checks), '1 new notice(s), expected at most 0: "Two nights free at A08"; /A08/ found in "Two nights free at A08\\nBook: http://127.0.0.1:9/book/A08"; _content/calendar/ /event/: 2027/class.event.card; 3 request(s) to the site, at most 0');
  t.end();
});

void test("a range passes inside its bounds", (t) => {
  const none: StepObservation = { ...observed, notices: [] };
  t.check(evaluateStep({ notices: { min: 1 } }, none)[0]?.pass, false);
  t.check(evaluateStep({ notices: { max: 1 } }, none)[0]?.pass, true);
  t.check(stepEvidence(evaluateStep({ notices: 0 }, none)), "0 new notice(s), expected 0: none");
  t.end();
});
