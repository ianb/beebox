import assert from "node:assert/strict";
import { test } from "node:test";
import { mix, oklch, shift, toSrgb } from "../../src/core/color.js";

test("oklch writes the pieces' CSS exactly", () => {
  assert.equal(oklch([0.62, 0.17, 25]), "oklch(0.620 0.170 25.0)");
  assert.equal(oklch([0.62, 0.17, 25], 0.5), "oklch(0.620 0.170 25.0 / 0.500)");
});

test("mix runs straight through OKLab: ends are exact, and a mix of complements loses chroma rather than hue-sweeping", () => {
  const red = [0.62, 0.17, 25] as const;
  const teal = [0.62, 0.17, 205] as const;
  assert.deepEqual(mix(red, teal, 0)[0], red[0]);
  const mid = mix(red, teal, 0.5);
  assert.ok(mid[1] < 1e-9, "opposite hues meet at gray, not at a third hue");
  const end = mix(red, teal, 1);
  assert.ok(Math.abs(end[2] - 205) < 1e-9 && Math.abs(end[1] - 0.17) < 1e-9);
});

test("shift clamps lightness, floors chroma and wraps hue", () => {
  assert.deepEqual(shift([0.9, 0.05, 350], { l: 0.3, c: -0.1, h: 20 }), [1, 0, 10]);
  assert.deepEqual(shift([0.5, 0.15, 10], { h: -400 }), [0.5, 0.15, 330], "a big turn backwards still wraps");
});

test("toSrgb converts OKLCH to gamma-encoded sRGB, clamped to the gamut", () => {
  const close = (a: readonly number[], b: readonly number[]): boolean => a.every((x, i) => Math.abs(x - (b[i] ?? NaN)) < 0.002);
  assert.ok(close(toSrgb([1, 0, 0]), [1, 1, 1]), "white");
  assert.ok(close(toSrgb([0, 0, 0]), [0, 0, 0]), "black");
  // CSS oklch(0.628 0.2577 29.23) is #ff0000.
  assert.ok(close(toSrgb([0.62796, 0.25768, 29.2339]), [1, 0, 0]), `red: ${toSrgb([0.62796, 0.25768, 29.2339]).join(",")}`);
  const outside = toSrgb([0.7, 0.4, 145]);
  assert.ok(outside.every((x) => x >= 0 && x <= 1), "an out-of-gamut green is clamped");
});
