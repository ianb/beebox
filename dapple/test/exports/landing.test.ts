import assert from "node:assert/strict";
import { test } from "node:test";
import { landingFrame } from "@ianb/dapple/performance";

const clip = Object.freeze({ first: 2, gathered: 8, contact: 14, prepareTicks: 7 });

test("stretch the gather over the available flight and reserve the approach", () => {
  for (const duration of [9, 17, 81]) {
    const at = (elapsed: number) => landingFrame(clip, { elapsed, remaining: duration - elapsed });
    assert.equal(at(0), 2);
    assert.equal(at((duration - 7) / 2), 5);
    assert.equal(at(duration - 7), 8);
    assert.equal(at(duration - 4), 11);
    assert.equal(at(duration - 1), 14);
    assert.equal(at(duration), 14);
  }
});
test("ease a missed ledge and still reach a nearby surface", () => {
  assert.equal(landingFrame(clip, { elapsed: 8, remaining: 24, previous: 13 }), 12);
  assert.equal(landingFrame(clip, { elapsed: 9, remaining: 2, previous: 2 }), 8);
  assert.equal(landingFrame(clip, { elapsed: 10, remaining: 1, previous: 8 }), 14);
});
test("reject bad frame order, impossible times and previous frames outside this clip", () => {
  const timing = { elapsed: 0, remaining: 4 };
  assert.throws(() => landingFrame({ ...clip, first: 9 }, timing));
  assert.throws(() => landingFrame({ ...clip, prepareTicks: 1 }, timing));
  for (const invalid of [{ remaining: -1 }, { elapsed: NaN }, { previous: 1 }, { previous: 14.5 }]) {
    assert.throws(() => landingFrame(clip, { ...timing, ...invalid }));
  }
});
