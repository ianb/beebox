// Your own shader: a paper-and-pigment pass written in WGSL over a washed dusk
// scene. The dusk level comes from the model and the canvas size from the
// figure, both through `inputs`; the shader text never changes, so it compiles
// once. Linked from docs/effect-shader.md.
import type { Wake, AcceptsDecl, DeepReadonly, Drawing, Msg, RootDrawing, UpdateTools, Vec2, DrawTools } from "@ianb/dapple";

export const accepts = { time: "request" } as const satisfies AcceptsDecl;

export const size = { width: 480, height: 320 };

export interface Model {
  dusk: number;
}

export function init(_u: UpdateTools<typeof accepts>): Model {
  return { dusk: 0 };
}

export function wake(model: DeepReadonly<Model>): Wake {
  return model.dusk === 1 ? "never" : "next";
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, _u: UpdateTools<typeof accepts>): Model {
  // Day to dusk over 120 ticks, then the same model: nothing redraws.
  const dusk = 0.5 - 0.5 * Math.cos((Math.min(msg.tick, 120) / 120) * Math.PI);
  return dusk === model.dusk ? model : { dusk };
}

const PIGMENT = /* wgsl */ `
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  var s = 0.0; var a = 0.5; var q = p;
  for (var i = 0; i < 5; i++) { s += a * noise(q); q *= 2.0; a *= 0.5; }
  return s;
}
fn shade(px: Pixel) -> vec3f {
  let load = 0.8 + 0.4 * fbm(px.pos / 45.0);          // uneven pigment
  let grain = hash(floor(px.pos / 1.5));                // granulation
  let uv = px.pos / inputs.size - 0.5;
  let vignette = 1.0 - 0.6 * dot(uv, uv);
  var c = px.color.rgb * load - 0.05 * grain;
  c = mix(c, c * inputs.tint, inputs.dusk);             // the evening cools and darkens
  return mix(vec3f(1.0, 0.96, 0.88), c, 0.9) * vignette; // warm paper shows through
}
`;

const HILLS: Vec2[] = [[0, 210], [90, 170], [200, 195], [300, 150], [400, 185], [480, 165], [480, 320], [0, 320]];

function scene(d: DrawTools, dusk: number): Drawing {
  const sunY = 90 + 110 * dusk;
  return [
    d.rect(0, 0, 480, 320, { fill: d.linearGradient(0, 0, 0, 220, [[0, "#7fb3e0"], [1, "#f2c48a"]]) }),
    d.circle(360, sunY, 30, { fill: "#f6a04d" }),
    d.polygon(HILLS, { fill: "#5b7f4a" }),
    d.rect(0, 260, 480, 60, { fill: "#3f6a8c" }),
  ];
}

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  const shader = { code: PIGMENT, inputs: { dusk: model.dusk, size: [size.width, size.height], tint: [0.55, 0.45, 0.8] } };
  return d.group({ effects: { wash: { edges: 0.5, blotch: 0.3 }, shader } }, scene(d, model.dusk));
}
