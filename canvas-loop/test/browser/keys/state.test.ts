// Key engagement as a reducer: event sequences and what the figure shows and
// does after each (plan:canvas-loop-figure-keys).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cue, initialKeyState, nextKeyState, shownState, type KeyEffect, type KeyEvent, type KeyState } from "../../../src/browser/keys/state.js";

function run(start: KeyState, events: readonly KeyEvent[]): { state: KeyState; effects: KeyEffect[][] } {
  let state = start;
  const effects: KeyEffect[][] = [];
  for (const event of events) {
    const next = nextKeyState(state, event);
    state = next.state;
    effects.push(next.effects);
  }
  return { state, effects };
}

const press = initialKeyState({ all: false, engage: "press" });
const running: KeyEvent = { type: "running" };

test("a press focuses and engages; the cue says how to enter, then that keys are on", () => {
  const before = run(press, [running]);
  assert.equal(shownState(before.state), "wants");
  assert.equal(cue(before.state), "Click to use keys");
  const pressed = run(before.state, [{ type: "press" }]);
  assert.deepEqual(pressed.effects, [["focus"]]);
  const after = run(pressed.state, [{ type: "focus" }]);
  assert.equal(shownState(after.state), "engaged");
  assert.equal(cue(after.state), "Keys on");
});

test("nothing shows before the figure runs", () => {
  assert.equal(shownState(run(press, [{ type: "press" }, { type: "focus" }]).state), "none");
});

test("each way out releases held keys: blur, Esc, scrolling away", () => {
  const engaged = run(press, [running, { type: "focus" }]).state;
  assert.deepEqual(run(engaged, [{ type: "blur" }]).effects, [["releaseHeld"]]);
  const esc = run(engaged, [{ type: "escape" }]);
  assert.deepEqual(esc.effects, [["blur"]]);
  assert.deepEqual(run(esc.state, [{ type: "blur" }]).effects, [["releaseHeld"]]);
  const away = run(engaged, [{ type: "visible", fraction: 0.2 }]);
  assert.deepEqual(away.effects, [["releaseHeld", "blur"]]);
  assert.equal(shownState(away.state), "wants");
});

test("a figure focused by Tab while out of view scrolls into view, and engages once in view", () => {
  const off = run(press, [running, { type: "visible", fraction: 0 }]).state;
  const tabbed = run(off, [{ type: "focus" }]);
  assert.deepEqual(tabbed.effects, [["scrollIntoView"]]);
  assert.equal(shownState(tabbed.state), "wants");
  const shown = run(tabbed.state, [{ type: "visible", fraction: 1 }]);
  assert.deepEqual(shown.effects, [[]]);
  assert.equal(shownState(shown.state), "engaged");
});

test("a failure releases held keys, leaves the tab order and blurs; recovery returns to wants without focus", () => {
  const engaged = run(press, [running, { type: "focus" }]).state;
  const failed = run(engaged, [{ type: "stopped" }]);
  assert.deepEqual(failed.effects, [["releaseHeld", "noTabStop", "blur"]]);
  // A press while stopped neither focuses nor arms it.
  assert.deepEqual(run(failed.state, [{ type: "press" }]).effects, [[]]);
  assert.equal(shownState(failed.state), "none");
  const back = run(failed.state, [{ type: "blur" }, running]);
  assert.deepEqual(back.effects, [[], ["tabStop"]]);
  assert.equal(shownState(back.state), "wants");
});

test("switching window or tab releases held keys and keeps the state", () => {
  const engaged = run(press, [running, { type: "focus" }]).state;
  for (const type of ["windowBlur", "hidden"] as const) {
    const away = run(engaged, [{ type }]);
    assert.deepEqual(away.effects, [["releaseHeld"]]);
    assert.equal(shownState(away.state), "engaged");
  }
});

test("all keys: Tab focus shows Enter to start; Enter or a press arms; Esc disarms and keeps focus", () => {
  const all = initialKeyState({ all: true, engage: "press" });
  const tabbed = run(all, [running, { type: "focus" }]).state;
  assert.equal(shownState(tabbed), "wants");
  assert.equal(cue(tabbed), "Enter to start");
  const started = run(tabbed, [{ type: "enter" }]).state;
  assert.equal(shownState(started), "engaged");
  assert.equal(cue(started), "Esc to leave");
  const stopped = run(started, [{ type: "escape" }]);
  assert.deepEqual(stopped.effects, [["releaseHeld"]]);
  assert.equal(shownState(stopped.state), "wants");
  assert.equal(stopped.state.focused, true);
  assert.equal(shownState(run(all, [running, { type: "press" }, { type: "focus" }]).state), "engaged");
});

test("page start: once, after the first frame and a visibility report, only when in view", () => {
  const page = initialKeyState({ all: false, engage: "page" });
  const started = run(page, [running, { type: "visible", fraction: 1 }]);
  assert.deepEqual(started.effects, [["tabStop"], ["focusQuietly"]]);
  assert.equal(started.state.pageStart, "settled");
  const off = run(page, [{ type: "visible", fraction: 0.1 }, running]);
  assert.deepEqual(off.effects, [[], ["tabStop"]]);
  assert.equal(off.state.pageStart, "settled");
});

test("page start: cancelled by anything the person does first, and never for an all-keys figure", () => {
  const page = initialKeyState({ all: false, engage: "page" });
  assert.deepEqual(run(page, [{ type: "userActed" }, running, { type: "visible", fraction: 1 }]).effects, [[], ["tabStop"], []]);
  const all = initialKeyState({ all: true, engage: "page" });
  assert.deepEqual(run(all, [running, { type: "visible", fraction: 1 }]).effects, [["tabStop"], []]);
});
