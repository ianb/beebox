import assert from "node:assert/strict";
import { test } from "node:test";
import { pixelSurface } from "@ianb/dapple/pixel";

const size = { width: 3, height: 1 };
const palette = [0, 0x221100, 0x887766, 0xffddbb, 0xffffff];
const lamp = { at: [-1, 0], reach: 12 } as const;

test("a stripe inherits facing, stays inside its material and skips fixed ink", () => {
  const s = pixelSurface({ width: 5, height: 1 }, { body: { palette }, other: { palette }, gilt: { palette } });
  s.pen.dot(0, 0, s.ink("body", { step: 0, facing: [-1, 0] }));
  s.pen.dot(1, 0, s.ink("body", { step: 0, facing: [1, 0] }));
  s.pen.dot(2, 0, s.ink("body", { step: 1, facing: "fixed" }));
  s.pen.dot(3, 0, s.ink("other", { step: 0 }));
  s.decorate("body", p => p.rect(0, 0, 5, 1, s.ink("gilt", { step: 1 })));
  const ambient = s.light({ lights: [] });
  const lit = s.light({ lights: [lamp] });
  assert.deepEqual([...ambient.data.filter((_, i) => i % 4 === 0)], [34, 34, 34, 0, 0]);
  assert.ok(Number(lit.data[0]) > Number(lit.data[4]));
  assert.deepEqual([...lit.data.slice(8, 12)], [34, 17, 0, 255]);
  assert.equal(lit.data[19], 0);
  assert.deepEqual(s.light({ lights: [] }), ambient);
});

test("light energy adds before rounding and each lamp can be blocked separately", () => {
  const s = pixelSurface(size, { clay: { palette } });
  s.pen.rect(0, 0, 3, 1, s.ink("clay", { step: 0 }));
  const weak = { ...lamp, power: .27 };
  const masked = { ...weak, visibility: (x: number) => x === 1 ? 1 : 0 };
  assert.equal(s.light({ lights: [weak] }).data[4], 0);
  const both = s.light({ lights: [weak, masked] });
  assert.deepEqual([both.data[0], both.data[4], both.data[8]], [0, 34, 0]);
  assert.deepEqual(s.light({ lights: [masked, weak] }), both);
});

test("back light, highlights and a floor can modify the same palette", () => {
  const s = pixelSurface(size, {
    leaf: { palette, diffuse: 0, transmission: 1 },
    glass: { palette, diffuse: 0, shine: 1 },
    ember: { palette, diffuse: 0, floor: 2 },
  });
  s.pen.dot(0, 0, s.ink("leaf", { step: 0, facing: [1, 0] }));
  s.pen.dot(1, 0, s.ink("glass", { step: 0, facing: [-.43, 0] }));
  s.pen.dot(2, 0, s.ink("ember", { step: 0 }));
  const data = s.light({ lights: [lamp] }).data;
  assert.deepEqual([data[0], data[4], data[8]], [136, 255, 136]);
  assert.equal(s.light({ lights: [], base: -4 }).data[8], 136);
});

test("invalid material, shade, facing and lamp inputs fail early", () => {
  assert.throws(() => pixelSurface(size, { x: { palette: [] } }));
  const sparse: number[] = [];
  sparse[2] = 0xffffff;
  assert.throws(() => pixelSurface(size, { x: { palette: sparse } }));
  assert.throws(() => pixelSurface(size, { x: { palette, shine: 2 } }));
  const s = pixelSurface(size, { x: { palette } });
  assert.throws(() => s.ink("x", { step: 5 }));
  assert.throws(() => s.ink("x", { step: 0, facing: [0, -2] }));
  assert.throws(() => s.light({ lights: [{ ...lamp, reach: 0 }] }));
  s.pen.dot(0, 0, s.ink("x", { step: 0 }));
  assert.throws(() => s.light({ lights: [{ ...lamp, visibility: () => NaN }] }));
});

test("half-step facings mirror under reflected lamps", () => {
  const s = pixelSurface(size, { metal: { palette: Array.from({ length: 256 }, (_, i) => i) } });
  s.pen.dot(0, 0, s.ink("metal", { step: 0, facing: [-.5, 0] }));
  s.pen.dot(2, 0, s.ink("metal", { step: 0, facing: [.5, 0] }));
  assert.equal(s.light({ lights: [lamp] }).data[2],
    s.light({ lights: [{ ...lamp, at: [3, 0] }] }).data[10]);
});

test("fixed marks preserve the painted step even below a floor", () => {
  const s = pixelSurface(size, { wax: { palette, floor: 3 } });
  s.pen.dot(0, 0, s.ink("wax", { step: 0, facing: "fixed" }));
  s.pen.dot(1, 0, s.ink("wax", { step: 0 }));
  assert.throws(() => s.decorate("wax", p => p.dot(1, 0, 0xffffff)));
  assert.throws(() => s.decorate("wax", p => p.dot(1, 0, 0x00ff00)));
  const lit = s.light({ lights: [lamp], base: 2, dither: 1 });
  assert.equal(lit.data[0], 0);
  assert.equal(lit.data[3], 255);
});
