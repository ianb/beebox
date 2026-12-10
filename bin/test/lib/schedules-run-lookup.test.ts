// # Finding a schedule run by its id alone
//
// Every schedule's run ids are `YYYYMMDD-HHMMSS` stamps, so an id seen in an
// alert or a log names no schedule. `schedulesWithRun` finds which schedules
// hold a run with that id; `bin/schedules logs <run id>` uses it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logPath } from "../../lib/schedules-store.js";
import { schedulesWithRun } from "../../lib/schedules-run-lookup.js";

void test("A run id is found in the schedule that ran it", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "run-lookup-"));
  t.teardown(() => rm(dir, { recursive: true, force: true }));
  const storeRoot = join(dir, "store");
  const writeLog = async (name: string, runId: string) => {
    const file = logPath(storeRoot, { name, runId });
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, "log\n");
  };
  await writeLog("deferred-issues", "20261207-082453");
  await writeLog("disk-hygiene", "20261206-113326");
  await writeLog("full-suite", "20261206-113326");

  t.check(
    {
      one: await schedulesWithRun(storeRoot, "20261207-082453"),
      two: await schedulesWithRun(storeRoot, "20261206-113326"),
      none: await schedulesWithRun(storeRoot, "20260101-000000"),
      noStore: await schedulesWithRun(join(dir, "absent"), "20261207-082453"),
    },
    {
      one: ["deferred-issues"],
      two: ["disk-hygiene", "full-suite"],
      none: [],
      noStore: [],
    },
  );
});
