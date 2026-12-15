// The paper texture as numbers (src/scene/paper.ts): it repeats every period,
// so one tile covers any drawing, and keeps the GPU's tone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PAPER } from "../../src/scene/nodes.js";
import { PAPER_PERIOD, paperAt, paperParams, paperTile } from "../../src/scene/paper.js";

test("the paper repeats every period, in both directions", () => {
  const p = paperParams(DEFAULT_PAPER, 2);
  for (const [x, y] of [[0, 0], [17, 203], [255, 1], [-3, -40]] as const) {
    assert.equal(paperAt(p, x, y), paperAt(p, x + PAPER_PERIOD, y));
    assert.equal(paperAt(p, x, y), paperAt(p, x, y - PAPER_PERIOD));
  }
});

test("a tile multiplies colors down by at most 18% of the amount, and is not flat", () => {
  const t = paperTile(paperParams(DEFAULT_PAPER, 1), 1);
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < t.length; i += 4) {
    lo = Math.min(lo, t[i] ?? 255);
    hi = Math.max(hi, t[i] ?? 0);
  }
  assert.ok(lo >= Math.floor(255 * 0.82), `darkest ${String(lo)}`);
  assert.equal(hi, 255);
  assert.ok(lo < 230);
});
