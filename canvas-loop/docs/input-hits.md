# Names and hits
<!-- Produced from canvas-loop/facts/input-hits.yaml at threshold topic; edit the base, not this file. -->

This file covers `msg.targets` with names built from model ids, `v.clip` and `v.mask` named through `v.at`, `--scene` names.

## Naming a drawing

```ts
v.at({ translate: [150, 200], name: "pan-left" }, [
  v.arc(0, 0, 60, 0, Math.PI, { fill: "transparent", stroke: INK, weight: 3 }),
  model.left.map((w, i) => v.circle(-30 + 20 * i, 12, 9, { fill: GOLD, name: `weight-${w.id}` })),
]),
v.text("Left", { x: 150, y: 290 }, LABEL),        // unnamed: does not block the pan
```

```ts
case "mousedown": {
  const weight = msg.targets.find((t) => t.startsWith("weight-"));
  if (weight !== undefined) { u.handled("remove-weight"); return removeWeight(model, weight); }
  if (msg.targets.includes("pan-left")) { u.handled("add-weight"); return addWeight(model, "left"); }
  return model;
}
```

## Rules and gaps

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

Example: [`scale`](../src/examples/scale-tea.ts) — clicks on named pans and on the weights inside them.
