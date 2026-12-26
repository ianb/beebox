// # VTIMEZONE blocks carry the zone's own change dates
//
// Every block used the United States dates, so an event in a week when Europe
// had not changed yet moved by an hour when it was read back
// (`issues/…/2026-12-23-calendar-timezone-block-uses-us-dst-dates-everywhere.md`).
// The expected instants are the zones' published rules.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { icsToGoogleEvent } from "../../../src/connectors/google-calendar/ics.js";
import { vtimezoneBlock } from "../../../src/connectors/google-calendar/vtimezone.js";

/** The UTC instant read back for `wall` (basic format) in `zone`, through that zone's block. */
function instantOf(zone: string, wall: string): string | undefined {
  const event = icsToGoogleEvent([
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", vtimezoneBlock(zone, 2026).trim(),
    "BEGIN:VEVENT", "UID:a", "SUMMARY:x", `DTSTART;TZID=${zone}:${wall}`, "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n"));
  return event?.start?.dateTime;
}

void test("a time in the weeks where zones disagree reads back as the right instant", async (t) => {
  t.check(
    {
      // London changes on March 29 and October 25, 2026; New York on March 8 and November 1.
      londonMarch: instantOf("Europe/London", "20260315T100000"),
      londonApril: instantOf("Europe/London", "20260401T100000"),
      londonLateOctober: instantOf("Europe/London", "20261028T100000"),
      newYorkMarch: instantOf("America/New_York", "20260315T100000"),
      // Sydney: first Sunday in April to first Sunday in October. Auckland: to the last Sunday in September.
      sydneyJanuary: instantOf("Australia/Sydney", "20260115T100000"),
      aucklandSeptember29: instantOf("Pacific/Auckland", "20260929T100000"),
      // No daylight saving.
      tokyo: instantOf("Asia/Tokyo", "20260315T100000"),
      // Morocco leaves UTC+1 only for Ramadan, February 15 to March 22, 2026: no yearly rule.
      casablancaRamadan: instantOf("Africa/Casablanca", "20260301T100000"),
      casablancaJune: instantOf("Africa/Casablanca", "20260601T100000"),
    },
    {
      londonMarch: "2026-03-15T10:00:00.000Z",
      londonApril: "2026-04-01T09:00:00.000Z",
      londonLateOctober: "2026-10-28T10:00:00.000Z",
      newYorkMarch: "2026-03-15T14:00:00.000Z",
      sydneyJanuary: "2026-01-14T23:00:00.000Z",
      aucklandSeptember29: "2026-09-28T21:00:00.000Z",
      tokyo: "2026-03-15T01:00:00.000Z",
      casablancaRamadan: "2026-03-01T10:00:00.000Z",
      casablancaJune: "2026-06-01T09:00:00.000Z",
    },
  );
});

void test("a zone that keeps one rule gets it as a yearly rule", async (t) => {
  t.check(vtimezoneBlock("Europe/London").split("\r\n").filter((line) => /^(?:DTSTART|RRULE)/.test(line)), [
    "DTSTART:19701025T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
    "DTSTART:19700329T010000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  ]);
});
