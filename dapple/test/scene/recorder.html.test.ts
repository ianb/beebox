// `d.popup` and `d.buttons` in the recorder (plan:dapple-html-layer, track A):
// the resolve walk gathers each node where the drawing returned it, with its
// anchor mapped through the `at` scopes into canvas pixels, and leaves it out
// of the scene; a node in a symbol body or mask artwork, returned twice, or
// sharing a key is refused there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

const recorder = (): SceneRecorder => new SceneRecorder({ width: 200, height: 100 });

test("a popup under a camera gathers at its anchor in canvas pixels, and is not in the scene", () => {
  const rec = recorder().record((d) => [
    d.rect(0, 0, 10, 10, { fill: "#000" }),
    d.group({ translate: [10, 0], scale: 2 }, [d.popup("card", { x: 5, y: 5 }, "**hi**", { side: "left", close: true })]),
    d.buttons("zoom", { x: 190, y: 10, corner: "top-right" }, [{ key: "in", label: "+" }, { key: "glow", label: "Glow", pressed: false }]),
  ]);
  assert.deepEqual(rec.html.map((h) => [h.spec.kind, h.spec.key, ...h.anchor]), [["popup", "card", 20, 10], ["buttons", "zoom", 190, 10]]);
  const [popup, buttons] = rec.html;
  assert.ok(popup?.spec.kind === "popup" && buttons?.spec.kind === "buttons");
  assert.deepEqual([popup.spec.side, popup.spec.maxWidth, popup.spec.close], ["left", 280, true]);
  assert.deepEqual(buttons.spec.items.map((i) => i.pressed), [undefined, false], "a plain button and a toggle stay apart");
  const at = rec.scene.children[1];
  assert.ok(at?.kind === "at");
  assert.deepEqual(at.children, [], "the camera scope holds no node for the popup");
});

test("a key used twice, by nodes or by button items, is refused", () => {
  assert.throws(() => recorder().record((d) => [d.popup("a", { x: 0, y: 0 }, "x"), d.popup("a", { x: 1, y: 1 }, "y")]), (e: unknown) => e instanceof SketchUsageError && /key "a" is used twice/u.test(e.message));
  assert.throws(() => recorder().record((d) => [d.popup("in", { x: 0, y: 0 }, "x"), d.buttons("b", { x: 0, y: 0 }, [{ key: "in", label: "+" }])]), /key "in" is used twice/u);
});

test("a node made outside a symbol and returned in its body, in mask artwork, or twice is refused", () => {
  assert.throws(() => recorder().record((d) => {
    const card = d.popup("card", { x: 0, y: 0 }, "x");
    return d.use(d.symbol({ key: "p", width: 20, height: 20 }, () => card), 0, 0);
  }), /popup\("card"\) inside the body of symbol "p"/u);
  assert.throws(() => recorder().record((d) => d.mask(d.popup("card", { x: 0, y: 0 }, "x"), [d.rect(0, 0, 5, 5, { fill: "#000" })])), /in mask artwork/u);
  assert.throws(() => recorder().record((d) => {
    const card = d.popup("card", { x: 0, y: 0 }, "x");
    return [card, d.group({ translate: [5, 5] }, [card])];
  }), /returned twice/u);
});

test("arguments are checked at the call", () => {
  assert.throws(() => recorder().record((d) => d.popup("", { x: 0, y: 0 }, "x")), /key must be a string of 1 to 64 characters/u);
  assert.throws(() => recorder().record((d) => d.popup("c", { x: Number.NaN, y: 0 }, "x")), /x must be a finite number/u);
  assert.throws(() => recorder().record((d) => d.buttons("b", { x: 0, y: 0 }, [])), /items must be a non-empty list/u);
});

test("more than 64 elements in a frame is refused", () => {
  const items = Array.from({ length: 65 }, (_, i) => ({ key: `k${i}`, label: "x" }));
  assert.throws(() => recorder().record((d) => d.buttons("b", { x: 0, y: 0 }, items)), /more than 64 HTML elements/u);
});
