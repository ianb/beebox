[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Print styles
<!-- Produced from dapple/facts/print-styles.yaml at threshold topic; edit the base, not this file. -->

Covers one `effects: { shader }` for worn ink and paper.

## The method

A printed look is flat inks on a paper color, worn by one shader. Draw flat
shapes in a few inks (four and a near-black read as hand-pulled), with
little or no outline: an edge is where one ink meets another. Put
everything, the paper too, in one group with
`effects: { shader: { code: PRINT } }`: the shader cannot paint where the
group drew nothing, so the paper is a rectangle drawn inside the group, not
the page behind it. The wear then sits on the stock, in the group's own
pixel coordinates (`px.pos`), and shapes move over it the way they would
over a printed sheet.

## Presets

Import `printShader` from `@ianb/dapple/pixel`. Set `const PRINT = printShader()`
for the reference shader below, also called `printShader("screen")`.
Try `printShader("light")` for small moving faces and hands. It makes
smaller patches of wear and leaves more ink in each speck. Both expect
paper near `#efe2c4`. Keep controls outside the printed group.

Check the flat drawing first at its intended size. A torn edge, an uneven
sleeve or a thumb overlapping a page gives the ink a shape. The shader
only changes the color at each pixel. Compare adjacent frames to see
whether a speck interrupts an eye or fingertip as it moves.

## The reference shader

```ts
const PRINT = `
fn h1(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2f(1.0, 0.0)), u.x), mix(h1(i + vec2f(0.0, 1.0)), h1(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn shade(px: Pixel) -> vec3f {
  let paper = vec3f(0.937, 0.886, 0.769);
  let c = px.color.rgb;
  let inked = smoothstep(0.03, 0.12, distance(c, paper));
  let blot = vn(px.pos / 34.0) * 0.55 + vn(px.pos / 7.0) * 0.45;
  let speck = h1(floor(px.pos / 1.7));
  let wear = clamp(smoothstep(0.7, 0.86, blot) * 0.42 + step(0.978, speck) * 0.6, 0.0, 0.8) * inked;
  var o = mix(c, paper, wear);
  o = o * (0.965 + 0.07 * vn(px.pos / 2.5));
  let fleck = step(0.997, h1(floor(px.pos / 2.4) + vec2f(7.0, 3.0)));
  return mix(o, vec3f(0.3, 0.24, 0.18), fleck * 0.45 * (1.0 - inked));
}`;
```
- `inked`: how far the pixel is from the paper color; bare paper is never worn.
- `blot`: two sizes of value noise; where it is high, ink did not take
  (the blotches of a dry screen).
- `speck`: single 1.7 px cells where the ink thinned: each adds 0.6 to
  the wear, which is capped at 0.8 and scaled by `inked`.
- The mottle multiplies every pixel by 0.965 to 1.035: uneven ink and stock.
- `fleck`: rare dark specks of grit on bare paper.

## Variants

The other prints are the same shader with other numbers. Only the screen
print has been used in a figure; the others are starting points:
- **Screen print:** as given. Blotches (the `blot` threshold 0.7 to 0.86,
  up to 42% paper) and specks.
- **Risograph:** finer grain (`speck` cells near 1 px, more of them), almost
  no blotch, and inks that overprint: give the inked shapes
  `blend: "multiply"`, so two inks crossing make a third color.
- **Offset (magazine) print:** the mottle and a little speck, no blotch.

Inks may also sit a few pixels off each other, as separately pulled screens
do: wrap each ink's shapes in its own fixed `d.group({ translate })`. It is a
particular look; use it on purpose.

## Pitfalls

- The shader's `paper` constant must be the drawn paper color, or the paper
  counts as ink and wears.
- An ink close to the paper (within the `inked` smoothstep's 0.03 to 0.12)
  barely wears; a cream ink on cream stock stays clean while the others
  wear.
- Drawn outside the group, a shape is not printed: it keeps clean edges and
  sits on top of the stock.
