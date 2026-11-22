// The shader effect's source handling (scene/shader-source.ts): what the check
// refuses and on which line, where the loop guard goes and what it returns,
// and the inputs' storage layout.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import { MAX_SHADER_CHARS, checkShaderCode, guardLoops, inputLayout } from "../../src/scene/shader-source.js";

const SHADE = "fn shade(px: Pixel) -> vec3f { return px.color.rgb; }";

const refused = (code: string, message: RegExp): void => {
  assert.throws(() => checkShaderCode(code), (e: unknown) => e instanceof SketchUsageError && message.test(e.message));
};

test("the check refuses each construct with its line in the shader text", () => {
  refused(`${SHADE}\n@group(0) @binding(0) var<uniform> u: f32;`, /code line 2: `@group` is not allowed/);
  refused(`enable f16;\n${SHADE}`, /code line 1: `enable` is not allowed/);
  refused(`override k: f32 = 1.0;\n${SHADE}`, /line 1: `override`/);
  refused(`${SHADE}\nvar<workgroup> w: f32;`, /line 2: `var<workgroup>` is not allowed/);
  refused(`${SHADE}\n\nfn t(x: texture_2d<f32>) {}`, /line 3: `texture_2d` is not allowed/);
  refused("fn shade(px: Pixel) -> vec3f {\n  let d = fwidthFine(px.pos.x);\n  return vec3f(d);\n}", /line 2: `fwidthFine` is not allowed: derivatives/);
  refused("fn shade(px: Pixel) -> vec3f {\n  if (px.color.a < 0.5) { discard; }\n  return vec3f(0.0);\n}", /line 2: `discard` is not allowed/);
  refused(`const cl_k = 1.0;\n${SHADE}`, /line 1: `cl_k`: names starting with `cl_` are reserved/);
  refused("fn shadow(px: Pixel) -> vec3f { return vec3f(0.0); }", /must define `fn shade\(px: Pixel\) -> vec3f`/);
  refused(`${SHADE}${" ".repeat(MAX_SHADER_CHARS)}`, /characters; the most is 16384/);
  checkShaderCode(`var<private> seed: u32;\n${SHADE}`);
});

test("comments are skipped, nested block comments too, and keep line numbers", () => {
  checkShaderCode(`// @binding in a comment\n/* outer /* inner dpdx */ still a comment discard */\n${SHADE}`);
  refused(`/* one\n two\n */ @group(0)\n${SHADE}`, /code line 3: `@group`/);
});

test("the guard goes at the start of each loop body, on its line, returning the function's type", () => {
  const code = [
    "fn fbm(p: vec2f) -> f32 {",
    "  var s = 0.0;",
    "  for (var i = 0; i < min(5, i32(p.x)); i++) { s += f32(i); }",
    "  while (s > 1.0) { s *= 0.5; }",
    "  return s;",
    "}",
    "fn tap(x: f32) {",
    "  loop { if (x > 0.0) { break; } }",
    "}",
    "fn four() -> array<f32, 4> { loop { return array<f32, 4>(); } }",
  ].join("\n");
  const out = guardLoops(code).split("\n");
  assert.equal(out.length, 10, "no line breaks added");
  assert.equal(out[2], "  for (var i = 0; i < min(5, i32(p.x)); i++) { if (cl_step()) { return f32(); } s += f32(i); }");
  assert.equal(out[3], "  while (s > 1.0) { if (cl_step()) { return f32(); } s *= 0.5; }");
  assert.equal(out[7], "  loop { if (cl_step()) { return; } if (x > 0.0) { break; } }");
  assert.equal(out[9], "fn four() -> array<f32, 4> { loop { if (cl_step()) { return array<f32, 4>(); } return array<f32, 4>(); } }");
});

test("nested loops each get a guard; a loop inside `continuing` breaks instead of returning", () => {
  const code = "fn f() -> f32 { loop { for (var j = 0; j < 3; j++) { } continuing { for (var k = 0; k < 2; k++) { } break if true; } } }";
  assert.equal(guardLoops(code), "fn f() -> f32 { loop { if (cl_step()) { return f32(); } for (var j = 0; j < 3; j++) { if (cl_step()) { return f32(); } } continuing { for (var k = 0; k < 2; k++) { if (cl_step()) { break; } } break if true; } } }");
});

test("a word `for` in a comment is not a loop", () => {
  assert.equal(guardLoops("fn f() { /* for { */ let x = 1; }"), "fn f() { /* for { */ let x = 1; }");
});

test("inputs: storage alignment, struct size rounded to its widest member, values packed at their offsets", () => {
  const layout = inputLayout({ a: 1, b: [2, 3, 4], c: 5, d: [6, 7] });
  assert.equal(layout.struct, "struct Inputs { a: f32, b: vec3f, c: f32, d: vec2f }");
  assert.equal(layout.size, 48);
  const packed = layout.pack({ a: 1, b: [2, 3, 4], c: 5, d: [6, 7] });
  assert.deepEqual([...packed], [1, 0, 0, 0, 2, 3, 4, 5, 6, 7, 0, 0]);
  assert.equal(inputLayout(undefined).size, 4);
  assert.equal(inputLayout({}).struct, "struct Inputs { cl_pad: f32 }");
  assert.equal(inputLayout({ v: [1, 2, 3, 4], x: 1 }).size, 32);
});

test("a line comment ends at CR too; non-ASCII text and declarations of the wrapper's names are refused", () => {
  refused(`// note\r@group(0) var<uniform> u: f32;\n${SHADE}`, /code line 1: character U\+000D is not allowed: .*LF or CRLF/);
  assert.equal(guardLoops("fn f() -> f32 { // x\rloop { return 1.0; } }"), "fn f() -> f32 { // x\rloop { if (cl_step()) { return f32(); } return 1.0; } }");
  checkShaderCode(`// crlf\r\n${SHADE}`);
  checkShaderCode("fn shade(px: Pixel) -> vec3f { let floor = 0.5; return vec3f(floor); }");
  refused(`const atomic = 1u;\n${SHADE}`, /`atomic` cannot be declared:/);
  refused("fn shade(px: Pixel) -> vec3f {\n  let vec3f = px.color.rgb;\n  loop { break; }\n  return vec3f;\n}", /line 2: `vec3f` cannot be declared:/);
  refused(`fn éloop() {}\n${SHADE}`, /code line 1: character U\+00E9 is not allowed/);
  refused(`fn floor(x: vec2f) -> vec2f { return x + 1.0; }\n${SHADE}`, /line 1: `floor` cannot be declared at module scope/);
  refused(`alias vec4f = vec4<f32>;\n${SHADE}`, /`vec4f` cannot be declared:/);
  refused(`var<private> textureLoad: f32;\n${SHADE}`, /`textureLoad` cannot be declared/);
  checkShaderCode("fn shade(px: Pixel) -> vec3f { return vec3f(floor(px.pos.x)); }");
});
