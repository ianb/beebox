---
title: "Calendar .ics timezone blocks use United States daylight-saving dates for every zone"
workstream: bug-burn-down
area: beebox
labels: [calendar, timezone]
filed-by: agent
discovered-by: agent
discovered-in: worktree-code-accounting-survey — reading the calendar connector for the code ledger
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Each VTIMEZONE block now carries the zone's own change dates, found from the zone data. An `.ics` file already written keeps its old block until its event is next rewritten. In a zone with no simple yearly rule, such as Morocco, an event more than two years old gets one fixed offset.

`addDstComponents` in `beebox/src/connectors/google-calendar/ics.ts` writes the
change dates into each `VTIMEZONE` block. For every northern zone it writes the
United States rule: the second Sunday in March to the first Sunday in November.
For every southern zone it writes the first Sunday in October to the first
Sunday in April. European zones change on the last Sundays of March and October,
so their blocks are wrong for two or three weeks in March and about one week in
autumn. Other zones with their own dates are wrong in the same way.

`icsToGoogleEvent` uses the block to compute the time.

## Observed 2026-12-23

A calendar with `vtimezoneBlock("Europe/London")` and
`DTSTART;TZID=Europe/London:20260315T100000` went through `icsToGoogleEvent`.
The result was `2026-03-15T09:00:00.000Z`. London is on UTC that day, so the
correct result is `10:00Z`. The same input for `America/New_York` gave the
correct `14:00Z`.

## Who meets it

- `eventToIcs` puts the block in every `.ics` file it writes. From reading the
  code, not from a run: a local edit to an event in those weeks would be pushed
  to Google one hour early.
- `bbx calendar` prints the block for an agent to copy into a new event.

A related bug, now closed, was about the event time and not the block:
[A pulled calendar event can land at the wrong local time](2026-10-18-calendar-ics-labels-unconverted-time-with-event-zone.md).
