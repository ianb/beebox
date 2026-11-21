import assert from "node:assert/strict";
import { test } from "node:test";
import { type EaseName, ease } from "../../src/core/ease.js";

const FAMILIES = ["sine", "quad", "cubic", "quart", "quint", "expo", "circ", "back", "elastic", "bounce"] as const;
const NAMES: EaseName[] = ["linear", "in", "out", "in-out", "step", "smooth", ...FAMILIES.flatMap((f) => [`in-${f}`, `out-${f}`, `in-out-${f}`] as const)];

test("every curve starts at 0 and ends at 1", () => {
  for (const name of NAMES) {
    assert.ok(Math.abs(ease(name, 0)) < 1e-12, `${name} at 0`);
    assert.ok(Math.abs(ease(name, 1) - 1) < 1e-12, `${name} at 1`);
  }
});

test("curves match their reference formulas inside the span", () => {
  assert.equal(ease("in-quad", 0.5), 0.25);
  assert.equal(ease("out-quad", 0.5), 0.75);
  assert.equal(ease("in-out-quad", 0.25), 0.125);
  assert.equal(ease("smooth", 0.25), 0.15625);
  assert.ok(Math.abs(ease("out-sine", 0.5) - Math.sin(Math.PI / 4)) < 1e-12);
  assert.equal(ease("in", 0.5), ease("in-cubic", 0.5), "the short names are the cubic curves");
  assert.ok(ease("out-back", 0.7) > 1, "out-back overshoots");
  assert.ok(Math.abs(ease("out-bounce", 1 / 2.75) - 1) < 1e-12, "out-bounce lands at its first bounce");
  // Reference values from easings.net's formulas.
  assert.ok(Math.abs(ease("in-out-back", 0.25) - -0.0996818) < 1e-6, "in-out-back's larger overshoot");
  assert.ok(Math.abs(ease("in-out-elastic", 0.25) - 0.0119694) < 1e-6, "in-out-elastic's longer period");
});

test("an unknown name is a usage error that lists the names", () => {
  // eslint-disable-next-line no-restricted-syntax -- testing the runtime check a typed caller can't reach
  assert.throws(() => ease("wobbly" as EaseName, 0.5), /not one of: .*in-out-elastic/);
});
