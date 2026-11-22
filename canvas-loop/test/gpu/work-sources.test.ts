// The dab cost the warning charges a bristle stroke: one strip per bristle the GPU lays (the count rounded as packing
// rounds it), not the count asked for.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Item } from "../../src/gpu/jobs.js";
import { dabAreaOf } from "../../src/gpu/work-sources.js";

function bristleMark(bristles: number): Item & { k: "mark" } {
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the dab model reads only the stroke's samples, width, linear part and brush
  return { k: "mark", mark: { gpu: { prepared: { contours: [{ count: 100 }], width: 10 }, lin: [2, 0, 0, 2], brush: { kind: "bristle", bristles } } } } as unknown as Item & { k: "mark" };
}

test("1.5 bristles are charged as the 2 the GPU lays", () => {
  assert.equal(dabAreaOf(bristleMark(1.5)), dabAreaOf(bristleMark(2)));
  assert.ok(dabAreaOf(bristleMark(2)) > dabAreaOf(bristleMark(1)));
});
