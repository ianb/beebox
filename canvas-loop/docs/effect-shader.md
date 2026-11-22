# Your own shader
<!-- Produced from canvas-loop/facts/effect-shader.yaml at threshold topic; edit the base, not this file. -->

This file covers `effects: { shader }`: your own WGSL per pixel.

## The shader effect

`effects.shader` recolours each pixel the group drew with a WGSL function you
write. `code` defines `fn shade(px: Pixel) -> vec3f` and may define helper
functions, structs and constants:

```ts
const DUSK = `
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn shade(px: Pixel) -> vec3f {
  let grain = hash(floor(px.pos / 1.5));
  return mix(px.color.rgb, px.color.rgb * inputs.tint, inputs.dusk) - 0.05 * grain;
}`;
v.group({ effects: { shader: { code: DUSK, inputs: { dusk: model.dusk, tint: [0.55, 0.45, 0.8] } } } }, scene)
```

## Pixels, inputs and limits

- `px.color` is the pixel's colour (straight, alpha above 0), `px.pos` its
  centre in the group's coordinates, `px.size` the group's units per device
  pixel. Return straight RGB; it is clamped to 0..1.
- `inputs` are named numbers, or 2–4 numbers for `vec2f`–`vec4f` (a colour
  as `[r, g, b]`), at most 16. Read them as `inputs.<name>`.
- Changing values go in `inputs`, never into `code`: each new text compiles
  a pipeline and stalls a frame, and a run warns when the text keeps
  changing. There is no clock: pass time in as an input. Inside a picture,
  an input that changes goes in `deps` too.
- Alpha is kept: the shader cannot paint where the group drew nothing.
- Loops stop after 256 iterations per pixel, all loops together; a run warns
  naming the group. Not allowed: `@` attributes, bindings, textures,
  `discard`, derivatives (`dpdx`, `fwidth`), and names starting with `cl_`.
- A compile error names the group and the line. In a browser that cannot
  compile it, the group draws without the shader and the console says why.
- The work counters count one pass; the shader's own cost shows in
  `--timing` (`effect` GPU time).

Example: [`shader`](../src/examples/shader-tea.ts) — paper and pigment over a washed dusk scene.
