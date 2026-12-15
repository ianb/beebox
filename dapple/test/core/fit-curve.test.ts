// fitCurve: dense points to few smooth curves, split at real corners.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitCurve } from "../../src/core/fit-curve.js";
import type { PathCommand, Vec2 } from "../../src/core/paint.js";

/** The fitted curve as dense points, and the segment end points (where corners would be). */
function sample(cmds: readonly PathCommand[]): { pts: Vec2[]; ends: Vec2[]; beziers: number } {
  const pts: Vec2[] = [], ends: Vec2[] = [];
  let cur: Vec2 = [0, 0], beziers = 0;
  for (const c of cmds) {
    if (c[0] === "M") { cur = [c[1], c[2]]; pts.push(cur); ends.push(cur); }
    if (c[0] === "L") { cur = [c[1], c[2]]; pts.push(cur); ends.push(cur); }
    if (c[0] === "C") {
      beziers++;
      for (let k = 1; k <= 600; k++) {
        const t = k / 600, u = 1 - t;
        pts.push([u * u * u * cur[0] + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t * t * t * c[5], u * u * u * cur[1] + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6]]);
      }
      cur = [c[5], c[6]];
      ends.push(cur);
    }
  }
  return { pts, ends, beziers };
}
const nearest = (p: Vec2, pts: readonly Vec2[]): number => Math.min(...pts.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
/** A square's outline, sampled every `step` px along the top and right and every `step2` along the bottom and left. */
function square(step: number, step2: number): Vec2[] {
  const out: Vec2[] = [];
  for (let x = 0; x < 100; x += step) out.push([x, 0]);
  for (let y = 0; y < 100; y += step) out.push([100, y]);
  for (let x = 100; x > 0; x -= step2) out.push([x, 100]);
  for (let y = 100; y > 0; y -= step2) out.push([0, y]);
  return out;
}

test("a noisy circle becomes a few curves that keep every point within the tolerance", () => {
  const pts: Vec2[] = Array.from({ length: 240 }, (_, i) => { const a = (i / 240) * Math.PI * 2, r = 100 + Math.sin(i * 7.3) * 0.8; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const { pts: curve, beziers } = sample(fitCurve(pts, { closed: true, tolerance: 2 }));
  // a cubic follows about a quarter circle within 2 px at this radius; splitting at the worst point is not minimal, so allow three times that
  assert.ok(beziers <= 12, `${beziers} curves for a circle`);
  for (const p of pts) assert.ok(nearest(p, curve) <= 2.2, `point ${p} is ${nearest(p, curve)} from the curve`);
});

test("cornerAngle compares the turn in degrees", () => {
  const points = square(5, 5);
  const fit = (cornerAngle: number) => sample(fitCurve(points, { closed: true, cornerAngle, tolerance: 100 })).beziers;
  assert.equal(fit(80), 4);
  assert.ok(fit(100) < 4);
});

test("a square keeps its four corners, evenly or unevenly sampled", () => {
  for (const [step, step2] of [[2, 2], [1, 6]] as const) {
    const { ends } = sample(fitCurve(square(step, step2), { closed: true }));
    for (const c of [[0, 0], [100, 0], [100, 100], [0, 100]] as const) assert.ok(nearest(c, ends) < 1e-6, `corner ${c} is a segment end (steps ${step}, ${step2})`);
  }
});

test("a closed shape with a single corner keeps it and goes all the way round", () => {
  // a teardrop: a circle pinched to a point at the top
  const pts: Vec2[] = Array.from({ length: 200 }, (_, i) => { const a = (i / 200) * Math.PI * 2, k = Math.abs(Math.sin(a / 2)); return [Math.sin(a) * 60 * k, -Math.cos(a) * 80]; });
  const cmds = fitCurve(pts, { closed: true });
  const { ends, pts: curve } = sample(cmds);
  assert.equal(cmds.at(-1)?.[0], "Z");
  assert.ok(nearest([0, -80], ends) < 1e-6, "the tip is a segment end");
  for (const p of pts) assert.ok(nearest(p, curve) <= 2.7, `point ${p} is on the curve`);
});

test("a smooth closed outline stays smooth where it starts", () => {
  const pts: Vec2[] = Array.from({ length: 120 }, (_, i) => { const a = 0.7 + (i / 120) * Math.PI * 2; return [Math.cos(a) * 50, Math.sin(a) * 30]; });
  const cmds = fitCurve(pts, { closed: true });
  const first = cmds.find((c) => c[0] === "C"), last = cmds.findLast((c) => c[0] === "C");
  assert.ok(first?.[0] === "C" && last?.[0] === "C");
  const start = cmds[0];
  assert.ok(start?.[0] === "M");
  const out = Math.atan2(first[2] - start[2], first[1] - start[1]), back = Math.atan2(start[2] - last[4], start[1] - last[3]);
  assert.ok(Math.abs(Math.atan2(Math.sin(out - back), Math.cos(out - back))) < 0.05, "the tangent leaving the start matches the one arriving");
});

test("an open zigzag splits at its turn", () => {
  const pts: Vec2[] = [];
  for (let x = 0; x <= 100; x += 2) pts.push([x, 0]);
  for (let y = 2; y <= 100; y += 2) pts.push([100, y]);
  const { ends } = sample(fitCurve(pts));
  assert.ok(nearest([100, 0], ends) < 1e-6);
  assert.deepEqual(ends[0], [0, 0]);
  assert.deepEqual(ends.at(-1), [100, 100]);
});

test("a fit never strays far from its points, even when a refining step goes wrong", () => {
  // these four points once gave a curve whose middle was hundreds of thousands of pixels away (a Newton
  // step reversed the order of the two middle points and the fit still passed near each at its own parameter)
  const pts: Vec2[] = [[14, 10], [20, 5], [15, 13], [19, 17]];
  const { pts: curve } = sample(fitCurve(pts));
  for (const q of curve) assert.ok(q[0] > 0 && q[0] < 40 && q[1] > -10 && q[1] < 30, `curve point ${q} is near the input`);
  for (const p of pts) assert.ok(nearest(p, curve) <= 2.6, `point ${p} is on the curve`);
});

test("degenerate input gives no commands or a straight segment, never NaN", () => {
  assert.deepEqual(fitCurve([]), []);
  assert.deepEqual(fitCurve([[3, 3], [3, 3], [3, 3]], { closed: true }), []);
  assert.deepEqual(fitCurve([[0, 0], [0, 0], [10, 0]]), [["M", 0, 0], ["L", 10, 0]]);
  const odd = fitCurve([[0, 0], [5, 5], [5, 5], [Number.NaN, 1], [10, 0]]);
  for (const c of odd) for (const v of c.slice(1)) assert.ok(typeof v === "number" && Number.isFinite(v));
});
