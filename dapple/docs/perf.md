# Performance, cost warnings and seeing what you made
<!-- Produced from dapple/facts/perf.yaml at threshold topic; edit the base, not this file. -->

Tools for finding cost and names: `--timing --ratio 2`, `--tiles`, `--scene`, `--outline`, `--zoom`, `cli diff`, `cli perf`.

## Performance

A sketch can hold 60 frames/s and still waste work on every frame. `run
--timing --ratio 2` shows draw, CPU and GPU time per frame;
[cost warnings](#cost-warnings) name the worst drawings.

The rules every sketch follows (the same model when nothing moves, static
art in a picture) are in [start.md](start.md#performance).

- Clip only to a simple shape. A clip tests every edge of its outline at every
  pixel of its box, every frame: a torn edge of about 1,000 edges cost 114 ms
  of GPU a frame as a clip, and 5 ms as a `v.mask` by a picture of the outline.

- Effects add passes every frame they are drawn:
  [effects.md](effects.md) gives the cheaper forms.
- A picture of flat drawing (fills, plain strokes, gradients, clips,
  text, `pixels` images and such pictures placed in it) is kept as
  shapes on the GPU and zooms and pans without being drawn again:
  zoom steps on a 36,000-call picture took 5 to 14 ms. A picture
  holding a brush, an effect, a mask, lighting or a blend other than
  `normal` is drawn in 2048-device-pixel tiles, and each new tile
  (one scrolling into view, or every visible one at a new zoom step)
  walks its whole drawing; split such a picture into tile pictures,
  each holding only what reaches into its square (clip it there), and
  step a zoom, do not animate it. `run --tiles` draws every picture
  through tiles, to compare.

## Measuring in a browser

`cli perf <sketch.ts>` measures a sketch in a real browser. It starts
a Chrome of its own (`DAPPLE_CHROME` names another binary) at a
fixed viewport and pixel ratio (`--viewport 1512x945 --dpr 2` by
default), loads the sketch fresh for each of `--repeat` runs (3),
waits `--warmup` ms (2000), then plays an input script as real mouse
and wheel events. Each step of the script is a line of the summary:
frame intervals, frames shown per second and the gaps between them
(pan smoothness), the time from an input event until the renderer has
finished the frame that shows it (the compositor shows it after), and
long animation frames. Below: the
runtime's phases by time (`update:<type>`, `freeze`, `draw.view` (your
`draw`), `draw.record` (`draw` and its checks), `hit.test`,
`render.lower`, `render.encode`, `present.html`, …), the picture keys
recorded and drawn afresh, and the longest frames with what ran in
them. Phases nest: `draw.view` runs inside `draw.record` and inside
`hit.record` (a scene recorded again for a hit test), and `render.*`
inside `present.render`. It writes `perf.json` and `summary.txt` to `--out`
(`perf-out`); `--trace` also writes a Chrome trace per run (open it in
the DevTools Performance panel) and adds garbage-collection time and
JavaScript time by function (self and total).
`--dev` turns on the cost and same-drawing checks a live page runs;
`--headed` opens a window (its frames follow the display's rate).
`--date YYYY-MM-DD` sets `u.today` (default `2026-01-01`).

```
pnpm cli perf test/gpu/perf-map/sketch-tea.ts --script test/gpu/perf-map/steps.json
```

`--script steps.json` is `{ "steps": [...] }`, in canvas pixels, each
step one of `{ "do": "idle", "ms" }`,
`{ "do": "wheel", "at": [x, y], "dx", "dy", "ms", "every"? }` (CSS
pixels in all, one event every `every` ms, 16 by default),
`{ "do": "pinch", "at", "scale", "ms" }`,
`{ "do": "drag", "from", "to", "ms" }`, `{ "do": "click", "at" }`,
`{ "do": "param", "name", "values", "ms"?, "every"? }` (`{i}` in a text
value is the send's number) and `{ "do": "trigger", "name" }`, each
with an optional `"label"`. Without a script it idles, pinches in,
pans by the wheel, drags and pinches out, using only the gestures the
sketch takes. `test/gpu/perf-map/` holds a heavy benchmark map and
its scripts.

## Faint marks

A mark whose strongest pixel lands below about 8% opacity (after its paint,
brush and paper grain) is too faint to see. Headless runs warn with the
mark's line and its center, in its picture's coordinates or the canvas's:
`faint mark (curve centered at (120,80) in canvas coordinates): its paint,
brush and paper grain reach only 5% opacity, so it will barely show`. For a mark that is meant to be that
faint, give its style `gesture: { faint: true }`. The `opacity` of the groups
and placements around a mark is not counted, so fading a stain or a banner
out with `place(…, { opacity })` does not warn.

Shading inside a shape: fill the shape, clip to it and draw marks, then draw
its outline last. The clip includes the inside half of the outline, so marks
drawn after the outline cover part of it.

```ts
const HATCH: Style = { stroke: "#3f7f3a", weight: 2.5, brush: "pencil" };
const OUTLINE: Style = { stroke: "#1f2a1f", weight: 3, brush: "ink" };
const ROWS = Array.from({ length: 20 }, (_, i) => i);

return [
  v.curve(BODY, true, { fill: "#7ccf6a" }),                                   // 1. flat base color
  v.clip(v.curvePath(BODY, true),                                             // 2. marks, kept inside the shape
    ROWS.map((i) => v.line(100 + i * 8, 300, 140 + i * 8, 200, HATCH))),
  v.curve(BODY, true, OUTLINE),                                               // 3. the outline, last
];
```

## Seeing what you made

- `run --zoom x,y,w,h[@scale]` (repeatable) writes an enlarged crop of that
  region beside each captured frame (`frame-0000-zoom1.png`, nearest-pixel,
  scale 3 by default). At 1× a frame hides grain, bristle streaks and edges.
  `cli zoom out/frame-0000.png x,y,w,h` crops a frame you already have.
- `run --ratio 2` renders at twice the pixel density, as a phone screen does.
- `run --scene` writes each captured frame's drawing into the transcript as an
  indented outline, with picture versions and each light's peak;
  `--scene first` writes only the first frame's. Use it to check what `draw`
  returned: what is inside which group, and in what order. A line holds what
  changes pixels: stroke weight (and cap, join or dash when not the default),
  a polygon's or path's first points and a hash of all of them, a line's
  endpoints, gradient stops, a text's position and where its first line
  starts, effects and material values. Each line ends with
  `  @sketch-tea.ts:42`, the sketch line that made it. `diff -u` of two
  outlines is the code-side complement to `cli diff`'s image: it names the
  node and the line that changed. A line inserted above shifts every `@` line
  below it, so for a diff add `--no-scene-lines`, which leaves them out.
- `run --outline` draws over every captured frame the box of each placed
  picture (magenta, labelled with its key), each clip region (cyan), and each
  `v.debugBox(label, x, y, w, h)` the drawing returns (yellow; e.g. its hit
  areas). Without the flag, `debugBox` draws nothing.
- `run --hits` draws where each named drawing takes a click, `hitPad`
  included, over every captured frame, from the hit test itself
  ([input-hits.md](input-hits.md)).
- `run --timing` renders every frame (not only the captured ones) and adds,
  per captured frame, lines for its render passes, brushed strokes, work
  counters, and CPU and GPU time; at the end, the average, 95th percentile and
  worst `draw` and `update` times, the GPU and CPU percentiles over every
  frame with the worst frame named, the first frame apart (it fills the
  caches), how many frames had GPU timestamps, and the drawings that did the
  most work. Times vary run to run; time with `--ratio 2`, the screen most
  people see.

## Cost warnings

Every run judges each frame it renders by the renderer's work counters:
texel reads and passes by effects, brushed strokes prepared afresh, brush dab
pixels, picture tile pixels redrawn, clip edge tests (a clip that is not one
simple shape tests every edge of its outline at every pixel of its box),
texel reads by lighting, and pixels composited from layers (groups and
picture placements laid over one another). A bristle stroke's dab pixels count
about half a dab per bristle, since each bristle lays its own strip. A run that draws more than 400
different picture keys warns once: a key made new each frame defeats the
kept raster. A frame over budget writes a warning
to the transcript and to the terminal, once per counter and top drawing:

```
slow frame 0: 120 effect passes, over the budget of 100 effect passes for ratio 2. Most from circle "spark-0" (5 effect passes), …
```

In a browser only development figures warn (the playground, live pages, a
figure mounted with `costWarnings: true`); a published figure says nothing.
It names up to three drawings (by `name`, else by call and position) and the
change that fixes them, at most twice per counter in a run. Without `--timing`
only captured frames are judged; with it, every frame. Ratio 1 and ratio 2
have budgets of their own; other ratios use ratio 2's. A lit group is judged
by its own counter (its layer's pixels times its lights, and its bevels'
blurs). A frame that refills emptied caches (the first, a figure waking, or a
captured frame after frames a run did not render)
is not judged on brush preparations or picture tiles, and a picture's first
paint is not judged on the frame it is first drawn; a picture drawn again (a
new version, a new scale step) is, and so is one replayed in a lit group. A turned picture refused its one layer (too large, or past
the frame's budget for turned layers) is named once, with its size. New
picture tiles a frame draws are capped too (the lesser of 256 MB and 64
backing stores, at least 64 MB): one past it waits for a later frame, named
once. `examples:check` fails
on these warnings like any other.

Two more warnings compare each drawing with earlier ones, on every frame of a
run and in the same development figures. A redraw counts only when the model
or params are new objects. One says when `draw` returned the same drawing for
10 redraws in a row in `cli run`, 60 on a development page (numbers within a
billionth, so an ease that never quite arrives counts): return the same model
from `tick` instead. The other says when parts of 100 or more nodes, glyphs and
outline points stayed exactly the same for 30 redraws while the rest changed
(400 for 60 on a development page), and names the largest: keep them
in a picture. A placed picture weighs nothing. Each is said once a run.

An effect whose blur passes 256 device pixels, or a shadow whose offset and
blur together pass 1,024, is drawn cut to that and warns once (a scale-up can
widen a legal blur that far).

The counts are the same run to run only for the same lowered input: the same
ratio, canvas, frame sequence and cache history, and the same fonts, since
text drawn in a fallback font takes that font's widths. The budgets were set
with the repository's pinned fonts.

- `cli diff before.png after.png` shows what changed between two frames.
