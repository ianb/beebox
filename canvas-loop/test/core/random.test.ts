import assert from "node:assert/strict";
import { test } from "node:test";
import { hash, noise1, rng } from "../../src/core/random.js";

// These values come from the canvas-loop pieces' own copies (busy-square
// paint-tea.ts and color-tea.ts), which the module replaces: a piece that
// switches must draw the same pixels. Checked equal over 2,000 inputs on 2026-11-21.
test("hash, noise1 and rng give the pieces' values", () => {
  assert.equal(hash(1, 2, 3), 0.7466057236306369);
  assert.equal(hash(-40.5, 0, 9), 0.18131819390691817);
  assert.equal(noise1(3.3, 7), -0.6388454040400686);
  const r = rng(631);
  assert.deepEqual([r(), r()], [0.43729183776304126, 0.25305050262250006]);
  assert.equal(rng(0)(), rng(1)(), "seed 0 acts as 1");
  assert.equal(rng(0)(), 0.6270739405881613);
});

test("noise1 is smooth, bounded and passes through its lattice values", () => {
  for (let x = -5; x < 5; x += 0.01) assert.ok(Math.abs(noise1(x, 4)) <= 1);
  assert.ok(Math.abs(noise1(2.5, 4) - noise1(2.5001, 4)) < 1e-3, "no jumps");
  assert.equal(noise1(3, 4), hash(3, 0, 4) * 2 - 1);
});
