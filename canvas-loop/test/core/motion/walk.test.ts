import assert from "node:assert/strict";
import { test } from "node:test";
import { arrival, walk, walkAt } from "../../../src/core/motion/walk.js";

test("a walk times its legs from distance and speed, waits at stops, and slows where a stop says", () => {
  const w = walk(
    Object.freeze([{ at: [0, 0], wait: 1 }, { at: [100, 0], wait: 2 }, { at: [100, 50], speed: 25 }] as const),
    { start: 10, speed: 50 },
  );
  assert.deepEqual(w.arrive, [10, 13, 17]);
  assert.deepEqual(w.leave, [11, 15, 17]);
  assert.deepEqual(w.distance, [0, 100, 150]);
  assert.deepEqual([arrival(w, 1).start, arrival(w, 1).end], [13, 15]);
  assert.deepEqual([w.span.start, w.span.end], [10, 17]);
});

test("a walker is at the first stop before, moves between, stands at stops facing the way it came, and stays at the end", () => {
  const w = walk([{ at: [0, 0] }, { at: [0, 100], wait: 1 }, { at: [100, 100] }], { start: 0, speed: 100 });
  const before = walkAt(w, -5);
  assert.deepEqual(before.p, [0, 0]);
  assert.equal(before.moving, false);
  assert.equal(before.heading, Math.PI / 2, "before it starts it faces its first leg");
  const mid = walkAt(w, 0.5);
  assert.deepEqual(mid.p, [0, 50]);
  assert.equal(mid.moving, true);
  assert.equal(mid.speed, 100);
  assert.equal(mid.distance, 50);
  const waiting = walkAt(w, 1.5);
  assert.deepEqual(waiting.p, [0, 100]);
  assert.equal(waiting.moving, false);
  assert.equal(waiting.heading, Math.PI / 2, "it keeps facing the way it arrived");
  assert.equal(waiting.distance, 100, "distance does not grow while standing");
  const end = walkAt(w, 99);
  assert.deepEqual(end.p, [100, 100]);
  assert.equal(end.heading, 0);
});

test("repeated stops take no time and keep the heading; an empty walk is an error", () => {
  const w = walk([{ at: [0, 0] }, { at: [10, 0] }, { at: [10, 0], wait: 1 }, { at: [20, 0] }], { start: 0, speed: 10 });
  assert.deepEqual(w.arrive, [0, 1, 1, 3]);
  assert.equal(walkAt(w, 1.5).heading, 0);
  assert.throws(() => walk([], { start: 0, speed: 1 }), /at least one stop/);
  assert.throws(() => walk([{ at: [0, 0] }, { at: [1, 0] }], { start: 0, speed: 0 }), /positive speed/);
});

test("the walker is at a stop from the instant arrival says it arrived", () => {
  const w = walk([{ at: [0, 0], wait: 0.1 }, { at: [20, 0], wait: 1 }], { start: 0, speed: 100 });
  const t = 0.1 + 0.2; // 0.30000000000000004, while arrive is 0.30000000000000004 or 0.3 depending on the sum
  const stay = arrival(w, 1);
  for (const at of [t, 0.3, stay.start]) {
    const pose = walkAt(w, at);
    assert.equal(pose.stop, 1, `${at}`);
    assert.equal(pose.moving, false, `${at}`);
  }
});
