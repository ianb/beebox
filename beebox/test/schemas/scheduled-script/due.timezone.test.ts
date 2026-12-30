// # A schedule in a time zone
//
// `timezone:` on a scheduled script names the zone its times are written in
// (plan:app-cards, Track 3). A 6:30 schedule stays at 6:30 on the
// person's clock when the clocks change, whatever zone the server runs in.
//
// In America/Chicago the clocks go forward on 2026-03-08 at 2:00 and back on
// 2026-11-01 at 2:00. The offset is -06:00 in winter and -05:00 in summer.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { describeCadence } from "../../../src/core/schedule/describe.js";
import { evaluateTaskHealth } from "../../../src/core/schedule/health.js";
import { normalizeScriptState } from "../../../src/core/schedule/state.js";
import { parseScheduleRrule } from "../../../src/scheduled-script-fields.js";
import { isDue } from "../../../src/schemas/scheduled-script/due.js";
import { parseScheduledScript, ScheduledScriptSchema, type ParsedScheduledScript, type ScheduledScriptFields } from "../../../src/schemas/scheduled-script/schema.js";

/** A schedule in Chicago time. */
function schedule(fields: Partial<ScheduledScriptFields>): ParsedScheduledScript {
  return parseScheduledScript({ type: "scheduled-script", runs: "echo hi", timezone: "America/Chicago", ...fields });
}

/** The problems the schema reports, as "field: message". */
function problems(fields: Record<string, string>): string[] {
  const parsed = ScheduledScriptSchema.frontmatterSchema.safeParse({ type: "scheduled-script", runs: "echo hi", ...fields });
  return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

function due(script: ParsedScheduledScript, { lastRun, now }: { lastRun: string | null; now: string }): boolean {
  return isDue(script, { lastRun, lastResult: lastRun === null ? null : "success", consecutiveFailures: 0, lastFailureFinal: false, now: new Date(now) });
}

// ## A daily cron keeps its clock time across both changes
void test("a daily 6:30 cron runs at 6:30 local before and after each clock change", async (t) => {
  const daily = schedule({ cron: "30 6 * * *" });
  const around = (instant: string, lastRun: string) => {
    const at = new Date(instant).getTime();
    return [-60_000, 60_000].map((shift) => due(daily, { lastRun, now: new Date(at + shift).toISOString() }));
  };
  t.check({
    winter: around("2026-03-07T06:30:00-06:00", "2026-03-06T12:31:00Z"),
    dayClocksGoForward: around("2026-03-08T06:30:00-05:00", "2026-03-07T12:31:00Z"),
    dayClocksGoBack: around("2026-11-01T06:30:00-06:00", "2026-10-31T11:31:00Z"),
  }, { winter: [false, true], dayClocksGoForward: [false, true], dayClocksGoBack: [false, true] });
});

// ## A weekly rule keeps its clock time too
//
// The start is local time. Monday 9:00 is 14:00 UTC in October and 15:00 UTC in
// November.
void test("a Monday 9:00 rule stays at 9:00 local", async (t) => {
  const monday = schedule({ rrule: "FREQ=WEEKLY;BYDAY=MO;DTSTART=20261005T090000" });
  t.check({
    summerBefore: due(monday, { lastRun: "2026-10-19T14:00:30Z", now: "2026-10-26T13:59:00Z" }),
    summerAfter: due(monday, { lastRun: "2026-10-19T14:00:30Z", now: "2026-10-26T14:01:00Z" }),
    winterBefore: due(monday, { lastRun: "2026-10-26T14:01:00Z", now: "2026-11-02T14:59:00Z" }),
    winterAfter: due(monday, { lastRun: "2026-10-26T14:01:00Z", now: "2026-11-02T15:01:00Z" }),
    onlyOnce: due(monday, { lastRun: "2026-11-02T15:01:00Z", now: "2026-11-02T20:00:00Z" }),
  }, { summerBefore: false, summerAfter: true, winterBefore: false, winterAfter: true, onlyOnce: false });
});

// A 2:30 daily rule has no 2:30 on the day the clocks go forward. It runs an hour
// later by the clock, and 1:30 on the day they go back runs once, the first time.
void test("a rule at a skipped or repeated clock time runs once that day", async (t) => {
  const skipped = schedule({ rrule: "FREQ=DAILY;DTSTART=20260301T023000" });
  const repeated = schedule({ rrule: "FREQ=DAILY;DTSTART=20261025T013000" });
  t.check({
    before330: due(skipped, { lastRun: "2026-03-07T08:31:00Z", now: "2026-03-08T03:29:00-05:00" }),
    at330: due(skipped, { lastRun: "2026-03-07T08:31:00Z", now: "2026-03-08T03:31:00-05:00" }),
    first130: due(repeated, { lastRun: "2026-10-31T06:31:00Z", now: "2026-11-01T01:31:00-05:00" }),
    second130: due(repeated, { lastRun: "2026-11-01T01:31:00-05:00", now: "2026-11-01T01:31:00-06:00" }),
  }, { before330: false, at330: true, first130: true, second130: false });
});

// The day the clocks go forward, a 2:30 reading runs at 3:30, after a 3:00 one.
// Answers follow the instants, not the readings.
void test("around a clock change the next and last runs follow real time", async (t) => {
  const rule = parseScheduleRrule("DTSTART:20260301T023000\nRRULE:FREQ=DAILY\nRDATE:20260308T030000", { anchor: new Date(0), timezone: "America/Chicago" });
  t.check({
    next: rule.after(new Date("2026-03-07T12:00:00-06:00"))?.toISOString(),
    then: rule.after(new Date("2026-03-08T03:00:00-05:00"))?.toISOString(),
    before: rule.before(new Date("2026-03-08T03:00:00-05:00"))?.toISOString(),
  }, {
    next: "2026-03-08T08:00:00.000Z",
    then: "2026-03-08T08:30:00.000Z",
    before: "2026-03-07T08:30:00.000Z",
  });
});

// Two readings ten minutes apart, 2:55 and 3:05, run at 3:55 and 3:05 that day.
void test("a run a clock change moved behind a later reading is still found from far away", async (t) => {
  const rule = parseScheduleRrule("DTSTART:20260308T025500\nRDATE:20260308T025500,20260308T030500", { anchor: new Date(0), timezone: "America/Chicago" });
  t.check({
    first: rule.after(new Date("2026-03-08T00:00:00-06:00"))?.toISOString(),
    last: rule.before(new Date("2026-03-08T06:00:00-05:00"))?.toISOString(),
    none: rule.after(new Date("2026-03-08T03:55:00-05:00")),
  }, {
    first: "2026-03-08T08:05:00.000Z",
    last: "2026-03-08T08:55:00.000Z",
    none: null,
  });
});

// ## `at` and `until` without an offset are local; with one they are as written
void test("at and until are local times unless they carry an offset", async (t) => {
  const local = schedule({ at: "2026-10-02T08:30", until: "2026-11-02" });
  t.check({ at: local.at, until: local.until, withOffset: schedule({ at: "2026-10-02T08:30:00Z" }).at }, {
    at: "2026-10-02T13:30:00.000Z",
    until: "2026-11-02T06:00:00.000Z",
    withOffset: "2026-10-02T08:30:00.000Z",
  });
});

// ## Health counts a missed run from the same clock
//
// Yesterday's run was at 6:30 in Chicago (12:30 UTC). At 11:00 UTC today, 5:00 in
// Chicago, nothing is late; by 20:00 in Chicago today's run is.
void test("health counts a missed run from the zone's clock", async (t) => {
  const statusAt = ({ fields, now }: { fields: Partial<ScheduledScriptFields>; now: string }) => evaluateTaskHealth({
    name: "demo",
    parsed: schedule(fields),
    state: normalizeScriptState({ lastRun: "2026-12-01T12:31:00Z", lastResult: "success", lastSuccess: "2026-12-01T12:31:00Z" }),
    now: new Date(now),
    cardMtime: new Date("2026-11-01T00:00:00Z"),
    missingConnectors: [],
    engineWaitReason: undefined,
  }).status;
  const cron = { cron: "30 6 * * *" };
  const rrule = { rrule: "FREQ=DAILY;DTSTART=20261101T063000" };
  t.check([cron, rrule].map((fields) => [statusAt({ fields, now: "2026-12-02T11:00:00Z" }), statusAt({ fields, now: "2026-12-03T02:00:00Z" })]), [
    ["ok", "overdue"],
    ["ok", "overdue"],
  ]);
});

// ## What cannot be read is refused when the card is written
void test("a zone or a time that cannot be read is a card error", async (t) => {
  const timezone = "America/Chicago";
  t.check({
    typo: problems({ cron: "30 6 * * *", timezone: "America/Chciago" }),
    skipped: problems({ at: "2026-03-08T02:30", timezone }),
    twice: problems({ at: "2026-11-01T01:30", timezone }),
    noStart: problems({ rrule: "FREQ=WEEKLY;BYDAY=MO", timezone }),
    utcStart: problems({ rrule: "FREQ=WEEKLY;BYDAY=MO;DTSTART=20261102T140000Z", timezone }),
    noZone: problems({ rrule: "FREQ=WEEKLY;BYDAY=MO;DTSTART=20261102T140000Z" }),
  }, {
    typo: ["timezone: must be an IANA time zone (e.g. America/Chicago)"],
    skipped: ["at: 2026-03-08T02:30 does not exist in America/Chicago (the clocks skip it); add an offset"],
    twice: ["at: 2026-11-01T01:30 happens twice in America/Chicago (the clocks fall back); add an offset to pick one"],
    noStart: ["rrule: with a timezone, an rrule needs its first time as local time: add ;DTSTART=<yyyymmdd>T<hhmmss>"],
    utcStart: ["rrule: with a timezone, write the rrule's times as local time, with no Z and no TZID (DTSTART=20261102T090000)"],
    noZone: [],
  });
});

// ## The cadence sentence names the zone
void test("the cadence sentence names the zone", async (t) => {
  t.check([
    describeCadence(schedule({ cron: "30 6 * * *" })),
    describeCadence(schedule({ at: "2026-10-02T08:30" })),
    describeCadence(schedule({ cron: "0 9 * * 1", until: "2026-11-02T17:00" })),
  ], [
    "At 6:30 AM (America/Chicago)",
    "Once at Oct 2, 2026, 8:30 AM (America/Chicago)",
    "At 9:00 AM, only on Monday (America/Chicago), until Nov 2, 2026, 5:00 PM",
  ]);
});
