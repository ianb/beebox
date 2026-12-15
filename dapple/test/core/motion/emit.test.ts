// emit: a closed form of time. The window of birth indices must agree with a scan of every birth, and its edges must not
// lose or add a particle to rounding.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import { emit } from "../../../src/core/motion/emit.js";
import type { Emitter, Particle } from "../../../src/core/motion/emit.js";
import { hash } from "../../../src/core/random.js";

const base: Emitter = { seed: 7, from: [100, 100], rate: 30, life: [0.5, 1.5], speed: [20, 80] };
const refused = (e: unknown): boolean => e instanceof SketchUsageError && /^Figure API misuse: emit: /.test(e.message);

test("emitter angle, spread and heading are degrees", () => {
  const particles = emit({ seed: 7, from: [0, 0], burst: 10, life: 2, speed: 10, angle: 90, spread: 20 }, 1);
  for (const p of particles) {
    assert.ok(p.heading >= 80 && p.heading <= 100);
    assert.ok(p.y > 9.8);
  }
});

test("the same config and t give equal lists; a particle keeps its id, r and birth point between frames", () => {
  assert.deepEqual(emit(base, 3.3), emit(base, 3.3));
  const still = { ...base, speed: 0 };
  const now = new Map(emit(still, 3).map((p) => [p.id, p]));
  for (const later of emit(still, 3.1)) {
    const was = now.get(later.id);
    if (was === undefined) continue;
    assert.deepEqual([later.r, later.x, later.y], [was.r, was.x, was.y], `particle ${later.id}`);
  }
  assert.ok(now.size > 10);
});

test("a burst at start 2: none at 1.9, all at 2; nothing alive after stop plus the longest life", () => {
  const burst: Emitter = { seed: 1, from: [0, 0], burst: 40, start: 2, life: [0.4, 0.8], speed: [80, 200] };
  assert.deepEqual(emit(burst, 1.9), []);
  assert.equal(emit(burst, 2).length, 40);
  assert.deepEqual(emit(burst, 2.8), []);
  assert.deepEqual(emit({ ...base, stop: 5 }, 5 + 1.5), []);
});

/** Every birth from 0 up to t, kept by the same rule: the reference the window must match. */
function brute(c: Emitter & { rate: number }, t: number): number[] {
  const ids: number[] = [];
  const start = c.start ?? 0;
  for (let i = 0; start + i / c.rate <= t; i++) {
    const born = start + i / c.rate;
    if (c.stop !== undefined && born >= c.stop) break;
    const [lo, hi] = typeof c.life === "number" ? [c.life, c.life] : c.life;
    if (t - born < lo + (hi - lo) * hash(i, 1, c.seed)) ids.push(i);
  }
  return ids;
}

test("the window equals a scan of every birth, over a grid of t", () => {
  const configs = [{ ...base, rate: 30 }, { ...base, rate: 7, start: 0.3, stop: 4.1 }, { ...base, rate: 13, life: 0.25 }] as const;
  for (const c of configs) {
    for (let k = 0; k <= 300; k++) {
      const t = k / 47;
      assert.deepEqual(emit(c, t).map((p: Particle) => p.id), brute(c, t), `rate ${c.rate} at t ${t}`);
    }
  }
});

test("edges: a birth exactly at t is alive; a birth exactly at stop is not", () => {
  const seven: Emitter = { seed: 3, from: [0, 0], rate: 7, life: 0.1, speed: 0 };
  assert.ok(emit(seven, 61 / 7).some((p) => p.id === 61 && p.age === 0));
  const stopped: Emitter = { seed: 3, from: [0, 0], rate: 100, stop: 0.07, life: 1, speed: 0 };
  assert.ok(!emit(stopped, 0.07).some((p) => p.id === 7));
  assert.equal(emit(stopped, 0.07).length, 7);
});

test("huge times: a rate is refused, not hung; a burst at 2 ** 53 is alive", () => {
  assert.throws(() => emit({ seed: 1, from: [0, 0], rate: 4, life: 1, speed: 0 }, 2 ** 54), refused);
  assert.equal(emit({ seed: 1, from: [0, 0], burst: 3, start: 2 ** 53, life: 1, speed: 0 }, 2 ** 53).length, 3);
});

test("gravity: a speed-0 particle falls half g t² in a second; heading follows the velocity", () => {
  const [p] = emit({ seed: 1, from: [10, 20], burst: 1, life: 2, speed: 0, gravity: [0, 100] }, 1);
  assert.ok(p !== undefined);
  assert.deepEqual([p.x, p.y], [10, 70]);
  assert.equal(p.heading, 90);
  assert.equal(p.u, 0.5);
});

test("a moving source: each particle starts where the source was at its birth", () => {
  const [p] = emit({ seed: 1, from: (born) => [born * 10, 0], burst: 1, start: 3, life: 2, speed: 0 }, 4);
  assert.deepEqual([p?.x, p?.y], [30, 0]);
});

test("bad configs are refused at the call", () => {
  const bad: unknown[] = [
    { ...base, rate: 1000, life: 20 },
    { rate: undefined, burst: 2.5 },
    { burst: 3 },
    { rate: undefined },
    { ...base, life: 0 },
    { ...base, speed: [-1, 2] },
    { ...base, life: [1] },
    { ...base, from: [0] },
    { ...base, gravity: [0, Number.NaN] },
  ];
  for (const c of bad) assert.throws(() => emit(Object.assign({}, base, c), 1), refused, JSON.stringify(c));
  assert.throws(() => emit(base, Number.NaN), refused);
});

test("a stop bounds the budget and keeps a birth that rounding would lose", () => {
  assert.equal(emit({ seed: 1, from: [0, 0], rate: 2000, life: 10, stop: 0.01, speed: 0 }, 0.005).length, 11, "births 0 to 10");
  assert.deepEqual(emit({ seed: 1, from: [0, 0], rate: 1, life: 1, start: -1, stop: 1e-16, speed: 0 }, 0).map((p) => p.id), [1]);
});

test("a fixed from is checked before any particle is alive", () => {
  const short: readonly [number, number] = JSON.parse("[0]");
  assert.throws(() => emit({ seed: 1, from: short, burst: 1, start: 2, life: 1, speed: 0 }, 0), refused);
});

test("a birth that rounding lets in at a stop cannot take the live count past 10,000", () => {
  assert.throws(() => emit({ seed: 1, from: [0, 0], rate: 10000, life: 2, start: -1, stop: 1e-16, speed: 0 }, 0), refused);
});
