import assert from "node:assert/strict";
import { test } from "node:test";
import { pointerDetails } from "../../src/core/clicks.js";

test("pointer details give defaults and no implicit clock", () => {
  const base = { shift: false, alt: false, ctrl: false, meta: false, pointerType: "mouse" };
  assert.deepEqual(pointerDetails({ type: "mousemove" }), base);
  assert.deepEqual(pointerDetails({ type: "mousedown" }), { ...base, button: "left" });
  assert.deepEqual(pointerDetails({ type: "mouseup", button: "right", shift: true }), { ...base, button: "right", shift: true });
});
