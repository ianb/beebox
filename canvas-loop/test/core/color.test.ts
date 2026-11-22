import assert from "node:assert/strict";
import { test } from "node:test";
import { mix, oklch, shift } from "../../src/core/color.js";

test("oklch writes the pieces' CSS exactly", () => {
  assert.equal(oklch([0.62, 0.17, 25]), "oklch(0.620 0.170 25.0)");
  assert.equal(oklch([0.62, 0.17, 25], 0.5), "oklch(0.620 0.170 25.0 / 0.500)");
});

test("mix runs straight through OKLab: ends are exact, and a mix of complements loses chroma rather than hue-sweeping", () => {
  const red = [0.62, 0.17, 25] as const;
  const teal = [0.62, 0.17, 205] as const;
  assert.deepEqual(mix(red, teal, 0)[0], red[0]);
  const mid = mix(red, teal, 0.5);
  assert.ok(mid[1] < 1e-9, "opposite hues meet at grey, not at a third hue");
  const end = mix(red, teal, 1);
  assert.ok(Math.abs(end[2] - 205) < 1e-9 && Math.abs(end[1] - 0.17) < 1e-9);
});

test("shift clamps lightness, floors chroma and wraps hue", () => {
  assert.deepEqual(shift([0.9, 0.05, 350], { l: 0.3, c: -0.1, h: 20 }), [1, 0, 10]);
  assert.deepEqual(shift([0.5, 0.15, 10], { h: -400 }), [0.5, 0.15, 330], "a big turn backwards still wraps");
});
