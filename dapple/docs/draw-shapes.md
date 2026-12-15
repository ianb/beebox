[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Shapes and paths
<!-- Produced from dapple/facts/draw-shapes.yaml at threshold topic; edit the base, not this file. -->

This file covers `d.background`, `d.rect`, `d.roundRect`, `d.circle`, `d.ellipse`, `d.arc`, `d.line`, `d.polyline`, `d.polygon`, `d.path`, `d.curve`; `d.linearGradient`, `d.radialGradient`.

## Calls

```ts
d.background(paint)
d.rect(x, y, w, h, style)               d.roundRect(x, y, w, h, radius | radii, style)
d.circle(x, y, radius, style)           d.ellipse(x, y, rx, ry, style)
d.line(x1, y1, x2, y2, style)           d.polyline(points, style)
d.arc(x, y, radius, start, end, style)  d.polygon(points, style)
d.path(data, style)                     d.curve(points, closed, style)
```

- Points are `Vec2` tuples, `[x, y]`.
- `d.polyline` joins the points in order. Like an open path, curve or arc,
  its fill and fill hits include the straight edge back to the start.
  `d.polygon` also strokes that edge. For example,
  `d.polyline([[0, 20], [10, 0], [20, 20]], { fill: "gold", stroke: "red" })`
  draws a gold triangle with red sides and no red base.
- `rect` and `roundRect` take the top-left corner and a width and height.
  `circle`, `ellipse` and `arc` take the center and radii. For example,
  `d.circle(50, 50, 10, …)` is 20 across.
- `arc` runs clockwise from `start` to `end` in degrees. A full turn is
  360°. For a triangle, pass three points to `d.polygon`.
- `roundRect` takes one radius, or a list of 1 to 4 in Canvas2D order: `[a]`
  every corner; `[a, b]` top-left and bottom-right `a`, the others `b`;
  `[a, b, c]` top-left `a`, top-right and bottom-left `b`, bottom-right `c`;
  `[a, b, c, d]` clockwise from the top left (`[0, 12, 0, 12]` for a tab).
  When two radii on one side add to more than the side, every radius shrinks
  by the same factor. Corners are quadratic curves, a little flatter than
  Canvas2D's arcs.
- `d.path("M10 20 C30 0 50 0 70 20 Z", style)` takes SVG path data.
  Start with `M` or `m`. Uppercase commands use absolute coordinates,
  lowercase ones relative offsets. Repeat the arguments to repeat a
  command. Extra pairs after a move draw lines. Use `L H V` for lines,
  `C S` for cubic curves, `Q T` for quadratic curves and `Z` to close.
  `A rx ry rotation largeArc sweep x y` draws an elliptical arc. Rotation
  is in degrees, each flag is `0` or `1`, and a zero radius draws a line.
  A syntax error gives the zero-based position in the string.
- For computed geometry pass a list of absolute `PathCommand` tuples.
  The commands are `["M", x, y]`, `["L", x, y]`, `["Q", cx, cy, x, y]`,
  `["C", c1x, c1y, c2x, c2y, x, y]` and `["Z"]`. Both forms work in
  `d.clip`, a group's `clip` and `inPath`.
- `curve` draws a smooth curve through every point. `closed` is required.
  `d.curvePath(points, closed?)` returns the same curve as path commands.
- `d.tube(points, { width, profile? })` and `d.offset(points, distance)` return
  outlines as data (see [Shape helpers](#shape-helpers)).
- `d.linearGradient(x1, y1, x2, y2, stops)`, `d.radialGradient(x, y, r,
  stops)` and `d.radialGradient(x, y, rx, ry, stops)` return gradient handles.
  Use a handle as `Paint`, for example `{ fill: d.radialGradient(…) }`.
  String fields such as `Light.color` and a wet brush's stroke require plain colors.
- `fillRule` chooses the interior of a path, polygon or polyline for
  both paint and hits. With `"nonzero"` (default), count crossings from
  the point outwards, adding in one direction and subtracting in the
  other. A nonzero total is inside. With `"evenodd"`, an odd number of
  crossings is inside. An inner loop cuts a hole in either direction
  with `"evenodd"`, and only in the opposite direction with `"nonzero"`.
  A press in the hole misses the fill.

```ts
// Both squares run clockwise. Even-odd leaves the middle open.
d.path("M20 20 H140 V140 H20 Z M50 50 H110 V110 H50 Z", { fill: "#1d4ed8", fillRule: "evenodd", name: "frame" })
```

- A gradient's `stops` is a list of `ColorStop` pairs, `[offset, color]`:
  `offset` runs 0..1 along the gradient and `color` is a CSS color string.
  `d.linearGradient(0, 0, 0, 200, [[0, "#9ec3e6"], [1, "#f3e2c4"]])` fades
  down the first 200 px.

## Marks and strokes

All stroked shapes take their style's brush: `line`, `curve`, `path`, `polyline`, `polygon`,
`rect`, `roundRect`, `circle`, `ellipse`, `arc`. Each continuous stroke is a **mark**.

- `curve(points, closed, style)` draws a smooth curve through every point
  (Catmull-Rom). With `closed: true` it closes into a loop. A closed curve
  through 4 points is a rounded blob; for a sharp corner, use `path` or put
  two points close together.
- `curvePath(points, closed?)` returns the same curve as path commands, for
  `clip(...)` or `path(...)`.
- In `d.path(data, style)` each `M` or `m` starts a separate piece.
  Each piece tapers on its own.

A shape whose style has no `stroke` gets no mark. A fill can be a color or
gradient. Brushes affect strokes only. For textured shading, draw marks inside a `clip` (see "Faint marks" in [perf.md](perf.md#faint-marks)).

## Shape helpers

These return data, so their results work with any style and with `clip`:

- `tube(points, { width, profile? })` returns the closed outline of a tube
  (an arm, a leg, a stem, a tail) around a smooth centerline through `points`,
  with round ends. `profile` is an envelope (as for pressure) that scales the
  width along the tube: `[[0, 1], [1, 0.6]]` narrows it toward the end.
  Draw it with `d.path(outline, style)`, clip with `d.clip(outline, …)`.
- `offset(points, distance)` grows (positive) or shrinks (negative) a closed
  outline given as points. Use it for rim light and form shadows: inside the
  shape's clip, fill the shape offset and shifted away from the light.

```ts
const crescent = d.offset(HEAD, 10).map(([x, y]): Vec2 => [x + 12, y + 10]);
d.clip(d.curvePath(HEAD, true), d.curve(crescent, true, { fill: SHADE }));  // shadow crescent, lower right
```

Points are ordinary data. Name the ones you reuse:

```ts
const P = { chin: [200, 260], earL: [120, 90], earR: [280, 90] } as const;
```
