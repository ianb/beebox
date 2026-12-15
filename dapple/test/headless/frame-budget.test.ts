import assert from "node:assert/strict";
import { test } from "node:test";
import { Schedule } from "../../src/core/wake.js";
import { TickTimer } from "../../src/headless/recorder/timing.js";

test("frame budgets apply to continuous delivery, never a town-map input or isolated alarm", () => {
  for (const time of ["none", "always", "request"] as const) {
    const schedule = new Schedule({ time }, undefined);
    const actual = [0, 1, 2, 12, 13, 14, 15].map(tick => {
      schedule.delivered(tick, time === "always" || (time === "request" && tick !== 13));
      return schedule.budgeted;
    });
    assert.deepEqual(actual, time === "request" ? [false, true, true, false, false, false, true] : actual.map(() => time === "always"));
  }
  const timer = new TickTimer();
  timer.draw(13, () => null);
  assert.match(timer.report(true), /ms \(input 13\)/u);
});

test("two input responses separated by rest get no frame budget even at adjacent positions", () => {
  const schedule = new Schedule({ time: "request" }, m => m ? "next" : "never");
  schedule.delivered(0, true);
  schedule.refresh({ model: false, params: {} }, 1);
  schedule.refresh({ model: true, params: {} }, 1);
  schedule.delivered(1, true);
  assert.equal(schedule.budgeted, false);
  schedule.delivered(2, true);
  assert.equal(schedule.budgeted, true);
});
