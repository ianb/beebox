[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Names and hits
<!-- Produced from dapple/facts/input-hits.yaml at threshold topic; edit the base, not this file. -->

This file covers `msg.targets`, where a shape hits, `hitPad`, names from model ids, `d.clip` and `d.mask` named through `d.group`, `--scene` names, `--hits`.

## Naming a drawing

Give a drawing a `name`, and a `pointer` message says when the pointer is on it.
`update` reads the name instead of repeating `draw`'s position math. `name`
goes in a shape's style and in the options of `d.text`, `d.group`,
`d.use`, boxed `d.image`, `d.row` and `d.column`; it adds no drawing of its own.

```ts
d.group({ translate: [150, 200], name: "pan-left" }, [
  d.arc(0, 0, 60, 0, 180, { fill: "transparent", stroke: INK, strokeWidth: 3 }),
  model.left.map((w, i) => d.circle(-30 + 20 * i, 12, 9, { fill: GOLD, name: `weight-${w.id}` })),
]),
d.text("Left", { x: 150, y: 290 }, LABEL),        // unnamed: does not block the pan
```

```ts
case "pointer": {
  if (msg.phase !== "down") return model;
  const weight = msg.targets.find((t) => t.startsWith("weight-"));
  if (weight !== undefined) { u.handled("remove-weight"); return removeWeight(model, weight); }
  if (msg.targets.includes("pan-left")) { u.handled("add-weight"); return addWeight(model, "left"); }
  return model;
}
```

## Rules and gaps

- A shape hits by geometry, even with transparent paint. Its fill and stroke band count. A
  ring with only a stroke misses in its hole; add `fill: "transparent"` to
  fill it. Text hits in its `textBounds` box.
- Only named drawings take a hit. An unnamed label drawn over a named pan
  does not block it. To give a small control the 40-pixel area a fingertip
  needs, add `hitPad: 14`: canvas pixels around it that take near misses.
- `msg.target` is the innermost name under the pointer; `msg.targets` lists
  every name on its path, innermost first (`["weight-3", "pan-left"]`). Use
  `targets.includes(…)` for a name that can hold named drawings.
- `hitPad` (canvas pixels, 0..64) goes wherever `name` goes: a style and the
  options of `d.text`, `d.group`, `d.use`, boxed `d.image`, `d.row` and `d.column`. A
  point that hits no named drawing is tried again with the pads: each hit area
  grows by its drawing's pad, or by the largest pad on a container around it,
  measured on the canvas, so a dash gap wider than twice the pad stays a gap.
  A point on a drawing's paint goes to that drawing first, so a pad never takes
  a hit from a neighbor. A pad draws nothing, and one with no name on, around
  or inside its drawing does nothing. The warning skips symbol bodies
  because a use can supply a name.
- Build names from the model's ids (`weight-${w.id}`), and in `update` look
  the id up again: an item `update` has removed since the image was drawn is
  not found, so ignore it.
- Clips cut hits, including padding. A mask limits hits to its artwork's
  unpadded geometry. Empty masks and zero-opacity mask groups block hits.
  Mask names never become targets. This test ignores paint alpha, effects
  and erasure, so a soft fade can still hit at its transparent end.
- Outside mask artwork, zero opacity keeps a named group or use
  interactive. Use it for an invisible button. Omit the drawing to disable
  it. Pixel images hit throughout their rectangles, including clear pixels.
  Erasing shapes, text and uses take no hits.
- `d.clip` accepts `clipRule` in its third argument. Neither `d.clip` nor
  `d.mask` takes `name`. Wrap them in `d.group({ name }, …)`.
- At tick 0 or the first untimed input, `targets` comes from the initial
  drawing. All inputs at tick N hit the state after tick N−1, even when
  catching up between displayed frames. Each sequence action commits a new
  hit scene before the next action.
- `--scene` outlines print each node's name, so you can read the names a
  tick holds; the transcript prints `on weight-3 in pan-left` after the
  position.
- Known gaps. A headless run and a browser can measure text slightly
  differently, so a click a pixel inside a text's edge can miss in one of
  them. While the playground is paused, clicks hit the last completed tick,
  not what the paused redraw shows. When the GPU is behind, a click hits the
  newest recorded image, which can be one display frame ahead of the image
  on screen.

## Seeing hit areas

- `run --hits` draws over each snapshot where a click at each integer
  point lands, computed by the same walk a click takes. Each named path has
  a color (one of 12, so two paths can share one): a tint where it is hit,
  a hatch on every fourth diagonal where only `hitPad` catches the point, a
  darker edge, and one label (`"weight-3" in "pan-right"`). A label that
  finds no free place is left out and marked `(label hidden)`.
  Each snapshot gets a line:
  `hits: "ball" 2,124 px (+380 by hitPad); "floor" 25,600 px; map 41 ms`, the
  area of each path, the extra area its pad takes, and the map's time.
- The overlay on tick N shows what the first input of tick N+1 hits: those
  inputs are tested against tick N's drawing.
- It samples one point per canvas pixel, the points a `target` aims at and
  integer input coordinates name. A click at fractional coordinates near an
  edge can land differently, and a hit area smaller than a pixel that holds
  no integer point does not show.

Example: [`scale`](../src/examples/scale/figure.ts) — clicks on named pans and on the weights inside them.
