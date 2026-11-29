// # bbx figure run-one: the error line for a run that threw
//
// No GPU adapter is the host's problem, not the sketch's: the box-figures plan
// (C2) has the text say so, so the agent asks the boxholder instead of
// rewriting a sketch that is fine. Every other error keeps its own message.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { NoGpuAdapterError } from "@ianbicking/canvas-loop/headless";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { INTERNAL_REFUSAL, runFigureOne, runErrorText } from "../../../../src/cli/commands/figure/run-one.js";

void test("No GPU adapter names possible causes and says to ask the boxholder; other errors keep their message", (t) => {
  t.check(
    runErrorText(new NoGpuAdapterError({ transcriptPath: "/box/_tmp/figure-run/Dot/out/transcript.md" })),
    "no GPU adapter: Dawn found no GPU it can use here. Possible causes: no Vulkan driver is installed (on Linux, Mesa's mesa-vulkan-drivers), the driver does not load inside the box's sandbox, or the driver rejects this machine. Ask the boxholder; rewriting the sketch will not help.",
  );
  t.check(runErrorText(new Error("initial param \"sped\": the sketch declares no such param")), "initial param \"sped\": the sketch declares no such param");
  t.end();
});

void test("A job file without the parent's token is refused", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-run-one-"));
  t.teardown(() => fs.rm(dir, { recursive: true, force: true }));
  const jobFile = path.join(dir, "job.json");
  await fs.writeFile(jobFile, JSON.stringify({ compiled: path.join(dir, "entry.mjs"), outDir: path.join(dir, "out"), token: "forged" }));
  const out = t.capture(process.stdout, "write");
  await runFigureOne(jobFile);
  const lines = out.args().map(([chunk]) => String(chunk));
  out.restore();
  t.check(lines, [`${JSON.stringify({ errors: [INTERNAL_REFUSAL] })}\n`]);
  t.check(INTERNAL_REFUSAL, "`run-one` is internal: run `bbx figure run <card>`");
});
