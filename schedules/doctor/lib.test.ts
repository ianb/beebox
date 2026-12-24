import assert from "node:assert/strict";
import { test } from "node:test";
import { conditionOf, DoctorReportError, parseReport } from "./lib.js";

test("failed checks are reported with their remedy, except the scheduler's own", () => {
  const stdout = JSON.stringify({
    ok: false,
    checks: [
      { name: "pnpm", ok: true, detail: "10.26.2", remedy: null },
      { name: "Production disk", ok: false, detail: "2.0 GiB free", remedy: "free disk space" },
      { name: "Schedules tick", ok: false, detail: "last tick 61 min ago", remedy: "reinstall" },
    ],
  });
  assert.deepEqual(parseReport({ stdout, stderr: "" }), [{ name: "Production disk", detail: "2.0 GiB free", remedy: "free disk space" }]);
});

test("a doctor that crashed is an error, never a pass", () => {
  assert.throws(() => parseReport({ stdout: "", stderr: "TypeError: boom" }), DoctorReportError);
  assert.throws(() => parseReport({ stdout: '{"ok":true,"checks":[]}', stderr: "" }), DoctorReportError);
});

test("a check name becomes a condition slug", () => {
  assert.equal(conditionOf("TypeScript 7 + 6.0"), "typescript-7-6-0");
  assert.equal(conditionOf("Production disk"), "production-disk");
});
