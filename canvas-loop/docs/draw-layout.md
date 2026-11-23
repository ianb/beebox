# Scopes and layout
<!-- Produced from canvas-loop/facts/draw-layout.yaml at threshold topic; edit the base, not this file. -->

This file covers scopes `v.at`, `v.group`, `v.mask`, `v.clip`, `v.paper`; layout `v.bounds(drawing)`, `v.row`, `v.column`.

## Scopes

Each scope takes its children as its last argument and returns one node.

- `v.at({ translate?: [x, y], rotate?: radians, scale?: n | [sx, sy], skew?:
  [x, y], matrix?: [a, b, c, d, e, f], pivot?: [x, y] }, children)` transforms
  its children. The options apply as Canvas2D calls in the order matrix,
  translate, rotate, skew, scale, so `scale` acts on the points first. `pivot`
  is a point in the children's coordinates that `rotate`, `skew` and `scale`
  keep in place (CSS `transform-origin`); `translate` still moves it. A needle
  turning about its base at `(bx, by)`: `v.at({ rotate: a, pivot: [bx, by] },
  needle)`. For another order, nest `at` calls. It has no layer: `erase`
  inside it erases the canvas beneath.
- `v.group({ name?, opacity?, blend?, effects?, lighting?, clip? }, children)`
  draws its children on their own layer, then composites the layer once.
  `erase` inside a group erases only the group's pixels. `effects` adds blur,
  a glow, a drop shadow, colour adjustments, a wash or hatching; `lighting`
  lights it (see [effects.md](effects.md)). `name` labels the group
  in warnings and `--scene` outlines.
- `v.mask(maskArt, children)` keeps `children` where `maskArt` paints, in
  proportion to its alpha: a gradient in the mask fades them out. Unlike
  `clip`, the mask is any drawing and its edge can be soft. Like `group`, the
  children draw on their own layer.
- `v.clip(shape, children)` clips its children to a polygon or path, or to the
  union of an array of them.
- `v.paper(settings, children)` sets the paper grain for the brushes and
  effects in its children (see [brush-gestures.md](brush-gestures.md)).
- `v.clip(shape, children)`: `shape` is a `ClipShape`, either a polygon as
  `Vec2` points (`[[x, y], …]`) or `path` commands (`[["move", x, y],
  ["line", x, y], …, ["close"]]`), or an array of these for their union.
  `v.curvePath(points, closed?)` gives a smooth outline as path commands.

Example: [`effects`](../src/examples/effects-tea.ts) — `mask` fades a reflection out with a gradient.

## Layout boxes

`v.bounds(drawing)` returns the layout box of any drawing of this frame:
`{ x, y, w, h, baseline }` in the coordinates where it is returned, or `null`
when it draws nothing. Measure a component's result instead of writing a
second function that computes its size.

- A shape is its geometry (a path by its curve) plus half its stroke weight.
  Miter spikes, brush wobble and effects are not counted.
- Text is exactly what `textBounds` gives. `baseline` is the first text's
  alphabetic baseline y, or `null` when the drawing has no text or a rotation
  or skew turns it.
- A placed picture is its box: `width × height` from its origin, or for one
  that sizes itself, the box around what it paints. Backgrounds, lights and
  `erase` shapes add nothing; a clip cuts the box.
- Measuring does not return the drawing: return it as well, or testing mode
  warns that it was not returned.

## Rows and columns

`v.row(options, children)` and `v.column(options, children)` place their
children one after another by their layout boxes and return one node, which
can go in another row or column. Options: `x`, `y` (default 0), `gap`
(default 0), `align`, `valign`, with `v.text`'s names. Draw each child at
`(0, 0)` and let the flow move it:

```ts
v.column({ x: 300, y: 330, gap: 6, align: "center" }, [
  v.text("Left pan", { x: 0, y: 0 }, LABEL),
  v.row({ gap: 4, valign: "baseline" }, model.left.map((w) => v.text(`${w} g`, { x: 0, y: 0 }, SMALL))),
])
```

- A row runs left to right. `valign` lines each child up and says what `y`
  is: `"top"` (default), `"middle"`, `"bottom"`, or `"baseline"` (each
  child's first text baseline on `y`; a child with no baseline sits on it by
  its bottom). `align` places the whole row about `x`: `"left"` (default),
  `"center"` or `"right"`.
- A column runs top to bottom. `align` lines each child up and says what `x`
  is; `valign` (`"top"`, `"middle"`, `"bottom"`) places the whole column about
  `y`. A column's baseline is its first child's, so a column sits in a
  baseline row by its first line.
- Each child is moved by its box, so a child drawn at its own `(0, 0)` and one
  drawn at `(240, 80)` land the same. A child that draws nothing a layout can
  place (`null`, a light) takes no room and no gap.
- Every node in the flattened children is one item. A component that returns
  a list (an arrow as a line and a head) becomes two items with a gap
  between; wrap it to make one: `v.at({}, arrow(v))`.
- The positions are fixed when the call returns. Text with `keepInside` that
  later slides back inside the canvas moves alone; the flow keeps the box
  from the call, so the text can then overlap its neighbour.

Example: [`scale`](../src/examples/scale-tea.ts) — a caption laid out as a column holding a row.
