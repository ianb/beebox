import assert from "node:assert/strict";
import { test } from "node:test";
import { blink, breath, gait, strike, sway, trail, walkGait } from "../../src/core/creature.js";
import { walk } from "../../src/core/motion/walk.js";

const near = (...args: [a: number, b: number, what: string]): void => {
  const [a, b, what] = args;
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);
};

test("a gait moves its legs only as the body moves, widest at contact and crossing at passing", () => {
  const at = (d: number) => gait({ distance: d, stepLength: 30, amp: 1 });
  near(at(0).legs[0], 1, "contact: one leg forward");
  near(at(0).legs[1], -1, "and the other back");
  near(at(15).legs[0], 0, "passing: legs together");
  near(at(30).legs[0], -1, "next contact: the other leg forward");
  near(at(3).bob, 0, "lowest just after contact");
  near(at(18).bob, 1, "highest at passing");
  assert.deepEqual(gait({ distance: 17, stepLength: 30, amp: 0 }).legs.map(Math.abs), [0, 0], "standing: no stride");
  assert.throws(() => gait({ distance: 0, stepLength: 0, amp: 1 }), /stepLength/);
});

test("on a walk, the stride grows after setting off and shrinks before arriving", () => {
  const w = walk([{ at: [0, 0] }, { at: [200, 0], wait: 1 }], { start: 0, speed: 100 });
  assert.equal(walkGait(w, 0.05, { stepLength: 30 }).amp < 0.5, true, "just set off");
  assert.equal(walkGait(w, 1, { stepLength: 30 }).amp, 1, "mid-walk");
  assert.equal(walkGait(w, 1.95, { stepLength: 30 }).amp < 0.5, true, "about to arrive");
  assert.equal(walkGait(w, 2.5, { stepLength: 30 }).amp, 0, "standing at the stop");
  assert.equal(walkGait(w, 1, { stepLength: 30 }).pose.distance, 100);
});

test("walkGait headings are degrees, including diagonal steps in either direction", () => {
  for (const sign of [-1, 1]) {
    const w = walk([{ at: [0, 0] }, { at: [sign * 50, 50 * Math.sqrt(3)] }], { start: 0, speed: 50 });
    const { heading } = walkGait(w, 1, { stepLength: 18 }).pose;
    near(heading, sign === 1 ? 60 : 120, "heading");
    near(Math.cos(heading * (Math.PI / 180)), sign / 2, "horizontal component");
  }
});

test("blinks are brief, irregular, sometimes double, and differ between faces", () => {
  const shut = (seed: number) => Array.from({ length: 6000 }, (_, i) => blink(i / 60, { seed }));
  const a = shut(1);
  const onsets = a.flatMap((v, i) => (v > 0 && (a[i - 1] ?? 0) === 0 ? [i / 60] : []));
  assert.ok(onsets.length > 25 && onsets.length < 40, `about one blink every 3.5 s, with some doubles: ${onsets.length} in 100 s`);
  const gaps = onsets.slice(1).map((t, i) => t - (onsets[i] ?? 0));
  assert.ok(Math.min(...gaps) < 0.5, "some doubles");
  assert.ok(new Set(gaps.map((g) => g.toFixed(1))).size > 10, "irregular gaps");
  assert.ok(Math.max(...a) > 0.95, "eyes shut fully");
  assert.notDeepEqual(shut(2).slice(0, 600), a.slice(0, 600), "another face blinks at other times");
  for (let t = -10; t < 10; t += 0.01) assert.ok(blink(t, { seed: 3, every: 1 }) >= 0, "negative and short-cell times are fine");
  assert.throws(() => blink(0, { seed: 1, every: 0.5 }), /every/);
});

test("breath draws in faster than it lets out; sway wanders within -1..1", () => {
  const b = Array.from({ length: 400 }, (_, i) => breath(i / 100, { seed: 0, period: 4 }));
  const rising = b.filter((v, i) => i > 0 && v > (b[i - 1] ?? 0)).length;
  assert.ok(rising > 140 && rising < 180, `about 40% of the breath is rising: ${rising} of 400`);
  for (let t = 0; t < 60; t += 0.05) assert.ok(Math.abs(sway(t, { seed: 2 })) <= 1);
  assert.notEqual(sway(10, { seed: 2 }), sway(10, { seed: 3 }));
});

test("a strike winds up, hangs, comes down past contact, recoils and settles", () => {
  near(strike(0).lift, 0, "starts at rest");
  near(strike(0.45).lift, 1, "top of the wind-up");
  assert.ok(strike(0.5).lift > 1, "hangs a hair higher");
  assert.ok(strike(0.68).lift < 0, "comes down past contact");
  assert.equal(strike(0.68).impact > 0.8, true, "impact at contact");
  assert.ok(strike(0.8).lift > 0.1, "recoils");
  near(strike(1).lift, 0, "settles");
  assert.equal(strike(0.4).impact, 0, "no impact during the wind-up");
});

test("a trail's links are where the head was, a lag apart", () => {
  const head = (t: number): [number, number] => [t * 10, 0];
  assert.deepEqual(trail(5, { head, links: 3, lag: 0.5 }), [[50, 0], [45, 0], [40, 0], [35, 0]]);
});

test("a planted foot holds still in the world while the body walks over it, then swings forward lifted", () => {
  const L = 20;
  const worldX = (d: number) => d + gait({ distance: d, stepLength: L, amp: 1 }).feet[0].x;
  // Foot 0 is planted for the first half of each two-step stride.
  for (let d = 0; d < 2 * L * 0.5; d += 1) {
    assert.equal(gait({ distance: d, stepLength: L, amp: 1 }).feet[0].planted, true);
    near(worldX(d), worldX(0), `planted at ${d}`);
  }
  const swing = gait({ distance: 1.5 * L, stepLength: L, amp: 1 }).feet[0];
  assert.equal(swing.planted, false);
  near(swing.lift, 1, "highest mid-swing");
  near(worldX(2 * L), worldX(0) + 2 * L, "it lands a stride further on");
  assert.ok(gait({ distance: 7, stepLength: L, amp: 1 }).feet.some((f) => f.planted), "one foot is always down");
});
