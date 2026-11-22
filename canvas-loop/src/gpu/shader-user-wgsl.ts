// The WGSL around an author's shader effect (BRUSHES.md "Your own shader"):
// the prelude (the effect record, the layer, `Pixel`, the iteration counter),
// then the inputs struct and the guarded code, then the entry point. The
// entry point skips transparent pixels and keeps alpha, as fxMatrix does
// (shader-fx.ts), so the effect never paints where the group did not.
// Record v[1] = device→local (a, b, c, d), v[2] = (e, f, local units per
// device pixel, testing-mode flag slot). Internal names start with `cl_`.

/** Loop iterations per pixel, all loops together, before every loop returns at its next iteration. */
export const ITERATION_LIMIT = 256;

const prelude = (testing: boolean): string => `struct cl_Fx { v: array<vec4f, 10> };
@group(0) @binding(0) var<storage, read> cl_fx: array<cl_Fx>;
@group(0) @binding(1) var<storage, read> inputs: Inputs;
@group(1) @binding(0) var cl_t0: texture_2d<f32>;
${testing ? "@group(2) @binding(0) var<storage, read_write> cl_flags: array<atomic<u32>>;" : ""}
struct Pixel { color: vec4f, pos: vec2f, size: f32 };
var<private> cl_n: u32;
fn cl_step() -> bool { cl_n += 1u; return cl_n > ${ITERATION_LIMIT}u; }
fn cl_nan(x: f32) -> bool { return (bitcast<u32>(x) & 0x7fffffffu) > 0x7f800000u; }
struct cl_V { @builtin(position) pos: vec4f };
@vertex fn cl_vs(@builtin(vertex_index) vi: u32) -> cl_V {
  let f = cl_fx[0];
  var c = array(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));
  let p = (f.v[0].xy + c[vi] * f.v[0].zw) / f.v[9].xy;
  var o: cl_V; o.pos = vec4f(p.x * 2 - 1, 1 - p.y * 2, 0, 1); return o;
}
`;

const entry = (testing: boolean): string => `
@fragment fn cl_fs(@builtin(position) q: vec4f) -> @location(0) vec4f {
  let f = cl_fx[0];
  let s = textureLoad(cl_t0, vec2i(floor(q.xy)), 0);
  if (s.a <= 0.0) { return vec4f(0.0); }
  let t = f.v[1];
  var px: Pixel;
  px.color = vec4f(s.rgb / s.a, s.a);
  px.pos = vec2f(t.x * q.x + t.z * q.y + f.v[2].x, t.y * q.x + t.w * q.y + f.v[2].y);
  px.size = f.v[2].z;
  var c = shade(px);
  for (var i = 0; i < 3; i++) { if (cl_nan(c[i])) { c[i] = 0.0; } }
  ${testing ? "if (cl_n > " + String(ITERATION_LIMIT) + "u) { atomicOr(&cl_flags[u32(f.v[2].w)], 1u); }" : ""}
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)) * s.a, s.a);
}
`;

/** Lines before the author's line 1: the prelude, then the inputs struct (one line). */
export const HEADER_LINES = prelude(false).split("\n").length;

/** The whole module for `source` (the inputs struct line, then the guarded code). */
export function moduleText(source: string, testing: boolean): string {
  return prelude(testing) + source + entry(testing);
}
