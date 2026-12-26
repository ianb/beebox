// The shell's clock agrees with box time (plan:fast-cheap-box, Track 2): a
// model that saw two dates in one run wrote about the difference.

import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { test } from "tap";
import { writeClock } from "../../../../src/dev/replay-bench/main/clock.js";

void test("date and git both give the case's day", async (t) => {
  const box = t.testdir({ "note.txt": "x" });
  const clock = join(box, "clock");
  await writeClock(clock, "2026-11-17T08:00:00-06:00");
  const shell = (line: string): string => execFileSync("/bin/sh", ["-c", line], { cwd: box, env: { PATH: `${clock}:/usr/bin:/bin`, TZ: "UTC", HOME: box }, encoding: "utf8" }).trim();
  t.check(shell("date '+%F %H:%M'"), "2026-11-17 14:00");
  // A call that names its own time keeps it.
  t.check(shell(process.platform === "darwin" ? "date -r 0 +%F" : "date -d @0 +%F"), "1970-01-01");
  shell("git init -q . && git add note.txt && git -c user.name=Alice -c user.email=alice@example.com commit -q -m one");
  t.check(shell("git log -1 --format=%cd --date=short"), "2026-11-17");
  t.check(shell("git log --oneline --since='2 days ago' | wc -l"), "1");
});
