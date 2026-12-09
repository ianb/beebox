// poseRig and blendPose: forward kinematics over a parent tree, and blending poses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blendPose, poseRig, type RigMatrix, type RigPiece } from "../../src/core/rig.js";
import type { Vec2 } from "../../src/core/paint.js";

/** The posed matrix of piece `id`. */
const of = (posed: readonly { piece: RigPiece; matrix: RigMatrix }[], id: string): RigMatrix => {
  const hit = posed.find((x) => x.piece.id === id);
  assert.ok(hit !== undefined, id);
  return hit.matrix;
};
const apply = (m: RigMatrix, p: Vec2): Vec2 => {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
};
const near = (...args: [a: Vec2, b: Vec2, what: string]): void => {
  const [a, b, what] = args;
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9, `${what}: ${a} vs ${b}`);
};
// an arm: the upper arm hangs from the shoulder at (0, 0), the forearm from the elbow at (0, 10)
const ARM: RigPiece[] = [
  { id: "fore", parent: "upper", pivot: [0, 10] },
  { id: "body", parent: null, pivot: [0, -20] },
  { id: "upper", parent: "body", pivot: [0, 0] },
];

test("an empty pose leaves every piece where it is", () => {
  const m = poseRig(ARM, {});
  for (const id of ["body", "upper", "fore"]) near(apply(of(m, id), [3, 7]), [3, 7], id);
  assert.deepEqual(m.map((x) => x.piece.id), ["fore", "body", "upper"], "in the rig's order");
});

test("a child turns with its parent, about its own pivot", () => {
  const q = Math.PI / 2;
  const m = poseRig(ARM, { angles: { upper: q, fore: q }, offset: [100, 0] });
  // the upper arm turns a quarter clockwise about the shoulder: the elbow (0, 10) swings to (-10, 0)
  near(apply(of(m, "upper"), [0, 10]), [90, 0], "elbow");
  // the hand (0, 20) turns with the elbow and then a quarter more: it ends at (-10, -10), plus the offset
  near(apply(of(m, "fore"), [0, 20]), [90, -10], "hand");
  near(apply(of(m, "body"), [5, 5]), [105, 5], "the body only moves");
});

test("a root turned in place carries everything about its own pivot", () => {
  const m = poseRig(ARM, { angles: { body: Math.PI } });
  near(apply(of(m, "fore"), [0, 20]), [0, -60], "half a turn about (0, -20)");
});

test("a broken rig is refused", () => {
  assert.throws(() => poseRig([{ id: "a", parent: "b", pivot: [0, 0] }, { id: "b", parent: "a", pivot: [0, 0] }], {}), /exactly one piece with parent null/u);
  assert.throws(() => poseRig([{ id: "r", parent: null, pivot: [0, 0] }, { id: "a", parent: "nope", pivot: [0, 0] }], {}), /"nope" that is not in the rig/u);
  assert.throws(() => poseRig([{ id: "r", parent: null, pivot: [0, 0] }, { id: "a", parent: "b", pivot: [0, 0] }, { id: "b", parent: "a", pivot: [0, 0] }], {}), /cycle/u);
});

test("blending goes the shorter way round", () => {
  const mid = blendPose({ angles: { a: 3, b: 0 }, offset: [0, 0] }, { angles: { a: -3, c: 1 }, offset: [10, 20] }, 0.5);
  assert.ok(Math.abs(Math.abs(mid.angles?.a ?? 0) - Math.PI) < 1e-9, "3 and -3 meet at π, not 0");
  assert.equal(mid.angles?.b, 0);
  assert.equal(mid.angles?.c, 0.5);
  assert.deepEqual(mid.offset, [5, 10]);
});

test("a piece named like an object property still gets its angle, or none", () => {
  const rig: RigPiece[] = [{ id: "constructor", parent: null, pivot: [0, 0] }, { id: "toString", parent: "constructor", pivot: [10, 0] }];
  for (const { matrix } of poseRig(rig, { angles: {} })) for (const v of matrix) assert.ok(Number.isFinite(v));
  const mid = blendPose({ angles: { toString: 1 } }, { angles: {} }, 0.5);
  assert.equal(mid.angles?.toString, 0.5);
  assert.equal(Object.hasOwn(mid.angles ?? {}, "constructor"), false);
});
