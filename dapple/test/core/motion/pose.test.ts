// Poses and timed moves between them: where a move starts and ends, how a move that cuts into another carries on, and
// that asking again for the pose a figure is already heading for changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mixPose, poseAt, poseTo, poseTrack, type PoseState } from "../../../src/core/motion/pose.js";

interface Lean { lean: number; squash: number }
const UP: Lean = { lean: 0, squash: 1 };
const BOW: Lean = { lean: 1, squash: 0.5 };
const held: PoseState<Lean> = { from: UP, move: { at: -Infinity, to: UP } };

test("a move holds its start pose until it starts and lands exactly on its target when it ends", () => {
  const s = poseTo(held, { at: 2, to: BOW, over: 1, ease: "out-back" });
  assert.deepEqual(poseAt(s, 1), UP);
  assert.deepEqual(poseAt(s, 2), UP);
  assert.deepEqual(poseAt(s, 3), BOW);
  assert.deepEqual(poseAt(s, 9), BOW);
  // a track's curve of its own that ends short of 1 still lands on the target
  const short = [{ at: 0, to: BOW, over: 1, ease: (u: number) => 0.9 * u }];
  assert.deepEqual(poseTrack(UP, short, 1), BOW);
  assert.ok(Math.abs(poseTrack(UP, short, 0.5).lean - 0.45) < 1e-12);
});

test("endpoints are exact: a step move has arrived at at + over, and progress 1 copies the target", () => {
  const s = poseTo(held, { at: 1, to: { lean: 0.1 }, over: 0.2, ease: "step" });
  assert.equal(poseAt(s, 1.2).lean, 0.1);
  assert.equal(mixPose({ lean: 1, squash: 1 }, { lean: 0.1 }, 1).lean, 0.1);
});

const X0 = { x: 0 };
test("a track applies an authored cut to the target already approached", () => {
  assert.deepEqual(poseTrack(X0, [{ at: 0, to: { x: 10 }, over: 10, ease: "linear" }, { at: 5, to: { x: 10 } }], 5), { x: 10 });
});

test("a timed move at -Infinity is already done", () => {
  assert.deepEqual(poseTrack(X0, [{ at: -Infinity, to: { x: 1 }, over: 2 }, { at: -Infinity, to: { x: 2 } }], 0), { x: 2 });
});

test("poseTo compares where moves end up, so a partial target to the same place keeps the move going", () => {
  const s = poseTo(held, { at: 0, to: { lean: 10, squash: 1 }, over: 10, ease: "linear" });
  assert.equal(poseTo(s, { at: 5, to: { lean: 10 }, over: 10, ease: "linear" }), s);
});

test("a value only the target names is refused, by name", () => {
  const base: Record<string, number> = { x: 0 };
  assert.throws(() => mixPose(base, { y: 1 }, 0.5), /"y"/);
});

test("a move that cuts into another starts from where the figure is, and the same target again changes nothing", () => {
  const out = poseTo(held, { at: 0, to: BOW, over: 1, ease: "linear" });
  const mid = poseAt(out, 0.4);
  const back = poseTo(out, { at: 0.4, to: UP, over: 1, ease: "linear" });
  assert.deepEqual(poseAt(back, 0.4), mid, "no jump at the cut");
  assert.equal(poseTo(back, { at: 0.7, to: { ...UP }, over: 3 }), back);
});

test("a track's values only in some moves hold between them, and mixPose leaves out what b leaves out", () => {
  const track = [{ at: 0, to: { lean: 1 }, over: 2, ease: "linear" as const }, { at: 4, to: { squash: 0.5 } }];
  assert.deepEqual(poseTrack(UP, track, 1), { lean: 0.5, squash: 1 });
  assert.deepEqual(poseTrack(UP, track, 4), { lean: 1, squash: 0.5 });
  assert.throws(() => poseTrack(UP, track.toReversed(), 1), /in order/);
  assert.deepEqual(mixPose(UP, { squash: 0 }, 0.25), { lean: 0, squash: 0.75 });
});
