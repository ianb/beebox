// Key engagement on a real attach (fake DOM): what a sketch gets, what the page
// keeps, and what the canvas shows (plan:canvas-loop-figure-keys). Focus is not
// real here: a test fires "focus" itself where the browser would.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachSketch, mountSketch } from "@ianbicking/canvas-loop/browser";
import type { KeysDecl, Msg, View } from "@ianbicking/canvas-loop";
import { asPlaygroundModule } from "../../../src/browser/sketch-types.js";
import { FakeElement, asHTMLCanvas, asHTMLElement, fakeGpu, runFrames, settle } from "../../fake-dom.js";

function sketch(keys: KeysDecl | undefined, opts?: { throwOn?: string }): { raw: object; seen: string[] } {
  const seen: string[] = [];
  const raw = {
    params: {},
    canvas: { width: 50, height: 50 },
    ...(keys === undefined ? {} : { keys }),
    init: (): null => null,
    update: (model: null, msg: Msg): null => {
      if (msg.type === "key") {
        if (msg.key === opts?.throwOn) throw new RangeError("boom");
        seen.push(`key ${msg.phase} ${msg.key}`);
      }
      return model;
    },
    draw: () => null,
  };
  return { raw, seen };
}

async function attach(keys: KeysDecl | undefined, opts?: { throwOn?: string }): Promise<{ canvas: FakeElement; seen: string[]; errors: unknown[]; teardown: () => void }> {
  const { raw, seen } = sketch(keys, opts);
  const parent = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  parent.append(canvas);
  const errors: unknown[] = [];
  const attached = attachSketch(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onFrame: () => {}, onError: (e) => errors.push(e), gpu: fakeGpu() });
  await attached.ready;
  return { canvas, seen, errors, teardown: attached.teardown };
}

/** A key event; `prevented` records whether the page's default was stopped. */
function key(k: string, more?: { code?: string; repeat?: boolean; ctrlKey?: boolean }): { key: string; code: string; repeat: boolean; ctrlKey: boolean; metaKey: boolean; isComposing: boolean; keyCode: number; prevented: boolean; preventDefault: () => void } {
  const event = { key: k, code: more?.code ?? k, repeat: more?.repeat ?? false, ctrlKey: more?.ctrlKey ?? false, metaKey: false, isComposing: false, keyCode: 0, prevented: false, preventDefault: () => void (event.prevented = true) };
  return event;
}

test("a sketch with no keys gets no tab stop, no chip and no keys", async () => {
  const { canvas, seen, teardown } = await attach(undefined);
  assert.equal(canvas.getAttribute("tabindex"), null);
  assert.equal(canvas.parent?.children.length, 1, "no overlay");
  canvas.fire("focus", {});
  const space = key(" ");
  canvas.fire("keydown", space);
  runFrames(2);
  assert.deepEqual(seen, []);
  assert.equal(space.prevented, false, "space still scrolls the page");
  teardown();
});

test("engaged: a held key is kept from the page on every repeat and reaches update once; an undeclared key passes", async () => {
  const { canvas, seen, teardown } = await attach({ use: [" "], hint: "Hold Space" });
  assert.equal(canvas.getAttribute("data-cl-keys"), "wants");
  assert.equal(canvas.getAttribute("tabindex"), "0");
  const before = key(" ");
  canvas.fire("keydown", before);
  assert.equal(before.prevented, false, "not engaged yet: space scrolls");
  canvas.fire("focus", {});
  assert.equal(canvas.getAttribute("data-cl-keys"), "engaged");
  const presses = [key(" ", { code: "Space" }), key(" ", { code: "Space", repeat: true }), key(" ", { code: "Space", repeat: true })];
  for (const e of presses) canvas.fire("keydown", e);
  const other = key("x");
  canvas.fire("keydown", other);
  canvas.fire("keyup", key(" ", { code: "Space" }));
  runFrames(2);
  assert.deepEqual(presses.map((e) => e.prevented), [true, true, true]);
  assert.equal(other.prevented, false);
  assert.deepEqual(seen, ["key down  ", "key up  "]);
  const overlay = canvas.parent?.children[1];
  assert.equal(overlay?.className, "cl-keys");
  assert.equal(overlay?.getAttribute("data-cl-keys"), "engaged");
  const pill = overlay?.children.find((c) => c.className === "cl-keys-pill");
  assert.deepEqual(pill?.children.map((c) => c.textContent), ["", "Hold Space", "Esc"], "icon, the hint, the Esc keycap");
  assert.equal(canvas.getAttribute("aria-describedby"), pill?.getAttribute("id"));
  const added = canvas.addedListeners;
  teardown();
  assert.equal(canvas.removedListeners, added, "teardown removes every listener, pointer and key");
  assert.equal(canvas.parent?.children.length, 1, "teardown removes the overlay");
});

test("a release pairs with its press by physical key, whatever the modifiers became", async () => {
  const { canvas, seen, teardown } = await attach({ use: [" ", "W"] });
  canvas.fire("focus", {});
  canvas.fire("keydown", key(" ", { code: "Space" }));
  canvas.fire("keydown", key("Control", { ctrlKey: true }));
  canvas.fire("keyup", key(" ", { code: "Space", ctrlKey: true }));
  // Shift+W pressed, Shift released first: the keyup's key is "w".
  canvas.fire("keydown", key("W", { code: "KeyW" }));
  canvas.fire("keyup", key("w", { code: "KeyW" }));
  runFrames(2);
  assert.deepEqual(seen, ["key down  ", "key up  ", "key down W", "key up W"]);
  teardown();
});

test("leaving releases held keys: Esc blurs, and the sketch hears the keyup", async () => {
  const { canvas, seen, teardown } = await attach({ use: ["ArrowUp"] });
  canvas.fire("focus", {});
  canvas.fire("keydown", key("ArrowUp"));
  canvas.fire("keydown", key("Escape"));
  assert.equal(canvas.calls.at(-1), "blur");
  canvas.fire("blur", {});
  runFrames(2);
  assert.deepEqual(seen, ["key down ArrowUp", "key up ArrowUp"]);
  assert.equal(canvas.getAttribute("data-cl-keys"), "wants");
  teardown();
});

test("a frame that throws while engaged stops the keys: no tab stop, and the next space scrolls the page", async () => {
  const { canvas, errors, teardown } = await attach({ use: [" ", "b"] }, { throwOn: "b" });
  canvas.fire("focus", {});
  canvas.fire("keydown", key("b"));
  runFrames(2);
  await settle();
  assert.equal(errors.length, 1);
  assert.equal(canvas.getAttribute("data-cl-keys"), "none");
  assert.equal(canvas.getAttribute("tabindex"), null, "no tab stop, and a press cannot focus it");
  const space = key(" ");
  canvas.fire("keydown", space);
  assert.equal(space.prevented, false);
  teardown();
});

test("mountSketch lays the overlay over the canvas inside the stage, in the corner the sketch names; an invalid keys export throws before mounting", async () => {
  const { raw } = sketch({ use: ["ArrowLeft"], hint: "Steer", hintCorner: "top-right" });
  const mount = new FakeElement("div");
  const handle = mountSketch(asHTMLElement(mount), { module: raw, gpu: fakeGpu() });
  await settle();
  runFrames(1);
  await settle();
  const figure = mount.children[0];
  const stage = figure?.children[0];
  assert.deepEqual(stage?.children.slice(0, 2).map((c) => c.className), ["cl-canvas", "cl-keys"]);
  assert.equal(stage?.children[1]?.getAttribute("data-corner"), "top-right");
  assert.equal(figure?.children.some((c) => c.className.startsWith("cl-keys")), false, "nothing below the canvas");
  handle.dispose();
  const bad = sketch(undefined).raw;
  assert.throws(() => mountSketch(asHTMLElement(new FakeElement("div")), { module: { ...bad, keys: { use: ["Space"] } }, gpu: fakeGpu() }), /the space bar is " "/u);
});

test("teardown leaves a reused canvas with no key state: no ring, no description, no tab stop", async () => {
  const { canvas, teardown } = await attach({ use: [" "] });
  canvas.fire("focus", {});
  assert.equal(canvas.getAttribute("data-cl-keys"), "engaged");
  teardown();
  assert.deepEqual(["data-cl-keys", "aria-describedby", "tabindex"].map((n) => canvas.getAttribute(n)), [null, null, null]);
});

test("all keys: Ctrl+Enter and a repeated Enter do not start it; a plain Enter does", async () => {
  const { canvas, teardown } = await attach({ use: "all" });
  canvas.fire("focus", {});
  const chord = { ...key("Enter"), ctrlKey: true };
  canvas.fire("keydown", chord);
  canvas.fire("keydown", key("Enter", { repeat: true }));
  assert.equal(canvas.getAttribute("data-cl-keys"), "wants");
  assert.equal(chord.prevented, false);
  canvas.fire("keydown", key("Enter"));
  assert.equal(canvas.getAttribute("data-cl-keys"), "engaged");
  teardown();
});

test("a sketch without keys leaves the host's own description and tab stop on its canvas", async () => {
  const { raw } = sketch(undefined);
  const parent = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  canvas.setAttribute("aria-describedby", "instructions");
  canvas.setAttribute("tabindex", "0");
  parent.append(canvas);
  const attached = attachSketch(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onFrame: () => {}, gpu: fakeGpu() });
  await attached.ready;
  assert.deepEqual([canvas.getAttribute("aria-describedby"), canvas.getAttribute("tabindex")], ["instructions", "0"]);
  attached.teardown();
});

test("a press on the pill while the figure waits engages it; once engaged a press on it leaves", async () => {
  const { canvas, seen, teardown } = await attach({ use: [" "] });
  const pill = canvas.parent?.children[1]?.children.find((c) => c.className === "cl-keys-pill");
  const press = { isPrimary: true, prevented: false, preventDefault: () => void (press.prevented = true) };
  pill?.fire("pointerdown", press);
  assert.equal(press.prevented, true);
  assert.equal(canvas.calls.at(-1), "focus");
  canvas.fire("focus", {});
  const later = { isPrimary: true, prevented: false, preventDefault: () => void (later.prevented = true) };
  pill?.fire("pointerdown", later);
  assert.equal(later.prevented, true);
  assert.equal(canvas.calls.at(-1), "blur", "the engaged pill leaves, as Esc does");
  runFrames(1);
  assert.deepEqual(seen, [], "the pill's press is not a sketch input");
  teardown();
});

test("focus moving from an engaged canvas into its own HTML buttons ends held keys but keeps it engaged; leaving them for the page disengages", async () => {
  // The layer's inLayer check reads `instanceof Node`: the fake elements stand in for nodes here.
  Object.assign(globalThis, { Node: FakeElement });
  const seen: string[] = [];
  const raw = {
    params: {},
    canvas: { width: 50, height: 50 },
    keys: { use: ["ArrowRight"] },
    init: (): null => null,
    update: (model: null, msg: Msg): null => {
      if (msg.type === "key") seen.push(`key ${msg.phase} ${msg.key}`);
      return model;
    },
    draw: (v: View) => v.buttons("zoom", { x: 40, y: 4, corner: "top-right" }, [{ key: "in", label: "+" }]),
  };
  const parent = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  parent.append(canvas);
  const attached = attachSketch(asHTMLCanvas(canvas), { module: asPlaygroundModule(raw), seed: 1, paused: false, onFrame: () => {}, gpu: fakeGpu() });
  await attached.ready;
  await settle();
  const layer = parent.find((el) => el.className === "cl-html");
  const button = layer?.find((el) => el.className === "cl-button");
  assert.ok(layer !== null && button !== null && button !== undefined, "the buttons are in the layer beside the canvas");
  canvas.fire("focus", {});
  canvas.fire("keydown", key("ArrowRight"));
  canvas.fire("blur", { relatedTarget: button });
  runFrames(2);
  assert.deepEqual(seen, ["key down ArrowRight", "key up ArrowRight"], "the held key ended as focus left the canvas");
  assert.equal(canvas.getAttribute("data-cl-keys"), "engaged", "still engaged: the buttons are part of the figure");
  layer.fire("focusout", { relatedTarget: null });
  assert.equal(canvas.getAttribute("data-cl-keys"), "wants", "focus left for the page: no longer engaged");
  attached.teardown();
});
