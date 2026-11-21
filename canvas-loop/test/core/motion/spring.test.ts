import assert from "node:assert/strict";
import { test } from "node:test";
import { spring, springSettle } from "../../../src/core/motion/spring.js";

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
