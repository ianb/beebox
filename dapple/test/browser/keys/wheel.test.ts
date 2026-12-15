// Wheel and pinch on a figure (plan:dapple-wheel-and-pinch, C1 and C2):
// the pure classifier, and on a real attach (fake DOM) which wheel events the
// figure claims, per declaration and engagement, and what it records. Focus
// is not real here: a test fires "focus" itself where the browser would.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachFigure } from "@ianb/dapple/browser";
import type { GesturesDecl, KeysDecl } from "@ianb/dapple";
import { asPlaygroundModule } from "../../../src/browser/sketch-types.js";
import { LINE_PX, wheelGesture } from "../../../src/browser/keys/wheel.js";
import { cue, initialKeyState, nextKeyState, shownState } from "../../../src/browser/keys/state.js";
import { FakeElement, asHTMLCanvas, fakeGpu, runFrames } from "../../fake-dom.js";

test("wheelGesture: pixel, line and page modes; Ctrl is a pinch whatever the mode; canvas pixels by the shown scale", () => {
  const view = { cssHeight: 200, scaleX: 2, scaleY: 0.5 };
  assert.deepEqual(wheelGesture({ deltaX: 3, deltaY: 10, deltaMode: 0, ctrlKey: false }, view), { kind: "scroll", dx: 6, dy: 5 });
  assert.deepEqual(wheelGesture({ deltaX: 0, deltaY: 2, deltaMode: 1, ctrlKey: false }, view), { kind: "scroll", dx: 0, dy: 2 * LINE_PX * 0.5 });
  assert.deepEqual(wheelGesture({ deltaX: 0, deltaY: 1, deltaMode: 2, ctrlKey: false }, view), { kind: "scroll", dx: 0, dy: 100 });
  assert.deepEqual(wheelGesture({ deltaX: 0, deltaY: -50, deltaMode: 0, ctrlKey: true }, view), { kind: "pinch", scale: 2 });
  assert.deepEqual(wheelGesture({ deltaX: 0, deltaY: 2, deltaMode: 1, ctrlKey: true }, view), { kind: "pinch", scale: 2 ** -1 });
});

// Firefox reports a line-mode wheel in pixels, as pixel mode, when a delta is read before deltaMode.
test("wheelGesture reads deltaMode before either delta", () => {
  const reads: string[] = [];
  const e = {
    get deltaMode() { reads.push("mode"); return 1; },
    get deltaX() { reads.push("x"); return 0; },
    get deltaY() { reads.push("y"); return 1; },
    ctrlKey: false,
  };
  assert.deepEqual(wheelGesture(e, { cssHeight: 100, scaleX: 1, scaleY: 1 }), { kind: "scroll", dx: 0, dy: LINE_PX });
  assert.equal(reads[0], "mode");
});

test("cue words per engaging input; Tap on a coarse pointer; leave blurs", () => {
  const words = (inputs: { keys: boolean; wheel: boolean }, coarse: boolean): [string, string] => {
    const wants = nextKeyState(initialKeyState({ all: false, engage: "press", inputs, coarse }), { type: "running" }).state;
    const engaged = nextKeyState(wants, { type: "focus" }).state;
    return [cue(wants), cue(engaged)];
  };
  assert.deepEqual(words({ keys: true, wheel: false }, false), ["Click to use keys", "Keys on"]);
  assert.deepEqual(words({ keys: false, wheel: true }, false), ["Click to scroll the figure", "Scroll on"]);
  assert.deepEqual(words({ keys: true, wheel: true }, true), ["Tap to use keys and scroll", "Keys and scroll on"]);
  const engaged = nextKeyState(nextKeyState(initialKeyState({ all: false, engage: "press" }), { type: "running" }).state, { type: "focus" }).state;
  const left = nextKeyState(engaged, { type: "leave" });
  assert.deepEqual(left.effects, ["blur"]);
  assert.equal(shownState(nextKeyState(left.state, { type: "blur" }).state), "wants");
});

interface Wheel {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  clientX: number;
  clientY: number;
  prevented: boolean;
  preventDefault: () => void;
}
function wheel(more: { dy?: number; ctrl?: boolean }): Wheel {
  const e: Wheel = { deltaX: 0, deltaY: more.dy ?? 10, deltaMode: 0, ctrlKey: more.ctrl ?? false, clientX: 20, clientY: 30, prevented: false, preventDefault: () => void (e.prevented = true) };
  return e;
}

async function attach(decl: { gestures?: GesturesDecl; keys?: KeysDecl }, opts?: { throwOnWheel?: boolean }): Promise<{ canvas: FakeElement; types: () => string[]; errors: unknown[]; teardown: () => void }> {
  const raw = {
    size: { width: 50, height: 50 },
    accepts: { pointer: ["drag", "hover"], ...(decl.keys && { keys: decl.keys.use }), ...(decl.gestures?.use.includes("wheel") && { wheel: true }), ...(decl.gestures?.use.includes("pinch") && { pinch: true }), ...(decl.gestures?.hint && { hint: decl.gestures.hint }) },
    init: (): null => null,
    update: (model: null, msg: { type: string }): null => {
      if (msg.type === "wheel" && opts?.throwOnWheel === true) throw new RangeError("boom");
      return model;
    },
    draw: () => null,
  };
  const parent = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  // Shown at its own size: one canvas pixel per CSS pixel.
  canvas.width = 50;
  canvas.height = 50;
  parent.append(canvas);
  const errors: unknown[] = [];
  const attached = attachFigure(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onCompletedTicks: () => {}, onError: (e) => errors.push(e), gpu: fakeGpu() });
  const runtime = await attached.ready;
  const types = (): string[] => {
    const log: unknown = JSON.parse(runtime.inputsJSON());
    // The recording's first line is its date; the rest are the inputs.
    return Array.isArray(log) ? log.map((e: { type: string }) => e.type).filter((type) => type !== "today") : [];
  };
  return { canvas, types, errors, teardown: attached.teardown };
}

test("no gestures declared: the page keeps the wheel and Ctrl-wheel", async () => {
  const { canvas, types, teardown } = await attach({ keys: { use: ["a"] } });
  canvas.fire("focus", {});
  const plain = wheel({});
  const pinch = wheel({ ctrl: true });
  canvas.fire("wheel", plain);
  canvas.fire("wheel", pinch);
  runFrames(2);
  assert.deepEqual([plain.prevented, pinch.prevented], [false, false]);
  assert.deepEqual(types(), []);
  assert.deepEqual(canvas.listeners.get("wheel") ?? [], [], "no wheel listener holds up the page's scrolling");
  teardown();
});

test("wheel and pinch: unengaged, the wheel scrolls the page and a pinch goes to the figure; engaged, both go to it; Esc gives the wheel back", async () => {
  const { canvas, types, teardown } = await attach({ gestures: { use: ["wheel", "pinch"], hint: "Scroll to move" } });
  assert.equal(canvas.getAttribute("data-dapple-keys"), "wants");
  assert.equal(canvas.getAttribute("tabindex"), "-1", "focusable by a press, not a tab stop");
  const before = wheel({});
  canvas.fire("wheel", before);
  const pinch = wheel({ dy: -5, ctrl: true });
  canvas.fire("wheel", pinch);
  assert.deepEqual([before.prevented, pinch.prevented], [false, true]);
  assert.equal(canvas.getAttribute("data-dapple-keys"), "wants", "a pinch does not engage");
  canvas.fire("focus", {});
  assert.equal(canvas.getAttribute("data-dapple-keys"), "engaged");
  const engaged = wheel({ dy: 40 });
  canvas.fire("wheel", engaged);
  // A wheel over the pill lands on the overlay.
  const overlay = canvas.parent?.children[1];
  const overPill = wheel({ dy: 4 });
  overlay?.fire("wheel", overPill);
  assert.deepEqual([engaged.prevented, overPill.prevented], [true, true]);
  canvas.fire("keydown", { key: "Escape", code: "Escape", repeat: false, ctrlKey: false, metaKey: false, isComposing: false, keyCode: 0, preventDefault: () => {} });
  assert.equal(canvas.calls.at(-1), "blur");
  canvas.fire("blur", {});
  const after = wheel({});
  canvas.fire("wheel", after);
  assert.equal(after.prevented, false);
  runFrames(2);
  assert.deepEqual(types(), ["pinch", "wheel", "wheel"]);
  teardown();
  assert.equal(canvas.removedListeners, canvas.addedListeners, "teardown removes every listener, wheel included");
});

test("wheel only: Ctrl-wheel over an engaged figure is the page's zoom", async () => {
  const { canvas, types, teardown } = await attach({ gestures: { use: ["wheel"] } });
  canvas.fire("focus", {});
  const pinch = wheel({ ctrl: true });
  canvas.fire("wheel", pinch);
  assert.equal(pinch.prevented, false);
  runFrames(2);
  assert.deepEqual(types(), []);
  teardown();
});

test("pinch only: no overlay or tab stop; a pinch goes to it while it runs, the wheel never", async () => {
  const { canvas, types, teardown } = await attach({ gestures: { use: ["pinch"] } });
  assert.deepEqual(canvas.parent?.children.filter(child => child !== canvas).map(child => child.className), ["dapple-svg"], "only the SVG drawing, no key overlay");
  assert.equal(canvas.getAttribute("tabindex"), null);
  const plain = wheel({});
  const pinch = wheel({ ctrl: true });
  canvas.fire("wheel", plain);
  canvas.fire("wheel", pinch);
  assert.deepEqual([plain.prevented, pinch.prevented], [false, true]);
  runFrames(2);
  assert.deepEqual(types(), ["pinch"]);
  teardown();
});

test("a figure that fails gives the wheel and the pinch back to the page", async () => {
  const { canvas, errors, teardown } = await attach({ gestures: { use: ["wheel", "pinch"] } }, { throwOnWheel: true });
  canvas.fire("focus", {});
  canvas.fire("wheel", wheel({}));
  runFrames(2);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(errors.length, 1);
  const plain = wheel({});
  const pinch = wheel({ ctrl: true });
  canvas.fire("wheel", plain);
  canvas.fire("wheel", pinch);
  assert.deepEqual([plain.prevented, pinch.prevented], [false, false]);
  teardown();
});

test("old engagement exports point to accepts", () => {
  const raw = { init: () => null, update: (m: null) => m, draw: () => null, keys: { use: ["a"], hint: "A" }, gestures: { use: ["wheel"], hint: "B" } };
  assert.throws(() => attachFigure(asHTMLCanvas(new FakeElement("canvas")), { module: asPlaygroundModule(raw), seed: 1, paused: false, onCompletedTicks: () => {}, gpu: fakeGpu() }), /move the "keys" export into accepts/u);
});
