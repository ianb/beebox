import assert from "node:assert/strict";
import { test } from "node:test";
import { spring, springSettle, springStep } from "../../../src/core/motion/spring.js";

const CONFIGS = [{}, { bounce: 0 }, { bounce: 0.6 }, { bounce: -0.5 }, { bounce: 0.3, visualDuration: 1 }, { bounce: 0.2, velocity: 4 }, { bounce: 0, velocity: -3 }, { bounce: -0.5, velocity: 8 }];

test("a spring starts at 0, overshoots only when it bounces, and settles on 1", () => {
  for (const cfg of CONFIGS) {
    assert.equal(spring(0, cfg), 0, "0 at the start");
    assert.ok(Math.abs(spring(30, cfg) - 1) < 1e-9, `settled at 30 s: ${JSON.stringify(cfg)}`);
  }
  const peak = (cfg: object): number => Math.max(...Array.from({ length: 600 }, (_, i) => spring(i / 120, cfg)));
  assert.ok(peak({ bounce: 0.6 }) > 1.2, "a bouncy spring overshoots");
  assert.ok(peak({ bounce: 0 }) <= 1 + 1e-12, "a critically damped spring does not");
  assert.ok(peak({ bounce: -0.5 }) <= 1 + 1e-12, "an overdamped one does not");
});

test("after springSettle the spring never leaves the settled band", () => {
  for (const cfg of CONFIGS) {
    const s = springSettle(cfg);
    for (let t = s; t < s + 5; t += 1 / 240) assert.ok(Math.abs(spring(t, cfg) - 1) <= 0.001 + 1e-9, `${JSON.stringify(cfg)} at ${t}`);
  }
  assert.ok(springSettle({ bounce: 0.7 }) > springSettle({ bounce: 0.1 }), "bouncier springs take longer to settle");
});

test("a spring that cannot settle, or has no duration, is an error", () => {
  assert.throws(() => spring(1, { bounce: 1 }), /bounce/);
  assert.throws(() => spring(1, { bounce: -1 }), /bounce/);
  assert.throws(() => spring(1, { visualDuration: 0 }), /visualDuration/);
  assert.throws(() => springSettle({ velocity: Number.NaN }), /velocity/);
});

test("springs near the ends of the bounce range still report a true settle time", () => {
  for (const cfg of [{ bounce: 0.999 }, { bounce: -0.999 }, { bounce: -0.999999999 }]) {
    const s = springSettle(cfg);
    assert.ok(Number.isFinite(s) && s > 0, `${JSON.stringify(cfg)}: ${s}`);
    for (const k of [1, 1.5, 3]) assert.ok(Math.abs(spring(s * k, cfg) - 1) <= 0.001 + 1e-9, `${JSON.stringify(cfg)} settled at ${s * k}`);
  }
});

test("springStep follows the closed form step by step, keeps its velocity when re-aimed, and settles", () => {
  const cfg = { bounce: 0.3, visualDuration: 0.4 };
  let s = { x: 0, v: 0 };
  for (let i = 1; i <= 30; i++) {
    s = springStep(s, { ...cfg, target: 1 }, 1 / 60);
    assert.ok(Math.abs(s.x - spring(i / 60, cfg)) < 1e-9, `step ${i} matches spring()`);
  }
  const before = s.v;
  const reaimed = springStep(s, { ...cfg, target: -5 }, 1e-9);
  assert.ok(Math.abs(reaimed.v - before) < 1e-3, "a new target does not jolt the velocity");
  for (let i = 0; i < 600; i++) s = springStep(s, { ...cfg, target: -5 }, 1 / 60);
  assert.ok(Math.abs(s.x + 5) < 1e-6 && Math.abs(s.v) < 1e-6, "settles on the new target");
});
