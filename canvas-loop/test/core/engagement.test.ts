// Transcript lines for scripted input (plan:canvas-loop-layout-text-hits.subplan,
// chunk B2): a mouse line names what it landed on, and repeated "(unhandled)"
// lines fold per type and target path, so a named click the sketch ignored
// still shows after a miss in empty space.
import assert from "node:assert/strict";
import { test } from "node:test";
import { UnhandledFold, describeInput } from "../../src/core/engagement.js";

const down = (targets: readonly string[]) => ({ type: "pointer" as const, phase: "down" as const, x: 297, y: 288, target: targets[0], targets });

test("describeInput: a mouse line says on X, and on X in Y when nested; nothing when no name is under it", () => {
  assert.equal(describeInput(down([])), "pointer down (297,288)");
  assert.equal(describeInput(down(["pan-left"])), "pointer down (297,288) on pan-left");
  assert.equal(describeInput(down(["weight-2", "pan-left"])), "pointer down (297,288) on weight-2 in pan-left");
  assert.equal(describeInput({ type: "key", phase: "down", key: "ArrowUp" }), "key down ArrowUp");
});

test("UnhandledFold: a named unhandled click shows after a miss in empty space; repeats of each path fold", () => {
  const fold = new UnhandledFold();
  const shown = [down([]), down([]), down(["pan-left"]), down(["pan-left"]), down(["weight-2", "pan-left"])].map((m) => fold.show(m, "(unhandled)"));
  assert.deepEqual(shown, [true, false, true, false, true]);
  assert.equal(fold.show(down([]), "add-weight"), true, "a handled line always shows");
  assert.deepEqual(fold.summary(), ["pointer down: 1 more unhandled (not listed)", "pointer down on pan-left: 1 more unhandled (not listed)"]);
});

test("UnhandledFold: two target paths that print alike still each show once", () => {
  const fold = new UnhandledFold();
  assert.deepEqual([down(["a in b"]), down(["a", "b"])].map((m) => fold.show(m, "(unhandled)")), [true, true]);
});

test("describeInput: details that differ from the defaults come before the target; a default press reads as before", () => {
  const plain = { ...down(["knob"]), shift: false, alt: false, ctrl: false, meta: false, pointerType: "mouse", button: "left", clicks: 1 } as const;
  assert.equal(describeInput(plain), "pointer down (297,288) on knob");
  assert.equal(describeInput({ ...plain, shift: true, button: "right", clicks: 2 }), "pointer down (297,288) shift right ×2 on knob");
  assert.equal(describeInput({ ...plain, phase: "up", pointerType: "pen", clicks: 3 }), "pointer up (297,288) pen ×3 on knob");
});

test("UnhandledFold keys on type and target only: a shift-right press after a plain one on the same target is counted, not shown", () => {
  const fold = new UnhandledFold();
  const plain = { ...down(["knob"]), shift: false, button: "left", clicks: 1 } as const;
  assert.deepEqual([plain, { ...plain, shift: true, button: "right" } as const].map((m) => fold.show(m, "(unhandled)")), [true, false]);
  assert.deepEqual(fold.summary(), ["pointer down on knob: 1 more unhandled (not listed)"]);
});

test("describeInput: gestures show their amounts to three decimals, never a real movement as none", () => {
  const at = { x: 4, y: 5, target: "park", targets: ["park"] };
  assert.equal(describeInput({ type: "wheel", ...at, dx: 0, dy: 33.33333 }), "wheel (4,5) dy 33.333 on park");
  assert.equal(describeInput({ type: "wheel", ...at, dx: 0.0004, dy: 0 }), "wheel (4,5) dx 0.0004 on park");
  assert.equal(describeInput({ type: "pinch", ...at, scale: 1.0004 }), "pinch (4,5) ×1.0004 on park");
  assert.equal(describeInput({ type: "pinch", ...at, scale: 1.25 }), "pinch (4,5) ×1.25 on park");
});
