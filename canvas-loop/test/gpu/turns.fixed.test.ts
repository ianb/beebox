// A picture that reads its surroundings draws one fixed layer over its whole extent (turns.ts `fixedWindow`): the
// extent follows the renderer's snapping of nested placements, and the reach boxes a version keeps stay few.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Picture, View } from "../../src/core/tea.js";
import { fixedWindow } from "../../src/gpu/turns.js";
import { REACH_MEMO, reachMemoSize, versionReach } from "../../src/scene/bounds.js";
import type { PictureVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

function placed(draw: (v: View) => Picture): PictureVersion {
  const scene = new SceneRecorder({ width: 400, height: 300 }).record((v) => v.place(draw(v), 0, 0)).scene;
  const n = scene.children[0];
  if (n?.kind !== "place" || n.picture.kind !== "picture") throw new Error("expected a placed picture");
  return n.picture;
}

test("sixty nested placements 0.49 px apart keep the fixed window over the ink (each placement snaps)", () => {
  const top = placed((v) => {
    let p = v.picture({ key: "leaf" }, () => v.group({ effects: { wash: { bleed: 1 } } }, v.rect(0, 0, 3, 3, { fill: "#48c" })));
    for (let i = 0; i < 60; i++) {
      const prev = p;
      p = v.picture({ key: `wrap-${i}` }, () => v.place(prev, 0.49, 0.49));
    }
    return p;
  });
  const w = fixedWindow(top, [1, 0, 0, 1, 0, 0]);
  assert.ok(w !== undefined && w !== "none", "a window");
  assert.ok(w.x0 <= 0 && w.x1 >= 3 && w.y0 <= 0 && w.y1 >= 3, `the ink at 0..3 lies inside ${JSON.stringify(w)}`);
});

test("a version keeps at most a few reach boxes, however many transforms it is placed at", () => {
  const v = placed((view) => view.picture({ key: "s" }, () => view.rect(0, 0, 10, 10, { fill: "#000" })));
  for (let i = 0; i < 200; i++) versionReach(v, [1, 0, 0, 0.3 + 0.001 * i, 0, 0]);
  assert.ok(reachMemoSize(v) <= REACH_MEMO, `${reachMemoSize(v)} kept`);
});
