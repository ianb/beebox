// The canonical raster transform (scene/turns.ts): ladder steps compared as represented values, a tolerance that
// keeps a fixed-scale turn on one step, the exact case, and the 2:1 eligibility limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Mat } from "../../src/scene/nodes.js";
import { stepScale, turnOf } from "../../src/scene/turns.js";

const turned = (...[s, angle]: [number, number]): Mat => [s * Math.cos(angle), s * Math.sin(angle), -s * Math.sin(angle), s * Math.cos(angle), 0, 0];

test("a placement exactly on a step is exact; turned, it maps to that same step at ratios 1 and 2", () => {
  for (const ratio of [1, 2]) {
    for (const k of [-4, -2, -1, 0, 1, 2, 4, 5]) {
      const s = stepScale(k, ratio);
      assert.deepEqual(turnOf([s, 0, 0, s, 7, 9], ratio), { kind: "exact" }, `step ${k} at ratio ${ratio}, unturned`);
      for (const angle of [1e-9, 0.3, Math.PI / 2, 2.5]) {
        assert.deepEqual(turnOf(turned(s, angle), ratio), { kind: "canonical", scale: s, step: k }, `step ${k} at ratio ${ratio}, turned ${angle}`);
      }
    }
  }
  assert.deepEqual(turnOf([2, 0, 0, 2, 0, 0], 2), { kind: "exact" }, "the identity at ratio 2");
  assert.deepEqual(turnOf([1, 0, 0, 1, 0, 0], 2), { kind: "exact" }, "half scale at ratio 2 is a step");
});

test("just around a step: within the tolerance stays on it, past it takes the next", () => {
  for (const ratio of [1, 2]) {
    const s = stepScale(2, ratio);
    const at = (...[x, angle]: [number, number?]): number => {
      const t = turnOf(turned(x, angle ?? 0.2), ratio);
      assert.equal(t.kind, "canonical");
      return t.kind === "canonical" ? t.step : NaN;
    };
    assert.equal(at(s * (1 + 5e-7)), 2, "a hair over the step, inside the tolerance");
    assert.equal(at(s * (1 - 1e-9)), 2, "a hair under");
    assert.equal(at(s * (1 + 1e-5)), 3, "past the tolerance");
    assert.equal(at(stepScale(1, ratio) * (1 + 1e-5)), 2, "just past the step below");
    // A fixed scale on a step, turned through many angles, never leaves it, though rotation adds floating-point noise.
    for (let i = 1; i < 400; i++) assert.equal(at(s, i * 0.0157), 2, `turned ${i * 0.0157}`);
  }
});

test("a placement more than 2:1 uneven, or singular, keeps its exact transform; within 2:1 takes a step", () => {
  assert.deepEqual(turnOf([1, 0, 0, 0.49, 0, 0], 1), { kind: "uneven" });
  assert.deepEqual(turnOf([1, 0, 0, 0.01, 0, 0], 1), { kind: "uneven" });
  assert.deepEqual(turnOf([1, 0, 0, 0, 0, 0], 1), { kind: "uneven" });
  assert.deepEqual(turnOf([2, 0, 0, 1, 0, 0], 1), { kind: "canonical", scale: 2, step: 4 });
  // A skew of tan 0.4: singular values about 1.22 and 0.82.
  const skew = turnOf([1, 0, Math.tan(0.4), 1, 0, 0], 1);
  assert.equal(skew.kind, "canonical");
  // A strong skew is uneven.
  assert.deepEqual(turnOf([1, 0, Math.tan(1.2), 1, 0, 0], 1), { kind: "uneven" });
});
