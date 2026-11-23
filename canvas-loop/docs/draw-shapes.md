# Shapes and paths
<!-- Produced from canvas-loop/facts/draw-shapes.yaml at threshold topic; edit the base, not this file. -->

This file covers `v.background`, `v.rect`, `v.roundRect`, `v.circle`, `v.ellipse`, `v.arc`, `v.line`, `v.polygon`, `v.path`, `v.curve`; `v.linearGradient`, `v.radialGradient`.

## Calls

```ts
v.background(paint)
v.rect(x, y, w, h, style)               v.roundRect(x, y, w, h, radius | radii, style)
v.circle(x, y, radius, style)           v.ellipse(x, y, rx, ry, style)
v.line(x1, y1, x2, y2, style)           v.triangle(x1, y1, x2, y2, x3, y3, style)
v.arc(x, y, radius, start, end, style)  v.polygon(points, style)
v.path(commands, style)                 v.curve(points, closed, style)
```

- Points are `Vec2` tuples, `[x, y]`.
- `rect` and `roundRect` take the top-left corner and a width and height.
  `circle`, `ellipse` and `arc` take the centre and radii, as Canvas2D and SVG
  do (not p5's diameter): `v.circle(50, 50, 10, …)` is 20 across.
- `roundRect` takes one radius, or a list of 1 to 4 in Canvas2D order: `[a]`
  every corner; `[a, b]` top-left and bottom-right `a`, the others `b`;
  `[a, b, c]` top-left `a`, top-right and bottom-left `b`, bottom-right `c`;
  `[a, b, c, d]` clockwise from the top left (`[0, 12, 0, 12]` for a tab).
  When two radii on one side add to more than the side, every radius shrinks
  by the same factor. Corners are quadratic curves, a little flatter than
  Canvas2D's arcs.
- `path` takes data-encoded commands: `["move", x, y]`, `["line", x, y]`,
  `["quad", cx, cy, x, y]`, `["bezier", c1x, c1y, c2x, c2y, x, y]`,
  `["close"]`.
- `curve` draws a smooth curve through every point. `closed` is required.
  `v.curvePath(points, closed?)` returns the same curve as path commands.
- `v.tube(points, { width, profile? })` and `v.offset(points, distance)` return
  outlines as data (see [Shape helpers](#shape-helpers)).
- `v.linearGradient(x1, y1, x2, y2, stops)`, `v.radialGradient(x, y, radius,
  stops)` and `v.ellipseGradient(x, y, rx, ry, stops)` return gradient handles.
  Use a handle anywhere a color goes: `{ fill: v.radialGradient(…) }`.
- A fill uses the nonzero winding rule, and so does its hit. In a `path`,
  an inner subpath drawn the other way round cuts a hole; drawn the same
  way round, it fills in. A press in the hole does not hit the path.

```ts
// A square frame: the outer square clockwise, the inner one counter-clockwise.
v.path([
  ["move", 20, 20], ["line", 140, 20], ["line", 140, 140], ["line", 20, 140], ["close"],
  ["move", 50, 50], ["line", 50, 110], ["line", 110, 110], ["line", 110, 50], ["close"],
], { fill: "#1d4ed8", name: "frame" })
```

- A gradient's `stops` is a list of `ColorStop` pairs, `[offset, color]`:
  `offset` runs 0..1 along the gradient and `color` is a CSS colour string.
  `v.linearGradient(0, 0, 0, 200, [[0, "#9ec3e6"], [1, "#f3e2c4"]])` fades
  down the first 200 px.

## Marks and strokes

All stroked shapes take their style's brush: `line`, `curve`, `path`, `polygon`,
`rect`, `circle`, `ellipse`, `arc`, `triangle`. Each shape is one **mark**.

- `curve(points, closed, style)` draws a smooth curve through every point
  (Catmull-Rom). With `closed: true` it closes into a loop. A closed curve
  through 4 points is a rounded blob; for a sharp corner, use `path` or put
  two points close together.
- `curvePath(points, closed?)` returns the same curve as path commands, for
  `clip(...)` or `path(...)`.
- `path(commands, style)` takes `["move", x, y]`, `["line", x, y]`,
  `["quad", cx, cy, x, y]`, `["bezier", c1x, c1y, c2x, c2y, x, y]` and
  `["close"]`. Each `move` starts a separate piece. Each piece tapers on its own.

A shape whose style has no `stroke` gets no mark. A fill is always flat
colour. For textured shading, draw marks inside a `clip` (see "Faint marks" in [perf.md](perf.md#faint-marks)).

## Shape helpers

These return data, so their results work with any style and with `clip`:

- `tube(points, { width, profile? })` returns the closed outline of a tube
  (an arm, a leg, a stem, a tail) around a smooth centreline through `points`,
  with round ends. `profile` is an envelope (as for pressure) that scales the
  width along the tube: `[[0, 1], [1, 0.6]]` narrows it toward the end.
  Draw it with `v.path(outline, style)`, clip with `v.clip(outline, …)`.
- `offset(points, distance)` grows (positive) or shrinks (negative) a closed
  outline given as points. Use it for rim light and form shadows: inside the
  shape's clip, fill the shape offset and shifted away from the light.

```ts
const crescent = v.offset(HEAD, 10).map(([x, y]): Vec2 => [x + 12, y + 10]);
v.clip(v.curvePath(HEAD, true), v.curve(crescent, true, { fill: SHADE }));  // shadow crescent, lower right
```

Points are ordinary data. Name the ones you reuse:

```ts
const P = { chin: [200, 260], earL: [120, 90], earR: [280, 90] } as const;
```
