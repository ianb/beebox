import assert from "node:assert/strict";
import { test } from "node:test";
import { after, envelope, fade, local, progress, series, span, within } from "../../../src/core/motion/span.js";

test("a series lays spans end to end in the order written, with gaps and overlaps", () => {
  const day = series(1, [["wake", 2], ["breakfast", { dur: 3, gap: 0.5 }], ["post", { dur: 1, gap: -1 }]]);
  assert.deepEqual([day.wake.start, day.wake.end], [1, 3]);
  assert.deepEqual([day.breakfast.start, day.breakfast.end], [3.5, 6.5]);
  assert.deepEqual([day.post.start, day.post.end], [5.5, 6.5], "a negative gap overlaps the span before");
  assert.throws(() => series(0, [["a", 1], ["a", 2]]), /used twice/);
  assert.throws(() => series(0, [["__proto__", 1], ["__proto__", 2]]), /used twice/);
  const odd = series(0, [["__proto__", 1], ["b", 1]]);
  assert.deepEqual(Object.keys(odd), ["__proto__", "b"], "every name is an own key");
});

test("where two spans meet, the later one owns the instant, even when the sums miss in the last bit", () => {
  const a = span(0.1, 0.2); // ends at 0.30000000000000004
  const b = after(a, 1);
  for (const t of [0.3, a.end, 18 / 60]) {
    assert.equal(within(t, a), false, `${t} is not in the earlier span`);
    assert.equal(within(t, b), true, `${t} is in the later span`);
    assert.equal(progress(t, a), 1, "the earlier span is complete there");
    assert.equal(progress(t, b), 0, "the later span has not moved there");
  }
});

test("progress is 0 before, 1 from the end on, eased between; a zero-length span is done from its start", () => {
  const s = span(2, 4);
  assert.equal(progress(1, s), 0);
  assert.equal(progress(4, s), 0.5);
  assert.equal(progress(9, s), 1);
  assert.equal(progress(4, s, "in-quad"), 0.25);
  assert.equal(fade(4, s), 0.5);
  assert.equal(local(1, s), -1, "local time is not clamped");
  const z = span(3, 0);
  assert.equal(progress(2.9, z), 0);
  assert.equal(progress(3, z), 1);
  assert.throws(() => span(0, -1), /negative/);
});

test("an envelope rises over its start, holds, falls before its end, and is 0 outside", () => {
  const s = span(10, 4);
  const shape = { in: 1, out: 2 };
  assert.equal(envelope(9.9, s, shape), 0);
  assert.equal(envelope(10.5, s, shape), 0.5);
  assert.equal(envelope(11.5, s, shape), 1);
  assert.equal(envelope(13, s, shape), 0.5);
  assert.equal(envelope(14, s, shape), 0, "the end belongs to what comes after");
});
