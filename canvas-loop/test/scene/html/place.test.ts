// Where a popup and a button group go (plan:canvas-loop-html-layer, D3): one
// pure function in one unit for every input.
import assert from "node:assert/strict";
import { test } from "node:test";
import { anchorShown, placeButtons, placePopup } from "../../../src/scene/html/place.js";

const stage = { w: 240, h: 160 };

test("a popup opens on its side, centered across, a gap from the anchor", () => {
  assert.deepEqual(placePopup({ anchor: [120, 100], side: "top", size: { w: 80, h: 40 }, stage, gap: 8 }), { side: "top", rect: { x: 80, y: 52, w: 80, h: 40 } });
  assert.deepEqual(placePopup({ anchor: [60, 80], side: "right", size: { w: 50, h: 30 }, stage, gap: 8 }), { side: "right", rect: { x: 68, y: 65, w: 50, h: 30 } });
});

test("it flips when its side has no room, and keeps its side when neither has", () => {
  assert.equal(placePopup({ anchor: [120, 20], side: "top", size: { w: 80, h: 40 }, stage, gap: 8 }).side, "bottom");
  assert.equal(placePopup({ anchor: [120, 80], side: "top", size: { w: 80, h: 200 }, stage, gap: 8 }).side, "top", "equal room: the asked side");
});

test("the units case that catches mixed units: anchor 80 CSS px from the left of a 240 px stage, card 150 wide, side left, flips right", () => {
  // A 480-logical-px canvas shown 240 CSS px wide: anchor x = 160 logical is 80 CSS px.
  const placed = placePopup({ anchor: [80, 80], side: "left", size: { w: 150, h: 40 }, stage, gap: 0 });
  assert.equal(placed.side, "right");
  assert.equal(placed.rect.x, 80);
});

test("it shifts inside the stage, and a card larger than the stage starts at 0", () => {
  assert.equal(placePopup({ anchor: [230, 100], side: "top", size: { w: 80, h: 40 }, stage, gap: 8 }).rect.x, 160);
  assert.equal(placePopup({ anchor: [120, 100], side: "top", size: { w: 300, h: 40 }, stage, gap: 8 }).rect.x, 0);
});

test("a button group puts its corner on the anchor and stays inside", () => {
  assert.deepEqual(placeButtons({ anchor: [232, 8], corner: "top-right", size: { w: 100, h: 24 }, stage }), { x: 132, y: 8, w: 100, h: 24 });
  assert.deepEqual(placeButtons({ anchor: [8, 152], corner: "bottom-left", size: { w: 100, h: 24 }, stage }), { x: 8, y: 128, w: 100, h: 24 });
  assert.deepEqual(placeButtons({ anchor: [10, 8], corner: "top-right", size: { w: 100, h: 24 }, stage }), { x: 0, y: 8, w: 100, h: 24 });
});

test("an anchor off the canvas hides its node", () => {
  assert.equal(anchorShown([-1, 10], { w: 100, h: 100 }), false);
  assert.equal(anchorShown([100, 100], { w: 100, h: 100 }), true);
});
