import assert from "node:assert/strict";
import { test } from "node:test";
import { blendBody, floorPoint, projectBody, projectPoint, reach, type Point3 } from "@ianb/dapple/body";
import { advanceWalker, sampleCycle, walker, walkingBody, type Walker, type WalkCycle } from "@ianb/dapple/performance";
import { mapJoints } from "../../src/core/body.js";

const camera = { center: 500, focal: 600, eye: 3, horizon: 80 };
const cycle: WalkCycle = mapJoints(() => [[100, 1000, 0], [300, 1000, 100]]);
const distance = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const close = (a: number, b: number) => assert(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

test("camera round trips a tile and clamps destinations past the horizon", () => {
  const point = projectPoint(camera, [-2, 0, 10]);
  assert.deepEqual(floorPoint(camera, { point, near: 5, far: 20 }), { x: -2, z: 10 });
  assert.equal(floorPoint(camera, { point: [500, 60], near: 5, far: 20 }).z, 20);
});

test("bend guide selects elbow side and unreachable targets keep both lengths", () => {
  const start: Point3 = [0, 0, 0];
  for (const z of [0, 1, 3, 9]) {
    const { joint, end } = reach(start, { target: [0, 0, z], guide: [-1, 0, 0], lengths: [3, 2] });
    close(distance(start, joint), 3);
    close(distance(joint, end), 2);
    close(distance(start, end), Math.max(1, Math.min(5, z)));
    if (z === 3) assert(joint[0] < 0);
  }
  const folded = reach(start, { target: start, guide: start, lengths: [2, 2] });
  close(distance(folded.joint, start), 2);
});

test("cycle wraps through zero and a wrist layer leaves other joints alone", () => {
  const base = Object.freeze(sampleCycle(cycle, -0.25));
  assert.deepEqual(base.root, [0.2, 1, 0.05]);
  assert.deepEqual(base, sampleCycle(cycle, 1.75));
  const pose = blendBody(base, { pose: { lWrist: [0, 0, 0] }, weight: 0.5 });
  assert.deepEqual(pose.lWrist, [0.1, 0.5, 0.025]);
  assert.equal(pose.rWrist, base.rWrist);
  assert.throws(() => sampleCycle({ ...cycle, neck: [] }, 0), /Empty walk track: neck/u);
});

test("opposite profiles swap front limbs and hold a planted foot", () => {
  for (const sign of [-1, 1]) {
    let state = walker({ x: 0, z: 6, yaw: sign * Math.PI / 2 });
    const pose = walkingBody(state, { forward: cycle, reverse: cycle, time: 0 });
    const view = projectBody(pose, { camera, ground: [0, 0, 6] });
    assert.equal(view.nearArm, sign < 0 ? "l" : "r");
    assert.equal(view.nearLeg, view.nearArm);
    assert.equal(view.scale, 100);
    let checks = 0;
    for (let i = 0; i < 150; i++) {
      const prev = Object.freeze(state.feet.l);
      state = advanceWalker(Object.freeze(state), { drive: 1, steer: 0, dt: 1 / 60 });
      if (i > 60 && state.phase > 0.05 && state.phase < 0.45) {
        assert.deepEqual(state.feet.l, prev);
        checks++;
      }
    }
    assert(checks > 20);
    assert(sign * state.x > 2);
  }
});

test("tap steers to a stop, manual reverse cancels the destination", () => {
  const target = { x: -2, z: 9 };
  let state: Walker = { ...walker({ x: 1, z: 6, yaw: 2 }), target };
  const manual = advanceWalker(state, { drive: -1, steer: 0, dt: 1 / 60 });
  assert.equal(manual.target, null);
  assert(manual.speed < 0);
  for (let i = 0; i < 700; i++) state = advanceWalker(state, { drive: 0, steer: 0, dt: 1 / 60 });
  assert.equal(state.target, null);
  assert(Math.hypot(state.x - target.x, state.z - target.z) < 0.1);
});

test("steering around either corner holds the supporting ankle without a swing jump", () => {
  for (const drive of [-1, 1]) for (const steer of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
    let state = walker({ x: 0, z: 0, yaw: 0 });
    let origin = state.feet.l;
    for (let i = 0; i < 500; i++) {
      const old = state;
      state = advanceWalker(state, { drive, steer, dt: 1 / 60 });
      if (i < 60) continue;
      const left = state.phase < 0.5;
      const ankle = left ? state.feet.l : state.feet.r;
      if (i === 60 || left !== (old.phase < 0.5)) origin = ankle;
      assert(Math.hypot(ankle.x - origin.x, ankle.z - origin.z) < 0.001);
      for (const k of ["l", "r"] as const) {
        const a = state.feet[k], b = old.feet[k];
        assert(Math.hypot(a.x - b.x, a.z - b.z) < 0.065);
      }
    }
  }
});
