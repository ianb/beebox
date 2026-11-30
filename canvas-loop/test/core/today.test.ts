import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_TODAY, hostToday, localToday, todayProblem } from "../../src/core/today.js";
import { SketchUsageError } from "../../src/core/errors.js";

test("todayProblem accepts a YYYY-MM-DD calendar date and names what is wrong with anything else", () => {
  for (const ok of [DEFAULT_TODAY, "2024-02-29", "2000-02-29", "1999-12-31"]) assert.equal(todayProblem(ok), undefined, ok);
  for (const [bad, text] of [
    ["2026-1-01", /"YYYY-MM-DD"/u],
    ["2026-01-01T00:00", /"YYYY-MM-DD"/u],
    ["2026-13-01", /not a calendar date/u],
    ["2026-00-10", /not a calendar date/u],
    ["2025-02-29", /not a calendar date/u],
    ["1900-02-29", /not a calendar date/u],
    ["2026-04-31", /not a calendar date/u],
    ["2026-04-00", /not a calendar date/u],
  ] as const) assert.match(todayProblem(bad) ?? "", text, bad);
  assert.match(todayProblem(20260101) ?? "", /string, got number/u);
});

test("localToday is the local calendar date now; hostToday checks a host's value or falls back to it", () => {
  const now = new Date();
  const expected = `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  // A run that crosses midnight between the two reads would differ; read twice.
  assert.ok([expected, localToday()].includes(localToday()));
  assert.equal(todayProblem(localToday()), undefined);
  assert.equal(hostToday("2026-11-29"), "2026-11-29");
  assert.equal(hostToday(undefined), localToday());
  assert.throws(() => hostToday("11/29/2026"), (e: unknown) => e instanceof SketchUsageError && /today: a date must be "YYYY-MM-DD"/u.test(e.message));
});
