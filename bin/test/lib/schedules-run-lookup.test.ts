// # Finding a schedule run by its id alone
//
// Every schedule's run ids are `run-YYYYMMDD-HHMMSS`, so an id seen in an
// alert or a log names no schedule. Older runs are stored without the prefix;
// either form finds either. `schedulesWithRun` finds which schedules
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
  await writeLog("knip-sweep", "run-20261218-090000");

  t.check(
    {
      one: await schedulesWithRun(storeRoot, "20261207-082453"),
      two: await schedulesWithRun(storeRoot, "20261206-113326"),
      prefixed: await schedulesWithRun(storeRoot, "run-20261218-090000"),
      prefixedOld: await schedulesWithRun(storeRoot, "run-20261207-082453"),
      bareNew: await schedulesWithRun(storeRoot, "20261218-090000"),
      none: await schedulesWithRun(storeRoot, "20260101-000000"),
      noStore: await schedulesWithRun(join(dir, "absent"), "20261207-082453"),
    },
    {
      one: ["deferred-issues"],
      two: ["disk-hygiene", "full-suite"],
      prefixed: ["knip-sweep"],
      prefixedOld: ["deferred-issues"],
      bareNew: ["knip-sweep"],
      none: [],
      noStore: [],
    },
  );
});
