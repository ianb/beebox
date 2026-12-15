import assert from "node:assert/strict";
import { test } from "node:test";
import { KeptValues } from "../../src/gpu/geometry-cache.js";
import { ShapeGeometry } from "../../src/gpu/shape-geometry.js";
import { pack } from "../../src/gpu/records.js";
import { ringArea } from "../../src/scene/geometry/ring.js";
import { IDENTITY } from "../../src/scene/mat.js";
import type { Geom } from "../../src/scene/nodes.js";

test("a clip keeps the opposite winding island with its own shape through cutting", () => {
  const shape: Geom = { kind: "path", commands: [
    ["M", 0, 0], ["L", 50, 0], ["L", 50, 50], ["L", 0, 50], ["Z"],
    ["M", 60, 10], ["L", 60, 30], ["L", 80, 30], ["L", 80, 10], ["Z"],
  ] };
  const rect: Geom = { kind: "rect", x: 70, y: 10, w: 20, h: 20 };
  const geo = new ShapeGeometry(new KeptValues(true));
  const at = { m: IDENTITY, cut: { x0: 0, y0: 0, x1: 100, y1: 80 } };
  const simple = geo.clip([rect, rect], at);
  assert.ok("piece" in simple && simple.piece?.rect);
  const clip = geo.clip([shape, rect], at);
  assert.ok("shapes" in clip);
  assert.deepEqual(clip.shapes.map((rings) => rings.map(ringArea)), [[2500, -400], [400]]);
  // eslint-disable-next-line no-restricted-syntax -- CPU packing only reads texture dimensions
  const tex = { width: 100, height: 80 } as GPUTexture;
  const { draws, edges } = pack([{ src: 1, box: at.cut, shapes: clip.shapes }], { rect: at.cut, tex });
  assert.deepEqual([...new Float32Array(draws).slice(30, 32)], [1, 8]);
  // At (75,20) the two winding numbers cancel if the separator is lost.
  const data = new Float32Array(edges);
  const winds: number[] = [];
  let w = 0;
  for (let i = 4; i < data.length; i += 4) {
    const [x = 0, y = 0, , end = 0] = data.subarray(i, i + 4);
    if (y === end) {
      winds.push(w);
      w = 0;
    } else if (x <= 75 && Math.min(y, end) <= 20 && Math.max(y, end) > 20) w += end > y ? 1 : -1;
  }
  assert.deepEqual(winds, [1, -1]);
});

test("a zero signed area crossing survives cutting for both winding rules", () => {
  const geo = new ShapeGeometry(new KeptValues(true));
  const bow: Geom = { kind: "poly", points: [[0, 0], [20, 20], [0, 20], [20, 0]], closed: true };
  const at = { m: IDENTITY, cut: { x0: 2, y0: 0, x1: 18, y1: 20 } };
  assert.equal(geo.fill(bow, IDENTITY).live.length, 1);
  const clip = geo.clip([{ ...bow, rule: "evenodd" }], at);
  assert.ok("shapes" in clip);
  assert.equal(clip.shapes[0]?.length, 1);
  assert.equal(ringArea(clip.shapes[0]?.[0] ?? []), 0);
});
