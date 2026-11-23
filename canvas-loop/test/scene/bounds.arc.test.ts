// An arc's box (bounds.ts `arcBox`) at a huge finite start angle returns: the start is reduced to one turn before
// the loop over axis directions, which would otherwise never end (`k++` leaves a k near 6.4e19 unchanged).
import assert from "node:assert/strict";
import { test } from "node:test";
import { geomBox } from "../../src/scene/bounds.js";

test("geomBox of an arc starting at 1e20 radians returns a box on the circle", () => {
  const box = geomBox({ kind: "arc", x: 20, y: 20, r: 5, start: 1e20, end: 1e20 });
  for (const v of [box.x0, box.y0, box.x1, box.y1]) assert.ok(v >= 15 && v <= 25, `${JSON.stringify(box)}`);
});
