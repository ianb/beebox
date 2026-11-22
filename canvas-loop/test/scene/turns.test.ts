// The canonical raster transform (scene/turns.ts): ladder steps compared as represented values, a tolerance that
// keeps a fixed-scale turn on one step, the exact case, and the 2:1 eligibility limit; and the reach a canonical
// layer's fixed region is drawn over (scene/bounds.ts `versionReach`).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing, View } from "../../src/core/tea.js";
import { versionReach } from "../../src/scene/bounds.js";
import type { Mat, PictureVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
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

/** The picture placed first in a recorded frame. */
function placedVersion(draw: (v: View) => Drawing): PictureVersion {
  const first = new SceneRecorder({ width: 100, height: 100 }).record(draw).scene.children[0];
  assert.ok(first?.kind === "place" && first.picture.kind === "picture", "the frame places a picture first");
  return first.picture;
}

test("a canonical layer's reach: a nested brush under a squash keeps its round tip, and mask artwork counts", () => {
  // A 40-wide ink stroke in a nested picture squashed to a tenth vertically: its tip is 40·√0.1 ≈ 12.6 tall.
  const squashed = placedVersion((v) => v.place(v.picture({ key: "outer" }, () => v.at({ scale: [1, 0.1] }, v.place(v.picture({ key: "inner" }, () => v.line(0, 0, 400, 0, { stroke: "#000", weight: 40, brush: "ink" })), 0, 0))), 0, 0));
  const r = versionReach(squashed, [1, 0, 0, 1, 0, 0]);
  assert.ok(r.y1 >= 40 * Math.sqrt(0.1) / 2 && r.y0 <= -40 * Math.sqrt(0.1) / 2, `reach ${JSON.stringify(r)} holds the round tip`);
  // Mask artwork that reaches past the body is read by the mask's own effects and smudges.
  const masked = placedVersion((v) => v.place(v.picture({ key: "masked" }, () => v.mask(v.rect(-50, 0, 200, 10, { fill: "#fff" }), v.rect(0, 0, 10, 10, { fill: "#000" }))), 0, 0));
  assert.ok(versionReach(masked, [2, 0, 0, 2, 0, 0]).x0 <= -100, "the artwork's extent, at scale 2");
});

test("a canonical layer's reach walks each nested version once per linear part", () => {
  // Twenty levels, each placing the level below twice: 2^20 visits (over half a second) without sharing.
  const deep = placedVersion((v) => {
    let pic = v.picture({ key: "leaf" }, () => v.rect(0, 0, 4, 4, { fill: "#000" }));
    for (let i = 0; i < 20; i++) {
      const below = pic;
      pic = v.picture({ key: `level${i}` }, () => [v.place(below, 0, 0), v.place(below, 0, 0)]);
    }
    return v.place(pic, 0, 0);
  });
  const t0 = performance.now();
  const r = versionReach(deep, [1.5, 0, 0, 1.5, 0, 0]);
  assert.ok(performance.now() - t0 < 100, "walked in under 100 ms");
  assert.deepEqual(r, { x0: 0, y0: 0, x1: 6, y1: 6 });
});
