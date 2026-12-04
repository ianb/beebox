import assert from "node:assert/strict";
import { test } from "node:test";
import { gray, MAX_PALETTE, ramp, rampShader, SHADER_CHAR_LIMIT, snapShader } from "../../src/core/pixel.js";
import { MAX_SHADER_CHARS } from "../../src/scene/shader-source.js";
import { ITERATION_LIMIT } from "../../src/gpu/shader-user-wgsl.js";
import { checkShaderCode } from "../../src/scene/shader-source.js";

const WATER = ramp({ dark: 0.4, light: 0.76, chroma: 0.035, hue: 195 });

test("ramp: steps from dark to light, evenly, darks toward the cool hue and lights toward the warm one", () => {
  assert.equal(WATER.length, 10);
  assert.equal(WATER[0]?.[0], 0.4);
  assert.ok(Math.abs((WATER[9]?.[0] ?? 0) - 0.76) < 1e-12);
  for (let i = 1; i < WATER.length; i++) assert.ok((WATER[i]?.[0] ?? 0) > (WATER[i - 1]?.[0] ?? 1), `lightness rises at step ${i}`);
  // 195 turned 0.28 of the way toward 275 at the dark end; 0.22 toward 85 at the light end.
  assert.ok(Math.abs((WATER[0]?.[2] ?? 0) - (195 + 80 * 0.28)) < 1e-9, `dark hue ${WATER[0]?.[2]}`);
  assert.ok(Math.abs((WATER[9]?.[2] ?? 0) - (195 - 110 * 0.22)) < 1e-9, `light hue ${WATER[9]?.[2]}`);
  assert.equal(ramp({ dark: 0.2, light: 0.8, chroma: 0.1, hue: 30, steps: 4 }).length, 4);
});

test("ramp refuses a reversed range, a fractional step count and non-finite numbers", () => {
  assert.throws(() => ramp({ dark: 0.8, light: 0.2, chroma: 0.1, hue: 30 }), /dark \(0.8\) must be below light/u);
  assert.throws(() => ramp({ dark: 0.2, light: 0.8, chroma: 0.1, hue: 30, steps: 2.5 }), /whole number/u);
  assert.throws(() => ramp({ dark: 0.2, light: 0.8, chroma: Number.NaN, hue: 30 }), /finite/u);
});

test("the shaders pass the engine's own shader check, and their limits match the engine's", () => {
  assert.equal(SHADER_CHAR_LIMIT, MAX_SHADER_CHARS);
  assert.ok(MAX_PALETTE < ITERATION_LIMIT, "the snap loop fits under the per-pixel iteration limit");
  checkShaderCode(rampShader(WATER, { speckle: 0.1, light: "0.04 * sin(p.y * 0.6 - inputs.time * 6.2832)" }));
  checkShaderCode(snapShader(WATER));
  const big = Array.from({ length: MAX_PALETTE }, (_, i) => [0.2 + (0.6 * i) / MAX_PALETTE, 0.05, (i * 37) % 360] as const);
  checkShaderCode(snapShader(big));
});

test("rampShader splices the light expression and helpers, and sizes the ramp array", () => {
  const code = rampShader(WATER, { light: "wave(p)", helpers: "fn wave(p: vec2f) -> f32 { return 0.0; }" });
  assert.match(code, /array<vec3f, 10>/u);
  assert.match(code, /px\.color\.r \+ \(wave\(p\)\)/u);
  assert.match(code, /fn wave\(p: vec2f\)/u);
});

test("the generators refuse what would draw wrong: empty or oversized palettes, out-of-range options, over-long code", () => {
  assert.throws(() => snapShader([]), /at least one color/u);
  const tooMany = Array.from({ length: MAX_PALETTE + 1 }, () => [0.5, 0, 0] as const);
  assert.throws(() => snapShader(tooMany), /the most is 240/u);
  assert.throws(() => rampShader(WATER, { speckle: 2 }), /0\.\.1/u);
  assert.throws(() => rampShader(WATER, { helpers: "x".repeat(SHADER_CHAR_LIMIT) }), /characters/u);
});

test("gray writes a CSS gray, clamped", () => {
  assert.equal(gray(0.5), "rgba(128,128,128,1)");
  assert.equal(gray(2, 0.4), "rgba(255,255,255,0.4)");
});

test("ramp hues wrap: a hue past 360 gives the same ramp, and a non-finite lean is refused", () => {
  const a = ramp({ dark: 0.3, light: 0.7, chroma: 0.1, hue: 30 });
  const b = ramp({ dark: 0.3, light: 0.7, chroma: 0.1, hue: 1110 });
  assert.deepEqual(b.map((c) => c[2].toFixed(9)), a.map((c) => c[2].toFixed(9)));
  assert.ok((a[0]?.[2] ?? 0) > 300, `30 leans back past 0 toward 275: ${a[0]?.[2]}`);
  assert.throws(() => ramp({ dark: 0.3, light: 0.7, chroma: 0.1, hue: 30, coolHue: Infinity }), /finite/u);
});
