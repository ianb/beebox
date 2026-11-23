// nextClicks: a series of presses by simulation frames and the ends of each press.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_CLICKS, nextClicks } from "../../src/core/clicks.js";
import type { ClickState, PressInput } from "../../src/core/clicks.js";

type Step = Partial<PressInput> & { readonly frame: number };

/** The counts of the presses in `steps`; each press is released where it went down unless `upAt` moves it. */
function counts(steps: readonly (Step & { readonly upAt?: readonly [number, number] })[]): number[] {
  let state: ClickState = NO_CLICKS;
  const out: number[] = [];
  for (const s of steps) {
    const down: PressInput = { type: "mousedown", x: 10, y: 10, button: "left", pointerType: "mouse", ...s };
    const pressed = nextClicks(state, down);
    const [ux, uy] = s.upAt ?? [down.x, down.y];
    const released = nextClicks(pressed.state, { ...down, type: "mouseup", frame: s.frame + 2, x: ux, y: uy });
    assert.equal(released.clicks, pressed.clicks, "a release carries its press's count");
    state = released.state;
    out.push(pressed.clicks);
  }
  return out;
}

test("presses within 30 frames and 6 px make a series", () => {
  assert.deepEqual(counts([{ frame: 0 }, { frame: 20 }, { frame: 40 }]), [1, 2, 3]);
  assert.deepEqual(counts([{ frame: 0 }, { frame: 31 }]), [1, 1]);
  assert.deepEqual(counts([{ frame: 0 }, { frame: 10, x: 17 }]), [1, 1], "7 px away");
});

test("a drag ends a series; a drag out and back to its start is a click", () => {
  assert.deepEqual(counts([{ frame: 0, upAt: [30, 10] }, { frame: 10 }]), [1, 1]);
  let state = nextClicks(NO_CLICKS, { type: "mousedown", frame: 0, x: 10, y: 10, button: "left", pointerType: "mouse" }).state;
  // Moves do not reach nextClicks: only the release point counts.
  state = nextClicks(state, { type: "mouseup", frame: 8, x: 10, y: 10, button: "left", pointerType: "mouse" }).state;
  assert.equal(nextClicks(state, { type: "mousedown", frame: 12, x: 10, y: 10, button: "left", pointerType: "mouse" }).clicks, 2);
});

test("another button or pointer type starts a new series", () => {
  assert.deepEqual(counts([{ frame: 0 }, { frame: 10, button: "right" }]), [1, 1]);
  assert.deepEqual(counts([{ frame: 0 }, { frame: 10, pointerType: "touch" }]), [1, 1]);
});

test("a stray release after a drag does not turn the drag into a click", () => {
  const input = (...[type, frame, x]: ["mousedown" | "mouseup", number, number]): PressInput => ({ type, frame, x, y: 0, button: "left", pointerType: "mouse" });
  let state = NO_CLICKS;
  for (const step of [input("mousedown", 1, 0), input("mouseup", 2, 20), input("mouseup", 3, 0)]) {
    const next = nextClicks(state, step);
    state = next.state;
    if (step.frame === 3) assert.equal(next.clicks, 1);
  }
  assert.equal(nextClicks(state, input("mousedown", 4, 0)).clicks, 1);
});

test("a press still down does not continue a series; a release with no press is one click", () => {
  const down = nextClicks(NO_CLICKS, { type: "mousedown", frame: 0, x: 10, y: 10, button: "left", pointerType: "mouse" });
  assert.equal(nextClicks(down.state, { type: "mousedown", frame: 5, x: 10, y: 10, button: "left", pointerType: "mouse" }).clicks, 1);
  assert.equal(nextClicks(NO_CLICKS, { type: "mouseup", frame: 5, x: 10, y: 10, button: "left", pointerType: "mouse" }).clicks, 1);
});
