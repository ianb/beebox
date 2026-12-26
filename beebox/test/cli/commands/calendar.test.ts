// # `bbx calendar` prints the box's times
//
// A server's own zone is usually UTC, so the command showed UTC times and cut
// the day at UTC midnight. It now uses the timezone in `_config/box.json`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { calendarCommand } from "../../../src/cli/commands/calendar.js";
import { createCalendarTemplate } from "../../../src/schemas/calendar.js";
import { consoleLines } from "../../helpers/console-lines.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

void test("an event prints at its time in the box's timezone", async (t) => {
  const box = await makeTmpBox();
  const cwd = process.cwd();
  const before = process.env.TZ;
  t.teardown(async () => {
    process.chdir(cwd);
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
    await box.cleanup();
  });
  process.env.TZ = "UTC";
  await box.write("_config/box.json", JSON.stringify({ timezone: "Asia/Tokyo" }));
  await box.write("_content/calendar/Main.calendar.card", createCalendarTemplate({ name: "Main", id: "primary", access: "owner", syncing: true }));
  // Two days from now is inside the default seven-day range in any zone.
  const day = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10).replaceAll("-", "");
  await box.write("_content/calendar/Main.attach/call.ics", [
    "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:call", "SUMMARY:Call",
    `DTSTART:${day}T120000Z`, `DTEND:${day}T130000Z`, "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n"));
  process.chdir(box.root);
  const lines = consoleLines(t, "log");
  await calendarCommand.parseAsync([], { from: "user" });
  // Tokyo is nine hours ahead of UTC all year.
  t.check(lines(), [str`${any(String)}  21:00-22:00  Call`]);
});
