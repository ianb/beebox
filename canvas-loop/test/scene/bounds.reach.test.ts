// Boxes the renderer's tile grid and turned layers lean on (bounds.ts): an arc's box at a huge start angle returns
// and holds the arc's flattened points, and a picture's reach puts a background on the picture's box whatever `at`
// it is under, as the renderer fills it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { geomBox, versionReach } from "../../src/scene/bounds.js";
import { polylines } from "../../src/scene/geometry/flatten.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

test("geomBox of an arc at a huge start angle returns and holds the arc's flattened points", () => {
  const huge = geomBox({ kind: "arc", x: 20, y: 20, r: 5, start: 1e20, end: 1e20 });
  for (const v of [huge.x0, huge.y0, huge.x1, huge.y1]) assert.ok(v >= 15 && v <= 25, `${JSON.stringify(huge)}`);
  const g = { kind: "arc", x: 250, y: 250, r: 200, start: 1e16, end: 1e16 + 2 } as const;
  const box = geomBox(g);
  for (const poly of polylines(g, 1)) {
    for (let i = 0; i + 1 < poly.pts.length; i += 2) {
      const [x = NaN, y = NaN] = [poly.pts[i], poly.pts[i + 1]];
      assert.ok(x >= box.x0 - 1e-6 && x <= box.x1 + 1e-6 && y >= box.y0 - 1e-6 && y <= box.y1 + 1e-6, `(${x}, ${y}) outside ${JSON.stringify(box)}`);
    }
  }
});

test("a background under an at inside a sized picture reaches the picture's box", () => {
  const scene = new SceneRecorder({ width: 100, height: 100 }).record((v) => v.place(v.picture({ key: "card", width: 10, height: 10 }, () => v.at({ translate: [5, 5] }, v.background("#eee"))), 0, 0)).scene;
  const node = scene.children[0];
  assert.ok(node?.kind === "place" && node.picture.kind === "picture");
  assert.deepEqual(versionReach(node.picture, [1, 0, 0, 1, 0, 0]), { x0: 0, y0: 0, x1: 10, y1: 10 });
});
