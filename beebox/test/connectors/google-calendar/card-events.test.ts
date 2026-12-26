// The calendar card page's events: one folder's files in a range. A single
// event outside the range is left out (loading only expands recurrence within
// it), a recurring series is expanded, and a file that does not parse is named
// rather than silently dropped, so the page never shows "No events" over an
// incomplete read.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { join } from "node:path";
import { loadCardEvents } from "../../../src/connectors/google-calendar/card-events.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const ics = (summary: string, lines: string): string =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${summary}\r\nSUMMARY:${summary}\r\n${lines}END:VEVENT\r\nEND:VCALENDAR\r\n`;

void test("events in range, recurrence expanded, unreadable files named", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const dir = "_content/calendar/Family.attach";
  await box.seed(`${dir}/a.ics`, ics("Dentist", "DTSTART:20261105T150000Z\r\nDTEND:20261105T160000Z\r\nLOCATION:Lakeview Dental\r\n"));
  await box.seed(`${dir}/b.ics`, ics("Far off", "DTSTART:20261220T150000Z\r\nDTEND:20261220T160000Z\r\n"));
  await box.seed(`${dir}/c.ics`, ics("Swim", "DTSTART:20261030T163000Z\r\nDTEND:20261030T180000Z\r\nRRULE:FREQ=WEEKLY;COUNT=3\r\n"));
  await box.seed(`${dir}/d.ics`, "not a calendar\n");
  // Parses, but has no start: it cannot be placed, so it is unreadable, not "no events".
  await box.seed(`${dir}/e.ics`, ics("Undated", ""));
  // All-day: a calendar date, so a viewer in any zone shows it on Nov 3.
  await box.seed(`${dir}/f.ics`, ics("Election day", "DTSTART;VALUE=DATE:20261103\r\nDTEND;VALUE=DATE:20261104\r\n"));

  t.check(await loadCardEvents(join(box.root, dir), { from: new Date("2026-10-29T00:00:00Z"), to: new Date("2026-11-28T00:00:00Z") }), {
    events: [
      { start: "2026-10-30T16:30:00.000Z", end: "2026-10-30T18:00:00.000Z", allDay: false, summary: "Swim", location: undefined, file: "c.ics" },
      { start: "2026-11-03", end: "2026-11-04", allDay: true, summary: "Election day", location: undefined, file: "f.ics" },
      { start: "2026-11-05T15:00:00.000Z", end: "2026-11-05T16:00:00.000Z", allDay: false, summary: "Dentist", location: "Lakeview Dental", file: "a.ics" },
      { start: "2026-11-06T16:30:00.000Z", end: "2026-11-06T18:00:00.000Z", allDay: false, summary: "Swim", location: undefined, file: "c.ics" },
      { start: "2026-11-13T16:30:00.000Z", end: "2026-11-13T18:00:00.000Z", allDay: false, summary: "Swim", location: undefined, file: "c.ics" },
    ],
    unreadable: ["d.ics", "e.ics"],
  });
});

// The server's zone (UTC in production) is not the reader's. A reader in Chicago
// asks for December 26 and 27: 06:00Z to 06:00Z. By the server's date, a birthday
// on the 26th was already over at 06:00 and left out, and the 28th was listed (issue
// 2026-11-12-date-bugs-found-by-temporal-census). All-day events go by the reader's days.
void test("all-day events are placed by the reader's days", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const zone = process.env.TZ;
  t.teardown(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  process.env.TZ = "UTC";
  const dir = "_content/calendar/Family.attach";
  for (const day of ["25", "26", "27", "28"]) {
    const next = String(Number(day) + 1);
    await box.seed(`${dir}/once-${day}.ics`, ics(`Once ${day}`, `DTSTART;VALUE=DATE:202612${day}\r\nDTEND;VALUE=DATE:202612${next}\r\n`));
    await box.seed(`${dir}/yearly-${day}.ics`, ics(`Yearly ${day}`, `DTSTART;VALUE=DATE:202412${day}\r\nDTEND;VALUE=DATE:202412${next}\r\nRRULE:FREQ=YEARLY\r\n`));
  }
  const { events } = await loadCardEvents(join(box.root, dir), {
    from: new Date("2026-12-26T06:00:00Z"), to: new Date("2026-12-28T06:00:00Z"), days: { from: "2026-12-26", to: "2026-12-28" },
  });
  t.check(events.map((event) => `${event.start} ${event.summary}`), [
    "2026-12-26 Once 26", "2026-12-26 Yearly 26", "2026-12-27 Once 27", "2026-12-27 Yearly 27",
  ]);
});
