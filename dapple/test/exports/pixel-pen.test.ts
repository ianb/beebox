import assert from "node:assert/strict";
import { test } from "node:test";
import { pixelPaths, pixelPen } from "@ianb/dapple/pixel";

test("a reflected stamp anchors black, clips and coalesces opaque runs", () => {
  const image = { width: 5, height: 1, data: new Uint8ClampedArray(20) };
  const pen = pixelPen(image);
  pen.stamp(["rr.k."], { at: [1, 0], anchor: [3, 0], flip: true, palette: { r: 0xff0000, k: 0 } });
  assert.deepEqual(pixelPaths(image), [
    { path: "M1 0H2v1H1Z", fill: "#000000" },
    { path: "M3 0H5v1H3Z", fill: "#ff0000" },
  ]);
  pixelPen(image, true).rect(-1, 0, 12, 1, 1);
  assert.deepEqual(pixelPaths(image), [{ path: "M0 0H5v1H0Z", fill: "#000001" }]);
});

test("reflecting a triangle preserves the covered rows in reverse order", () => {
  for (const flip of [false, true]) {
    const data = new Uint8ClampedArray(64);
    const pen = pixelPen({ width: 4, height: 4, data });
    const base = flip ? 4 : 0;
    pen.poly([[0, base], [4, base], [2, 4 - base]], 0);
    const rows = [0, 16, 32, 48].map(i => data.slice(i, i + 16).filter(Boolean).length);
    assert.deepEqual(rows, flip ? [0, 2, 2, 4] : [4, 2, 2, 0]);
  }
});

test("reject malformed buffers and RGBA passed as RGB", () => {
  const image = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
  assert.throws(() => pixelPen({ ...image, width: 1.5 }));
  assert.throws(() => pixelPaths({ ...image, height: 2 }));
  assert.throws(() => pixelPen(image).dot(0, 0, 0xffcc77ff));
});

test("radius-one oval spans three columns and a line includes both endpoints", () => {
  const data = new Uint8ClampedArray(20);
  const pen = pixelPen({ width: 5, height: 1, data });
  pen.oval(2, 0, 1, 1, 0);
  pen.line(3, 0, 4, 0, 0xffffff);
  assert.deepEqual(pixelPaths({ width: 5, height: 1, data }), [
    { path: "M1 0H3v1H1Z", fill: "#000000" },
    { path: "M3 0H5v1H3Z", fill: "#ffffff" },
  ]);
});
