import assert from "node:assert/strict";
import { test } from "node:test";
import { composeBody, pinLimb, type Point3 } from "@ianb/dapple/body";
import { movement } from "@ianb/dapple/movements";
import { sampleCycle, stridePhase } from "@ianb/dapple/performance";

const length = (a: Point3, b: Point3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const close = (x: number, y: number) => assert(Math.abs(x - y) < 1e-8);
test("material tracks are immutable and match both step landmarks", () => {
  for (const name of ["forward", "reverse", "weary"] as const) {
    const m = movement(name);
    for (const track of Object.values(m.cycle)) {
      assert.equal(track.length, 40);
      assert(Object.isFrozen(track) && track.every(Object.isFrozen));
    }
    close(stridePhase(m.seconds * m.split, m), m.support.r);
    close(stridePhase(-m.seconds, m), m.support.l);
    assert.deepEqual(sampleCycle(m.cycle, 0), sampleCycle(m.cycle, 1));
  }
});
test("proportions, regional transitions and a pinned foot preserve link lengths", () => {
  const a = sampleCycle(movement("forward").cycle, 0.15);
  const b = sampleCycle(movement("weary").cycle, 0.15);
  const p = composeBody(a, {
    pose: b,
    weight: 0,
    weights: { head: 1, arms: 0.5 },
    proportions: { arms: 1.5, legs: 1.2 },
  });
  close(length(p.head, p.face), length(b.head, b.face));
  close(length(p.neck, a.neck), 0);
  close(length(p.lWrist, p.lElbow), 0.75 * (length(a.lWrist, a.lElbow) + length(b.lWrist, b.lElbow)));
  const q = pinLimb(p, { limb: "leg", side: "l", target: a.lAnkle });
  close(length(q.lAnkle, a.lAnkle), 0);
  close(length(q.lAnkle, q.lKnee), 1.2 * length(a.lAnkle, a.lKnee));
  close(length(q.lAnkle, q.lToe), length(p.lAnkle, p.lToe));
  assert.deepEqual(q.rKnee, p.rKnee);
});
