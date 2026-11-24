// # A late task notice shows when the task stopped, in the viewer's zone
//
// `lateNoticeTime` gives the pill a time only when the notice was queued more
// than a minute before the turn that delivered it. It formats in the browser's
// zone (`TZ` here): the time alone on the delivery day, the date too otherwise.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { lateNoticeTime } from "../../../../src/components/chat/user-message/task-notice-time.js";

function inZone<T>(tz: string, fn: () => T): T {
  const before = process.env["TZ"];
  process.env["TZ"] = tz;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env["TZ"];
    else process.env["TZ"] = before;
  }
}

// The space before "PM" differs between ICU versions, so a date's expected text
// comes from the runtime's own formatting of the same instant.
const dateTimeShown = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

void test("A notice delivered hours later shows its queue time in the viewer's zone", async (t) => {
  // Queued 21:12 UTC, delivered the same Chicago evening: the pill says 3:12 PM,
  // the viewer's time, not the server's.
  const shown = inZone("America/Chicago", () => lateNoticeTime({ queuedAt: "2026-11-24T21:12:00.000Z", deliveredAt: "2026-11-24T23:00:00.000Z" }));
  t.check(shown?.replace(/\s/g, " "), "3:12 PM");
});

void test("A notice delivered on a later local day shows the date as well", async (t) => {
  const queuedAt = "2026-11-24T21:12:00.000Z";
  t.check(
    inZone("America/Chicago", () => lateNoticeTime({ queuedAt, deliveredAt: "2026-11-25T15:00:00.000Z" })),
    inZone("America/Chicago", () => dateTimeShown(queuedAt)),
  );
});

void test("A notice delivered within a minute, or with no queue record, shows no time", async (t) => {
  t.check(
    {
      prompt: lateNoticeTime({ queuedAt: "2026-11-24T21:12:00.000Z", deliveredAt: "2026-11-24T21:12:30.000Z" }),
      unrecorded: lateNoticeTime({ queuedAt: undefined, deliveredAt: "2026-11-24T21:12:30.000Z" }),
    },
    { prompt: null, unrecorded: null },
  );
});
