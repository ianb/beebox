// A tour that ends before its first checkpoint has written nothing, so its
// artifacts folder does not exist. The summary must still be written: its
// findings are the only account of why the tour ended.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeSummary } from "./tour-lib/summary.js";

void test("a tour with no checkpoint still writes its findings", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "tour-summary-"));
  t.teardown(() => rm(root, { recursive: true, force: true }));
  const result = await writeSummary({
    tour: { name: "demo", description: "A demo tour.", fn: async () => {} },
    startedAt: "2026-01-01T00:00:00.000Z",
    durationMs: 1000,
    artifactsDir: join(root, "demo", "run-1"),
    checkpoints: [],
    findings: [{ severity: "fail", checkpoint: "(tour)", viewport: "mobile", message: "heading not found" }],
  });
  const lines = (await readFile(result.summaryPath, "utf8")).split("\n");
  t.check(lines.filter((line) => line.startsWith("- ❌")), ["- ❌ **(tour)** [mobile] — heading not found"]);
});
