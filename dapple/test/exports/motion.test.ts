import assert from "node:assert/strict";
import { test } from "node:test";
// Self-reference by the published subpath, as a sketch imports it: that this
// file typechecks and runs proves the "./motion" export resolves.
import * as color from "@ianb/dapple/color";
import * as creature from "@ianb/dapple/creature";
import * as geometry from "@ianb/dapple/geometry";
import * as motion from "@ianb/dapple/motion";
import * as pixel from "@ianb/dapple/pixel";
import * as random from "@ianb/dapple/random";
import * as regions from "@ianb/dapple/regions";
import * as body from "@ianb/dapple/body";
import * as movements from "@ianb/dapple/movements";
import * as performance from "@ianb/dapple/performance";

// The reviewed export list. Everything here is a pure function or a constant;
// a new export must be added here deliberately, after checking it keeps no
// state and needs no capability (docs/motion.md).
const REVIEWED = [
  "TICKS_PER_SECOND", "after", "arrival", "clamp", "cycle", "ease", "emit", "envelope", "fade", "hop", "hump", "jiggle", "lerp", "local", "mixPose", "mod",
  "poseAt", "poseTo", "poseTrack", "progress", "remap", "series", "smoothstep", "span", "spring", "springSettle", "springStep", "tween", "tweenPoint", "walk", "walkAt", "wave", "within", "zigzag",
];

test("each helper subpath exports exactly the reviewed pure helpers", () => {
  assert.deepEqual(Object.keys(motion).toSorted(), REVIEWED.toSorted());
  assert.deepEqual(Object.keys(random).toSorted(), ["hash", "noise1", "rng"]);
  assert.deepEqual(Object.keys(geometry).toSorted(), [
    "add", "angle", "arcPoint", "attachments", "blendPose", "box", "chainPanels", "coverChain", "coverRows", "cross", "dist", "dot", "fabricPoint", "fitCurve", "inCircle", "inEllipse", "inPath", "inPolygon", "inRect", "inRoundRect", "length", "lerpPoint", "normalize",
    "onStroke", "polar", "poseRig", "project", "rectOverlap", "rectUnion", "reflect", "rigPoint", "ring", "rotate", "scale", "segmentIntersection", "sub", "traceGuide", "twoBone", "wobble",
  ]);
  assert.deepEqual(Object.keys(color).toSorted(), ["mix", "oklch", "shift", "toSrgb"]);
  assert.deepEqual(Object.keys(pixel).toSorted(), ["MAX_PALETTE", "WGSL_NOISE", "gray", "pixelPaths", "pixelPen", "pixelSurface", "printShader", "ramp", "rampShader", "snapShader"]);
  assert.deepEqual(Object.keys(creature).toSorted(), ["blink", "breath", "gait", "strike", "sway", "trail", "walkGait"]);
  assert.deepEqual(Object.keys(regions), ["regions"]);
  assert.deepEqual(Object.keys(body).toSorted(), ["blendBody", "composeBody", "floorPoint", "pinLimb", "projectBody", "projectInks", "projectPoint", "projectSilhouette", "reach"]);
  assert.deepEqual(Object.keys(movements).toSorted(), ["movement"]);
  assert.deepEqual(Object.keys(performance).toSorted(), ["advanceWalker", "landingFrame", "sampleCycle", "stridePhase", "walker", "walkingBody"]);
  assert.equal(motion.TICKS_PER_SECOND, 60);
});

test("helpers leave frozen inputs alone and give the same answer every time", () => {
  const stops = Object.freeze([Object.freeze({ at: Object.freeze([0, 0] as const) }), Object.freeze({ at: Object.freeze([30, 40] as const), wait: 1 })]);
  const w = motion.walk(stops, Object.freeze({ start: 0, speed: 10 }));
  const day = motion.series(0, Object.freeze([Object.freeze(["a", 1] as const), Object.freeze(["b", 2] as const)]));
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(motion.walkAt(w, 2.5).p, [15, 20]);
    assert.equal(motion.progress(2, day.b), 0.5);
    assert.equal(motion.spring(0.3), motion.spring(0.3));
  }
});
