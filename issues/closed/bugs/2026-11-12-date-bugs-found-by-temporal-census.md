---
title: "Date bugs found by the Temporal census: wrong day, hand-rolled zone math, date-only parsing"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-guidance-scan — Temporal census and the parked temporal-everywhere plan
resolution: implemented
---

**Closed (implemented, 2026-12-26):** All-day events are placed by the reader's own dates, and usage is counted by day in the box's timezone. The backup day check stays as it is: its only effect is a backup some hours later.

The census for [temporal-everywhere](../../../beebox/docs/unimplemented-plans/temporal-everywhere.md)
(parked 2026-11-12) found date handling that gives a wrong day or a wrong
time. The full conversion was declined. The boxholder's direction for fixes:
store UTC; use the box's timezone mostly for display, or explicitly where a
format carries a zone (for example `.ics`); no async polyfill.

Citations are from 2026-11-11; recheck before acting.

## A day computed in UTC or the server's zone where the box's day is meant

- `core/chat/husk.ts`: husk file names slice the UTC date
  (`date.toISOString().slice(0, 10)`).
- `core/procedure/engine/phase.ts`: the "Current date:" line in procedure
  prompts uses the UTC date.
- `core/box-backup/scheduled.ts`: "already backed up today" compares
  host-local `getFullYear/getMonth/getDate`.
- `cli/commands/calendar.ts`: day bounds from `setHours(0, 0, 0, 0)`
  (host-local).
- `core/usage.ts`, `core/pi-sessions.ts`: usage rows are bucketed by UTC day.
  This fits "store UTC", but `bbx usage` shows those buckets as days. A
  change to box days must also rebuild stored rows: unchanged session files
  are skipped (`usage.ts:274`, `:321`), so old and new rows would mix.

For a box in a US timezone each is off by a day for part of every evening.

## Hand-rolled zone arithmetic

- `connectors/google-calendar/ics.ts` computes zone offsets with three
  `Intl.DateTimeFormat` calls.
- `cli/commands/remind/time.ts` converts a zone-local wall time to UTC by a
  round trip through `Intl.DateTimeFormat` and `getUTC*`.

Both are the code most likely to be wrong across a DST change.

## All-day and date-only values

- ICS `VALUE=DATE` events (`connectors/google-calendar/utils.ts:130`) become
  UTC midnight; shown in a zone west of UTC they land on the previous day.
- `new Date("YYYY-MM-DD")` parses as UTC midnight: candidates
  `components/todo-view-card-logic.ts:284`, `connector-activity/core.ts`,
  `cli/commands/session/format.ts`.

## Related

- [Schedules ignore the box timezone](../../features/2026-10-27-schedules-ignore-the-box-timezone.md)
- Box views: the views doc's "Dates" section and the `utc-today` and
  `date-string-parse` advice (box-view-guidance-and-checks plan) cover views.
  They currently recommend Temporal in views; that recommendation depends on
  the frontend polyfill, which loads asynchronously in `boot()`.

## 2026-12-26 recheck

Fixed:

- Chat card file names and the "Current date:" line in procedure prompts use the
  day in the box's timezone.
- `bbx calendar` (day bounds, all-day events and printed times) runs in the box's
  timezone.
- The zone arithmetic in `ics.ts` is replaced by
  `connectors/google-calendar/vtimezone.ts`, which finds each zone's own change
  dates.

Not defects:

- `cli/commands/remind/time.ts` tries the offsets on both sides of a change and
  refuses a time that is skipped or repeated.
- An all-day ICS date parses as local midnight, not UTC midnight, and
  `card-events.ts` reads it back in the same zone. The date is right.
- `todo-view-card-logic.ts` and `connector-activity/core.ts` build and format the
  day in UTC, so the day does not move. `session/format.ts` prints UTC times and
  parses no date-only text.

What remains:

- `core/box-backup/scheduled.ts` compares days in the server's zone. A 20-hour gap
  also applies, so the effect is only a backup some hours later.
- `core/usage.ts` and `core/pi-sessions.ts` count usage by UTC day. A change to box
  days must rebuild the stored rows.
- `connectors/google-calendar/utils.ts` (`expandRecurring`) places an all-day event
  by the server's own date. Where the server and the reader are in different zones, a
  repeating all-day event can show a day late: on a UTC server, a Chicago reader's
  December 26 returns the December 27 occurrence (found in review, 2026-12-26). A fix
  passes the reader's date bounds in beside the instants.

## 2026-12-26, second note

- An all-day event is now placed by the reader's own dates. The calendar page sends them
  beside the instants.
- Usage is counted by day in the box's timezone. The first sync afterwards reads every
  transcript again. Rows whose transcript is gone keep their UTC day.
- `core/box-backup/scheduled.ts` stays as it is. The effect is only a backup some hours
  later.

Nothing else on the list remains.
