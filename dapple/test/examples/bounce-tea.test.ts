// The bounce example rests: once the ball is on the floor, too slow to bounce
// or roll, `tick` returns the same model. A ball that still rolls keeps moving.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SeededRandom } from "../../src/core/prng.js";
import { TeaUtil } from "../../src/headless/tea-util.js";
import { update } from "../../src/examples/bounce/figure.js";
import type { Model } from "../../src/examples/bounce/figure.js";

const util = new TeaUtil({
  random: new SeededRandom(1),
  getParams: () => ({}),
  today: "2026-01-01",
  onHandled: () => {},
  log: () => {},
  warn: () => {},
  text: { width: () => 0, bounds: () => assert.fail("this test measures no text") },
});

/** `ticks` ticks from `model`, each tick's model. */
function simulate(model: Model, ticks: number): Model[] {
  const out: Model[] = [];
  let m = model;
  for (let tick = 0; tick < ticks; tick++) {
    m = update(m, { type: "tick", tick, t: tick / 60 }, util);
    out.push(m);
  }
  return out;
}

test("a ball that lands shallow and rolls keeps moving, then rests and returns the same model", () => {
  const thrown: Model = { ball: { x: 60, y: 200, vx: 3, vy: 1 }, mode: { type: "free" }, hover: false };
  const run = simulate(thrown, 400);
  const xs = run.map((m) => m.ball.x);
  // Still rolling a second after it lands.
  assert.ok((xs[80] ?? 0) - (xs[20] ?? 0) > 20, `rolled ${(xs[80] ?? 0) - (xs[20] ?? 0)} px`);
  const rest = run.findIndex((m, i) => i > 0 && m === run[i - 1]);
  assert.ok(rest > 0, "the ball comes to rest");
  const last = run.at(-1);
  assert.ok(last !== undefined && run.slice(rest).every((m) => m === last), "at rest, every tick returns the same model");
  assert.deepEqual([last.ball.vx, last.ball.vy], [0, 0]);
});
