# Pictures
<!-- Produced from canvas-loop/facts/draw-pictures.yaml at threshold topic; edit the base, not this file. -->

Covers `tint` and `multiply` on `v.place`, `v.pixels` for raw RGBA, `figure.surface.pictureCosts()`.

## Placing a picture

```ts
// Drawn around the middle of its floor; it sizes itself.
const STALL = (v: View, color: string): Picture =>
  v.picture({ key: "stall", deps: [color] }, () => [
    v.rect(-60, -60, 120, 60, { fill: color }),
    v.polygon([[-60, -60], [0, -90], [60, -60]], { fill: "#7c2d12" }),
  ]);

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const red = STALL(v, "#b91c1c");
  return [
    v.place(red, 80, 290),                           // floor's middle at (80, 290)
    v.place(STALL(v, "#1d4ed8"), 220, 290),          // a second version
    v.at({ translate: [360, 290], scale: 0.5 }, v.place(red, 0, 0)),
  ];
}
```

- **Size.** Leave `width` and `height` out and the picture sizes itself:
  its box is the box around everything its drawing paints, strokes, brush
  marks, blur, glow and shadow included. Draw it around a point that is
  convenient to place by (a tree's base at (0, 0), placed at the base), not
  inside a box you compute. `picture.x`, `picture.y`, `picture.width` and
  `picture.height` give its box in its own coordinates (`x`, `y` are often
  negative). Its body has no size to read: `v.width`, `v.height`,
  `v.background` and `keepInside` text are errors there. Give a size when the
  body needs one (a background, a full-canvas layer) or the picture should
  take a fixed room in a layout: the box is then 0..width × 0..height.
  Either way the size clips nothing: drawing outside the box is kept. `tint` is a color the picture's colors move toward, by
  the color's alpha: `tint: "oklch(0.85 0.04 240 / 0.4)"` takes a far tree
  40% of the way to haze. It is applied as the kept image is laid down, so
  it makes no new version.
- **Tint or multiply.** `multiply` on `v.place` multiplies each color
  channel of the picture by a color, by the color's alpha: darks stay
  dark and lights take the color (`multiply: "#ffb070"` at dusk). `tint`
  moves every color toward a color, which flattens contrast: haze, fog.
  With both, `multiply` applies first. Neither makes a new version. A group
  with `blend: "multiply"` is another thing: it multiplies by what is drawn
  below it.

- Inside a sized picture's `body`, `v.width` and `v.height` are the
  picture's size, and `keepInside` text keeps inside its box.
- `log`, `snapshot`, `cursor` and `control` are errors inside `body`.
- A placed picture draws as if its drawing were drawn there: brush widths,
  effect lengths and text follow the scale of the scopes around it. Turned,
  or scaled between steps of 2^¼, it is drawn at the step's scale and
  resampled, slightly softer; turning it costs no new draw (see
  [Animating with pictures](#animating-with-pictures)).
- Headless runs record a kept version again and compare: in the frame that
  made it, in the next two frames, and then whenever it is asked for 30 or
  more frames after its last comparison. A body that
  reads a value not in `deps` warns, naming the picture and the first
  difference; a value that changes and comes back within half a second can
  go unseen. A picture whose `deps` change in every frame warns too: it gains
  nothing.
- `paper` sets the paper the picture's brushes use. A picture never takes
  the paper of the scope it is placed in.

## Raw pixels

`v.pixels({ key, width, height, deps? }, fill)` makes a fixed-resolution
image: `fill({ data, width, height })` writes straight RGBA bytes (alpha is
every fourth byte; 255 is opaque) into a zeroed array when the version is
new. Place it like a picture; scaled up, it blurs as an image does.

Example: [`paint`](../src/examples/paint-tea.ts) — finished strokes drawn through a chain of pictures.

## Animating with pictures

Brushed marks, effects and lighting cost the most per frame. Keep what does
not change in a picture and draw only the moving parts
each frame:

- A still background goes in one picture with no `deps`. A static part that
  changes with a param puts the param in `deps`:
  `v.picture({ key: "sky", deps: [p.dusk] }, () => drawSky(v, p.dusk))`.
- A thing that moves but keeps its look (a character, a boat, a cloud) is a
  picture placed at a new position each frame. Draw each pose as its own
  version (`deps: [pose]`) and switch between them. A pose not shown for a
  while stays kept, so a walk cycle draws each pose once:
  `v.picture({ key: "walker", deps: [kind, pose] }, () => paintWalker(v, kind, pose))`.
  Do not pack poses into one sheet picture and clip to one.
- The renderer keeps a placed picture's pixels while its version and scale
  stay the same; a move reuses them, since placements snap to whole device
  pixels. A picture placed outside other pictures that turns, or scales
  within one step of about 19% (steps of 2^¼), is drawn once per step and
  then only turned and resampled: a dragged card, a spinning logo or a
  breathing figure costs one draw per step it passes. Turned or between
  steps, it looks slightly softer (resampled once, by under a device pixel);
  unturned at a step's scale (scale 1 included) it is exact. Effects inside
  it (wash, hatching, smudges) work on the whole picture before it turns. A
  picture whose turned layer would pass 4096 device pixels a side or 8 M in
  all, a squash past 2:1, or a frame whose turned layers pass its budget (the
  lesser of 128 MB and 16 canvas backing stores, working storage counted), is drawn
  again at each new turn and scale instead, and the cost warning names it.
  A scale that keeps crossing steps draws each time, and headless runs give
  a hint: hold the scale, or draw that part as a group.
- A new version costs what the first draw did: its body runs, and its marks
  are drawn again at every scale it is placed at. A tree of a few hundred
  brushed marks takes about 5–20 ms to record and as much again to draw. A
  picture that grows, wilts or changes shape through `deps` pays this at
  every step, and a frame that meets several new versions drops. Grow in a
  few steps (8 levels, not 100), let things share levels, and fade from one
  kept level to the next with `place(…, { opacity })`.
- Each drawing call costs CPU time of its own, even a three-pixel leaf: it
  is recorded, lowered and encoded on its own. A crown
  of a thousand leaves in a few colors is cheaper as one `v.path` per
  color, each leaf a closed subpath (`move`, `line`s, `close`): in a
  55-tree scene that took a frame's draws from 103,000 to 6,000 and its new
  leaf versions from about 100 ms to 8 ms each to record.
- To see which pictures cost: `--timing` lists, per captured frame, the new
  versions by key with their milliseconds; in a browser,
  `figure.surface.pictureCosts()` (the figure from `mountSketch`'s `inspect`
  option) gives the same since its last call.
- On the GPU, consecutive drawing calls with the same blend and the same
  textures go out as one instanced draw. Many placements of one picture
  are cheap there, each with its own `opacity` or `tint`: 3000 placements
  of a 6 px picture made 2 GPU draws a frame headless. Each placement still
  costs about 3 µs on the CPU, so a 60 fps frame holds a few thousand.
- A `blend` that changes between placements breaks the batch.

```ts
const boat = v.picture({ key: "boat" }, () => paintBoat(v));             // drawn around its waterline's middle
return v.place(boat, x, y + Math.round(Math.sin(model.frame / 30) * 3));  // bob
```

- A mark's randomness comes from its points, so a mark whose points move
  re-rolls its wobble every frame: the line "boils", as in hand-drawn
  animation. To keep it still, give its style `gesture: { seed }`.

Examples: [`paint`](../src/examples/paint-tea.ts) — a chain of pictures, one stroke each; [`lamps`](../src/examples/lamps-tea.ts) — tweens of the frames since a click.

## Recipes

- **Distance.** Place far copies of a picture with a `tint` toward the sky's
  haze, stronger with distance:
  ``v.place(tree, x, y, { tint: `oklch(0.86 0.03 230 / ${0.5 * depth})` })``.
  One picture serves every depth.
- **Time of day.** Place the scene's pictures with a `multiply` toward the
  hour's light (`"#ffb070"` at dusk) and a `tint` toward haze on the far
  ones: the multiply recolors, then the tint fogs.
- **Light under a night shade.** Darken the page with a multiply rect, then
  draw lit windows and lamps after it with `blend: "screen"` in their style,
  or as a picture placed with `{ blend: "screen" }`. For real light and
  shadows, use a [lit group](light.md).
- **Someone behind a window frame.** Draw the person, then the window's frame
  and glazing bars on top; or clip the person to the window opening
  (`v.clip(openingRect, drawPerson(v))`).
- **Randomness on the draw side.** `draw` gets no `random`. `v.noise(x, y?,
  z?)` gives smooth seeded noise for flicker. Scatter that never changes
  (stars, grass) can be computed once into module `const` arrays from a small
  seeded generator; a mark's own jitter comes from its `seed`.

## Stills

A **still** is a part of the scene that depends on nothing: a backdrop
that never moves. Declare it in the `stills` export with a size and a
`draw` function, and place it with `v.still(name)`:

```ts
export const stills = {
  ground: { width: 960, height: 1960, scale: 4, draw: (v: StillView) => groundLayer(v) },
} satisfies StillsDecl;
```

- `v.still(name)` returns a sized `Picture` with no deps, recorded the
  first time it is placed and kept for the run. Its drawing is clipped to
  0..`width` × 0..`height`, in still units. `scale` (default 2) is image
  texels per unit; each side × `scale` is at most 8192. A name is
  lowercase letters, digits and dashes, starting with a letter.

- A still's `draw` gets a `StillView`: no model, no params and no `u`. It
  may not call `v.text`, `v.control`, `v.popup`, `v.buttons`, `v.log`,
  `v.snapshot`, `v.cursor` or `v.still`, nor give a drawing a `name`;
  `v.noise` uses seed 0, and `v.width` and `v.height` are the still's
  size. Read only what the declaration closes over and never reassigns:
  a palette variable set from params at mount gives the still the value
  it had when the still was first drawn.

- `v.place(v.still(name), x, y, { under: true })` puts the still beneath
  everything the canvas draws, so a host can show it as an image. The
  frame then has exactly this shape, or the call is refused:
  `[v.background(color)?, v.at(…, v.place(v.still(name), x, y, { under: true })), v.group({}, [everything else])]`.
  The `v.at` scopes around the placement only translate and scale the
  same on both axes; neither they nor the placement have a `name`, and
  the placement has no `opacity`, `blend`, `erase`, `tint`, `multiply` or
  `material`. `v.popup` and `v.buttons` may sit anywhere. Everything else
  goes in the one group, so a blend, erase or smudge there never reads
  the still. Another placement of the same still (a minimap) draws as a
  picture does. Every headless run draws stills live.
