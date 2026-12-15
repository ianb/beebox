[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Pixel art
<!-- Produced from dapple/facts/pixel-art.yaml at threshold topic; edit the base, not this file. -->

Covers `/pixel`: `ramp`, `rampShader`, `snapShader`; `dapple animate`.

## The method

Pixel art in dapple is ordinary drawing at the final pixel size, then
enlarged. Set `size` to the art's logical size (say 360 × 270), draw with the usual
shapes, and let things move at fractional positions: a moving shape lands on
the grid a little differently each frame, as hand-animated pixel art does.
Then `dapple animate <out> --scale 4 --nearest` writes the frames enlarged with
hard pixels as one animated WebP.

Each material (water, stone, a coat, an umbrella) is one group whose shader
is `rampShader(ramp(...))`. Inside the group, draw only light: the material
in `gray(l)` (0 the darkest step, 1 the lightest), shadows as translucent
black, highlights as translucent white. The shader maps that gray to the
ramp's steps, so a shadow steps the surface down its own colors, cooler and
more saturated, instead of tinting it. Around everything, one group with
`snapShader(palette)` sends every pixel, antialiased edges and translucent
overlaps included, to the nearest palette color.

## A worked recipe

```ts
import { gray, ramp, rampShader, snapShader } from "@ianb/dapple/pixel";
const STONE = ramp({ dark: 0.36, light: 0.84, chroma: 0.025, hue: 290 });
const WATER = ramp({ dark: 0.4, light: 0.76, chroma: 0.035, hue: 195 });
const SUN = "0.09 - 0.2 * clamp(dot(p / vec2f(360.0, 270.0), vec2f(0.55, 0.45)), 0.0, 1.0)";
const STONE_FX = rampShader(STONE, { speckle: 0.14, light: SUN });
const WATER_FX = rampShader(WATER, { light: `${SUN} + 0.045 * sin(p.y * 0.62 - inputs.time * 6.2832 * 2.0)` });
const SNAP = snapShader([...STONE, ...WATER]);
// in draw: shaders made once at module level; only inputs change per tick
d.group({ effects: { shader: { code: SNAP } } }, [
  d.group({ effects: { shader: { code: WATER_FX, inputs: { time: t } } } }, d.rect(0, 0, 360, 120, { fill: gray(0.56) })),
  d.group({ effects: { shader: { code: STONE_FX } } }, [
    d.rect(0, 120, 360, 150, { fill: gray(0.6) }),
    d.clip([[0, 120], [360, 120], [360, 270], [0, 270]], d.group({ opacity: 0.42, effects: { blur: 2.5 } }, d.ellipse(200, 160, 38, 15, { fill: "#000" }))),
  ]),
])
```

## The `/pixel` helpers

- `ramp({ dark, light, chroma, hue, steps?, coolHue?, warmHue? })`: `steps`
  (default 10) OKLCH colors with lightness rising evenly from `dark` to
  `light`. The darks lean toward `coolHue` (275) and the lights toward
  `warmHue` (85); chroma peaks in the middle. Ten close steps read soft;
  five or six read bold.
- `rampShader(ramp, { speckle?, dither?, light?, helpers? })`: the material
  shader. `speckle` (0..1, default 0) moves that share of pixels one step up
  or down; `dither` (0..1, default 1) is how much of each step, centered on
  its edge, gets a fine 4 × 4 ordered blend with the next step (0 gives hard
  bands). `light` is a WGSL f32 expression in `p`, the pixel's floored
  position, added to the gray; it may read `inputs`, and `helpers` holds
  the WGSL functions it calls. The WGSL helpers `hash2(p)`, `ign(p)` and
  `bayer4(p)` are always defined. Import `WGSL_NOISE` for their source in
  your own shader. The module exports `RampSpec` and `RampShaderOptions`
  for typing ramp and shader settings.
- `snapShader(palette)`: at most `MAX_PALETTE` (240) colors.
- `gray(l, alpha?)`: the CSS gray for lighting `l`.
- `toSrgb(c)` from `/color`: an OKLCH color as sRGB `[r, g, b]`, 0..1, for
  shader constants.

## Edges

Three kinds of edge: shapes on whole-pixel coordinates (buildings,
furniture) give hard straight edges; curves and moving things land on
shifting stair-steps; softness comes from light (blurred shadows, gradients
in `light`), which the ramp turns into close steps with dither between them.

## Pitfalls

- A shader reads only its own pixel, so draw at the final pixel size:
  enlarging inside the figure would make every art pixel a block of shader
  pixels that cannot agree.
- Snapping keeps alpha and reaches only what is inside its group. A
  translucent artwork drawn outside it (rain, fog) stays off-palette, on
  purpose or not.
- A material whose base gray sits near the top of its ramp has no lighter
  step left: highlights and ripples drawn on it vanish. Keep bases near the
  middle (`gray(0.45)`–`gray(0.6)`).
- Make the shader code once, at module level. Values that change per tick
  (time, a wave's phase) go in `inputs`; a new code string each tick
  recompiles.
- A palette past 240 colors would run the snap loop into the 256-iteration
  limit; `snapShader` refuses it.

## Exporting an animation

`dapple animate <run-out-dir> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100]`
makes the frames of a `dapple run --ticks <loop> --every 1` into one looping
WebP (default `<dir>/animation.webp`). The run's `captures.json` preserves
the tick rate and the duration of held drawings. Missing timed positions
outside a hold are an error. For an untimed slideshow supply `--fps` to set
the rate of successive captures. For timed runs `--fps` sets playback when the
figure uses the tick number instead of `msg.t`. `--nearest` needs a
whole-number `--scale`; without it the enlargement is smoothed and `--scale`
may be fractional (0.5 halves). Quality 100, the default, is lossless; an
opaque lossless run stores each frame as the pixels that changed. A lower
`--quality` is lossy, through libwebp's own animation encoder, and about
the size `img2webp -lossy` writes. If the lossy encoder collapses the
animation to a still, the CLI warns and writes whole frames instead, which
can make the file larger. A run that ended in an error is refused.
Frames of 10 ms or less print a warning:
browsers show them for 100 ms, so lower `--fps`.
