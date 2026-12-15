[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Groups, clips, masks and layout
<!-- Produced from dapple/facts/draw-layout.yaml at threshold topic; edit the base, not this file. -->

This file covers containers `d.group` with `isolate`, `d.mask`, `d.clip`, `d.paper`; layout `d.bounds(drawing)`, `d.row`, `d.column`.

## Groups and other containers

Each container takes a drawing as its children and returns one node.

- `d.group(options, children)` works like SVG's `<g>`. Use `d.group({}, children)`
  to keep several drawings together. Give the group a `name` for hits,
  warnings and `--scene` outlines. `hitPad` adds room for a near miss.
- Use structured transform fields. For example, `d.group({ rotate: 30,
  pivot: [80, 60] }, needle)` turns the needle about its base. There is
  no `transform` string. The fields compose in this order, so `scale`
  acts on a point first. Nest groups for another order.
  1. `matrix: [a, b, c, d, e, f]` as in Canvas2D
  2. `translate: [x, y]`
  3. `rotate: degrees` clockwise
  4. `skew: [x, y]` with both angles in degrees
  5. `scale: n` or `scale: [sx, sy]`

  The optional `pivot: [x, y]` is in the children's coordinates. Rotation,
  skew and scale keep it fixed (CSS `transform-origin`). Translation moves it.
- A plain group draws directly over earlier artwork. A child with
  `blend: "multiply"` multiplies against that artwork and a child with
  `erase: true` can cut through it.
- An **isolated** group starts on transparent pixels. Its children can blend
  with or erase only what the group has drawn. Set `isolate: true` to force
  this. Isolation also happens automatically for `opacity` below 1, a
  `blend` other than `"normal"`, or any supplied `effects`, `lighting` or
  `clip`. Even `effects: {}` counts. `isolate: false` means automatic,
  like omitting it, so overlapping children still fade as one.
- The transform surrounds the whole group, including its effects and clip.
  In those coordinates dapple draws the children, applies `lighting`, then
  [effects](effects.md), then the group's own `clip` with its `clipRule`.
  It applies `opacity` once and combines the result with the backdrop using
  `blend`. A separate `d.clip` inside the group cuts before the effects
  and does not itself isolate its children.
- Isolation is decided on each draw. If only `opacity` causes isolation,
  reaching exactly 1 lets a multiply child see the backdrop again. Use
  `d.group({ opacity: fade, isolate: true }, children)` to keep the same
  blending behavior through the last image.
- `d.mask(maskArt, children)` keeps `children` where `maskArt` paints, in
  proportion to its alpha. A gradient in the mask fades them out. The
  mask can be any drawing and its edge can be soft. The children draw in
  isolation. Hits use mask geometry without sampling alpha.
  See [Rules and gaps](input-hits.md#rules-and-gaps).
- `d.clip(shape, children, { clipRule? }?)` clips its children to a polygon
  or path, or to the union of an array of them.
- `d.paper(settings, children)` sets the paper grain for the brushes and
  effects in its children (see [brush-gestures.md](brush-gestures.md)).
- `d.clip(shape, children)` and `d.group({ clip: shape, isolate: true }, children)` take
  one `ClipShape` or an array of them for their union. Each shape can be a
  polygon of `Vec2` points (`[[x, y], …]`), an SVG path string
  (`"M0 0 H40 V60 Z"`) or path commands (`[["M", x, y], ["L", x, y], …, ["Z"]]`).
  `d.curvePath(points, closed?)` gives a smooth outline as path commands.
- `d.clip(shape, children, { clipRule: "evenodd" })` and
  `d.group({ clip: shape, clipRule: "evenodd", isolate: true }, children)` cut holes
  at every second crossing, regardless of direction. The default
  `"nonzero"` counts crossings with direction. Each shape closes for
  clipping and uses the rule separately, then the shapes form a union.
  Their overlap stays visible and takes hits. Use one path with several
  subpaths for holes.

Example: [`effects`](../src/examples/effects/figure.ts) — `mask` fades a reflection out with a gradient.

## Layout boxes

`d.bounds(drawing)` returns the layout box of any drawing made in this call to `draw`:
`{ x, y, w, h, baseline }` in the coordinates where it is returned, or `null`
when it has no layout box. An unpainted shape can reserve space. A mask
uses its body's box and ignores the mask artwork. Measure a component's result instead of writing a
second function that computes its size.

- A shape is its geometry (a path by its curve) plus half its stroke width.
  Miter spikes, brush wobble and effects are not counted.
- Text is exactly what `textBounds` gives. `baseline` is the first text's
  alphabetic baseline y, or `null` when the drawing has no text or a rotation
  or skew turns it.
- A placed symbol is its box: `width × height` from its origin, or for one
  that sizes itself, the box around what it paints. Backgrounds, lights and
  `erase` shapes add nothing; a clip cuts the box.
- Measuring does not return the drawing: return it as well, or testing mode
  warns that it was not returned.

## Rows and columns

`d.row(options, children)` and `d.column(options, children)` place their
children one after another by their layout boxes and return one node, which
can go in another row or column. Options: `x`, `y` (default 0), `gap`
(default 0), `align`, `valign`, with `d.text`'s names. Draw each child at
`(0, 0)` and let the flow move it:

```ts
d.column({ x: 300, y: 330, gap: 6, align: "center" }, [
  d.text("Left pan", { x: 0, y: 0 }, LABEL),
  d.row({ gap: 4, valign: "baseline" }, model.left.map((w) => d.text(`${w} g`, { x: 0, y: 0 }, SMALL))),
])
```

- A row runs left to right. `valign` lines each child up and says what `y`
  is: `"top"` (default), `"middle"`, `"bottom"`, or `"baseline"` (each
  child's first text baseline on `y`; a child with no baseline sits on it by
  its bottom). `align` places the whole row about `x`: `"left"` (default),
  `"center"` or `"right"`.
- A column runs top to bottom. `align` lines each child up and says what `x`
  is; `valign` (`"top"`, `"middle"`, `"bottom"`) places the whole column about
  `y`. A column takes the first available baseline, skipping children
  without one.
- Each child is moved by its box, so a child drawn at its own `(0, 0)` and one
  drawn at `(240, 80)` land the same. A child that draws nothing a layout can
  place (`null`, a light) takes no room and no gap.
- Every node in the flattened children is one item. A component that returns
  a list (an arrow as a line and a head) becomes two items with a gap
  between; wrap it to make one: `d.group({}, arrow(d))`.
- The positions are fixed when the call returns. Text with `keepInside` that
  later slides back inside the canvas moves alone; the flow keeps the box
  from the call, so the text can then overlap its neighbor.

Example: [`scale`](../src/examples/scale/figure.ts) — a caption laid out as a column holding a row.
