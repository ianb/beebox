import assert from "node:assert/strict";
import { test } from "node:test";
import { cycle, hop, jiggle, wave, zigzag } from "../../../src/core/motion/wave.js";
import { clamp, hump, lerp, mod, remap, smoothstep } from "../../../src/core/motion/math.js";
import { span, within } from "../../../src/core/motion/span.js";

const near = (...args: [a: number, b: number, what: string]): void => {
  const [a, b, what] = args;
  assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);
};

test("a cycle counts passes and gives the phase, with a per-item offset", () => {
  assert.deepEqual(cycle(5, 2), { i: 2, t: 1, u: 0.5 });
  const c = cycle(1, 4, 0.5);
  assert.equal(c.i, 0);
  near(c.u, 0.75, "offset shifts the phase");
  assert.equal(cycle(-1, 4).i, -1, "before zero is pass -1");
  // 60 frames of 1/60 s land exactly on the next pass, not a hair before it.
  const t = 60 * (1 / 60) * 3;
  assert.equal(cycle(t, 1).i, 3);
  assert.equal(cycle(t, 1).u, 0);
  assert.throws(() => cycle(1, 0), /positive/);
});

test("waves start where they say, reach their extremes, and take a phase", () => {
  near(wave(0, 2), 0, "a sine starts halfway");
  near(wave(0.5, 2), 1, "a quarter period in it peaks");
  near(wave(0, 2, { lo: 10, hi: 20, phase: 0.75 }), 10, "three quarters of a phase puts it at the low point");
  near(zigzag(0, 4), -1, "a zigzag starts low");
  near(zigzag(2, 4), 1, "and peaks halfway");
  near(zigzag(-1, 4, { lo: 0, hi: 1 }), 0.5, "negative time is fine");
  near(hop(0, 1), 0, "a hop starts on the ground");
  near(hop(0.5, 1), 1, "and tops out halfway");
});

test("the numeric helpers", () => {
  assert.equal(clamp(1.5), 1);
  assert.equal(clamp(-3, -2, 2), -2);
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(remap(19.5, [18, 21], [0, 1]), 0.5);
  assert.equal(remap(30, [18, 21], [0, 100]), 100, "clamped");
  assert.equal(smoothstep(0, 10, 5), 0.5);
  assert.equal(mod(-1, 5), 4);
  near(hump(0.5), 1, "a hump peaks halfway");
  near(hump(1), 0, "and comes down");
});

test("a jiggle starts at rest, swings, and halves every half-life", () => {
  assert.equal(jiggle(-1, 1, 0.5), 0);
  assert.equal(jiggle(0, 1, 0.5), 0);
  near(jiggle(0.25, 1, 0.25), 0.5, "a quarter period in, one half-life down");
  near(jiggle(1.25, 1, 0.25), 0.5 ** 5, "five half-lives later, the same point of the swing");
  assert.throws(() => jiggle(1, 1, 0), /halfLife/);
});

test("a cycle and a span agree on which side of a boundary a moment falls", () => {
  for (const [t, period] of [[60 - 1e-10, 60], [60 - 1e-8, 60], [2 - 0.5e-9, 2], [0.4 - 1e-9, 0.4], [0.3, 0.1]] as const) {
    const c = cycle(t, period);
    assert.equal(within(t, span(c.i * period, period)), true, `${t} in pass ${c.i} of ${period}`);
  }
  assert.equal(cycle(0, 5e-10).i, 0, "a tiny period starts at pass 0");
});
