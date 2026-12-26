// # A stale scheduler plist is reported
//
// A plist written before `scheduler start` moved under `bbx engine` kept the old
// command. launchd restarted it for six weeks and `bbx engine scheduler status`
// said only "loaded"
// (`issues/…/2026-11-09-stale-scheduler-plist-crash-loops-silently.md`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { lastExitProblem, plistProblem, schedulerPlist } from "../../../../src/cli/commands/scheduler/launchd.js";

const plist = schedulerPlist({ label: "com.beebox.scheduler", bbxPath: "/usr/local/bin/bbx", pathEnv: "/usr/bin:/bin", log: "/tmp/s.log" });

void test("status names an installed command that install would not write", async (t) => {
  t.check(plistProblem(plist, "/usr/local/bin/bbx"), null);

  const old = plist.replace("    <string>engine</string>\n", "");
  t.check(plistProblem(old, "/usr/local/bin/bbx"), "The installed plist runs `/usr/local/bin/bbx scheduler start`, and this bbx would install `/usr/local/bin/bbx engine scheduler start`. Run `bbx engine scheduler install`, then unload and load it.");
});

// `launchctl list <label>` prints the last wait status; a daemon that never
// exited, or was stopped cleanly, has 0.
void test("status reports a daemon whose last exit failed", async (t) => {
  t.check(lastExitProblem('{\n\t"LastExitStatus" = 256;\n\t"Label" = "com.beebox.scheduler";\n};'), "The daemon's last exit status was 256");
  t.check(lastExitProblem('{\n\t"LastExitStatus" = 0;\n\t"PID" = 812;\n};'), null);
});
