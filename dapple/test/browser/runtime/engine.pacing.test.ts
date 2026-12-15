// Frame pacing: on a 60 Hz display whose frame timestamps wander by a
// millisecond or two, every animation frame runs one tick and draws once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import { frameTime } from "../../../src/browser/runtime/frame-clock.js";
import type { PlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg } from "../../../src/core/tea.js";
import type { TextMeasure } from "../../../src/core/text/measure.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { rafState } from "../../fake-dom.js";

const EMPTY: Scene = { width: 10, height: 10, children: [] };
const textMeasure: TextMeasure = { width: () => 0, bounds: (_content, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) };
const module: PlaygroundModule = {
  accepts: { time: "always", keys: ["a"] },
  size: { width: 10, height: 10 },
  init: () => 0,
  update: (model: unknown, msg: Msg) => (msg.type === "tick" ? msg.tick + 1 : model),
  draw: () => null,
};

/** How many times `draw` ran for each animation frame, given the frames' intervals, and the ticks run in all. */
function run(intervals: readonly number[]): { draws: number[]; ticks: number } {
  let draws = 0;
  let ticks = 0;
  const runtime = new Runtime({
    module: { ...module, update: (model: unknown, msg: Msg) => (msg.type === "tick" ? ((ticks += 1), msg.tick + 1) : model) },
    surface: () => ({ textMeasure, forgetTextWidths: () => {}, draw: () => { draws += 1; return { placements: new Map(), scene: EMPTY }; }, recordScene: () => EMPTY }),
    seed: 1,
    onCompletedTicks: () => {},
    onLog: () => {},
  });
  runtime.start();
  const out: number[] = [];
  for (const dt of [16.7, ...intervals]) {
    rafState.now += dt;
    const before = draws;
    for (const [id, cb] of [...rafState.pending.entries()]) {
      rafState.pending.delete(id);
      cb(rafState.now);
    }
    out.push(draws - before);
  }
  runtime.stop();
  return { draws: out.slice(1), ticks };
}

test("a 60 Hz frame whose timestamp wanders still runs one tick and one draw", () => {
  // Measured in Chrome: pairs of 15.2 and 18.2 ms among 16.7 ms frames.
  const jitter = Array.from({ length: 120 }, (_, i) => (i % 7 === 3 ? 15.1 : i % 7 === 4 ? 18.2 : 16.67));
  const { draws } = run(jitter);
  assert.deepEqual(draws.filter((n) => n !== 1), [], `frames with no draw or a double tick: ${draws.join("")}`);
});

test("frame time snaps only near a whole number of ticks", () => {
  const tick = 1000 / 60;
  assert.equal(frameTime(15.2), tick);
  assert.equal(frameTime(18.4), tick);
  assert.equal(frameTime(33), 2 * tick, "a missed frame is two ticks");
  assert.equal(frameTime(8.33), 8.33, "120 Hz keeps its time");
  assert.equal(frameTime(6.94), 6.94, "144 Hz keeps its time");
  assert.equal(frameTime(25), 25);
});

test("a display a little slower than 60 Hz still runs 60 ticks a second", () => {
  // 55 Hz: every interval is within the snap of one tick, so snapping alone would run 55 ticks a second.
  const { ticks } = run(Array.from({ length: 550 }, () => 1000 / 55));
  assert.ok(Math.abs(ticks - 600) <= 2, `10 s at 55 Hz ran ${ticks} ticks`);
  const exact = run(Array.from({ length: 600 }, () => 1000 / 60));
  assert.ok(Math.abs(exact.ticks - 600) <= 1, `10 s at 60 Hz ran ${exact.ticks} ticks`);
});

test("a batch reports completed ticks while draw logs and inputs use zero-based tick numbers", () => {
  const drawn: unknown[] = [];
  const logs: number[] = [];
  const completed: number[] = [];
  const inputs: number[] = [];
  const runtime = new Runtime({
    module,
    seed: 1,
    onCompletedTicks: (count) => completed.push(count),
    onEvent: (entry) => inputs.push(entry.tick),
    onLog: (entry) => logs.push(entry.tick),
    surface: (log, tick) => ({
      textMeasure,
      forgetTextWidths: () => {},
      draw: (model) => {
        drawn.push(model);
        if (model !== 0) log(["draw"], { tick: tick() });
        return { placements: new Map(), scene: EMPTY };
      },
      recordScene: () => EMPTY,
    }),
  });
  assert.deepEqual(drawn, [0], "the starting image precedes tick 0");
  runtime.start();
  runtime.key({ type: "keydown", key: "a" });
  for (const dt of [16, 34, 17]) {
    rafState.now += dt;
    for (const [id, cb] of [...rafState.pending.entries()]) {
      rafState.pending.delete(id);
      cb(rafState.now);
    }
  }
  runtime.stop();
  assert.deepEqual(drawn, [0, 2, 3]);
  assert.deepEqual(inputs, [0]);
  assert.deepEqual(logs, [1, 2]);
  assert.deepEqual(completed, [2, 3]);
  runtime.restart(1);
  assert.equal(completed.at(-1), 0);
});
