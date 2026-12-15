import assert from "node:assert/strict";
import { test } from "node:test";
import { WallClock, type Grain } from "../../src/core/wall-clock.js";
import { clockOptions } from "../../src/headless/inputs-file.js";

test("civil boundaries include short and long days, skipped and repeated hours and partial offsets", () => {
  function check(grain: Grain, a: { instant: string; next: string; zone?: string }): void {
    const clock = new WallClock(grain, { instant: a.instant, zone: a.zone ?? "America/Chicago" });
    assert.equal(new Date(clock.next(Date.parse(a.instant))).toISOString(), a.next);
  }
  check("date", { instant: "2026-03-08T06:00Z", next: "2026-03-09T05:00:00.000Z" });
  check("date", { instant: "2026-11-01T05:00Z", next: "2026-11-02T06:00:00.000Z" });
  check("hour", { instant: "2026-11-01T06:58:59Z", next: "2026-11-01T08:00:00.000Z" });
  check("hour", { instant: "2026-03-08T07:59Z", next: "2026-03-08T08:00:00.000Z" });
  check("hour", { zone: "Asia/Kathmandu", instant: "2026-01-01T00:10Z", next: "2026-01-01T00:15:00.000Z" });
  check("second", { instant: "2026-01-01T01:00:00.123+01:00", next: "2026-01-01T00:00:01.000Z" });
});

test("a headless instant is unambiguous and cannot override a recording", () => {
  const empty = { today: undefined };
  for (const instant of ["2026-01-01", "2026-01-01T00:00", "2026-02-30T00:00:00Z"]) {
    assert.throws(() => clockOptions({ instant }, empty), /ISO instant/u);
  }
  assert.throws(() => clockOptions({ zone: "Moon" }, empty), /IANA/u);
  assert.throws(() => clockOptions({ date: "2026-01-01", zone: "UTC" }, empty), /cannot be combined/u);
  const clock = new WallClock("minute", { instant: "2026-01-01T00:05Z", zone: "America/Chicago" });
  assert.deepEqual(clock.initial.reading, { date: "2025-12-31", hour: 18, minute: 5 });
  assert.throws(() => clockOptions({ zone: "UTC" }, { ...empty, clock: clock.initial }), /override/u);
});
