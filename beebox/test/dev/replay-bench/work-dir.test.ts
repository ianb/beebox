// The bench runs agents with every permission, so it works only in boxes it
// made (plan:fast-cheap-box, failure mode "Bench run edits a real box").

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "tap";
import { assertBenchBox, claimBoxPath, makeWorkDir, removeWorkDir } from "../../../src/dev/replay-bench/work-dir.js";

void test("a box the bench did not make is refused, even beside one it made", async (t) => {
  const workDir = await makeWorkDir();
  t.teardown(() => removeWorkDir(workDir));
  const made = await claimBoxPath(workDir, "one");
  await mkdir(made);
  await assertBenchBox(made);
  // The same name in the same place, with no marker.
  const other = join(workDir, "two", "hearth");
  await mkdir(other, { recursive: true });
  await t.checkThrows(() => assertBenchBox(other), "NotABenchBoxError");
});
