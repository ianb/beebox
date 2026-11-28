# Names and hits
<!-- Produced from canvas-loop/facts/input-hits.yaml at threshold topic; edit the base, not this file. -->

This file covers `msg.targets`, where a shape hits, `hitPad`, names built from model ids, `v.clip` and `v.mask` named through `v.at`, `--scene` names.

## Naming a drawing

```ts
v.at({ translate: [150, 200], name: "pan-left" }, [
  v.arc(0, 0, 60, 0, Math.PI, { fill: "transparent", stroke: INK, weight: 3 }),
  model.left.map((w, i) => v.circle(-30 + 20 * i, 12, 9, { fill: GOLD, name: `weight-${w.id}` })),
]),
v.text("Left", { x: 150, y: 290 }, LABEL),        // unnamed: does not block the pan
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

- A shape hits where it paints: its fill, and the band its stroke draws. A
  ring with only a stroke misses in its hole; add `fill: "transparent"` to
  fill it. Text hits in its `textBounds` box.
- Only named drawings take a hit. An unnamed label drawn over a named pan
  does not block it. To give a small control the 40-pixel area a fingertip
  needs, add `hitPad: 14`: canvas pixels around it that take near misses.
- `msg.target` is the innermost name under the pointer; `msg.targets` lists
  every name on its path, innermost first (`["weight-3", "pan-left"]`). Use
  `targets.includes(…)` for a name that can hold named drawings.
- `hitPad` (canvas pixels, 0..64) goes wherever `name` goes: a style and the
  options of `v.text`, `v.at`, `v.group`, `v.place`, `v.row` and `v.column`. A
  point that hits no named drawing is tried again with the pads: each hit area
  grows by its drawing's pad, or by the largest pad on a scope around it,
  measured on the canvas, so a dash gap wider than twice the pad stays a gap.
  A point on a drawing's paint goes to that drawing first, so a pad never takes
  a hit from a neighbour. A pad draws nothing, and one with no name on, around
  or inside its drawing does nothing; a warning says so.
- Build names from the model's ids (`weight-${w.id}`), and in `update` look
  the id up again: an item `update` has removed since the frame was drawn is
  not found, so ignore it.
- `v.clip` and `v.mask` take no options: wrap them in `v.at({ name }, …)`.
- The hit scene is the last frame drawn before the message: the first event
  of frame N hits frame N−1's drawing, as an events file sees it. At frame 0
  nothing is drawn, so `targets` is empty. A replay gives the same targets.
- `--scene` outlines print each node's name, so you can read the names a
  frame holds; the transcript prints `on weight-3 in pan-left` after the
  position.
- Known gaps. A headless run and a browser can measure text slightly
  differently, so a click a pixel inside a text's edge can miss in one of
  them. While the playground is paused, clicks hit the last running frame,
  not what the paused redraw shows. When the GPU is behind, a click hits the
  newest recorded frame, which can be one display frame ahead of the image
  on screen.

## Seeing hit areas

- `run --hits` draws over each captured frame where a click at each integer
  point lands, computed by the same walk a click takes. Each named path has
  a colour (one of 12, so two paths can share one): a tint where it is hit,
  a hatch on every fourth diagonal where only `hitPad` catches the point, a
  darker edge, and one label (`"weight-3" in "pan-right"`). A label that
  finds no free place is left out and marked `(label hidden)`.
  Each captured frame gets a line:
  `hits: "ball" 2,124 px (+380 by hitPad); "floor" 25,600 px; map 41 ms`, the
  area of each path, the extra area its pad takes, and the map's time.
- The overlay on frame N shows what the first event of frame N+1 hits: those
  events are tested against frame N's drawing.
- It samples one point per canvas pixel, the points a `target` aims at and
  integer event coordinates name. A click at fractional coordinates near an
  edge can land differently, and a hit area smaller than a pixel that holds
  no integer point does not show.

Example: [`scale`](../src/examples/scale-tea.ts) — clicks on named pans and on the weights inside them.
