[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Performance, cost warnings and seeing what you made
<!-- Produced from dapple/facts/perf.yaml at threshold topic; edit the base, not this file. -->

Tools for finding cost and names: `--timing --ratio 2`, `--tiles`, `--scene`, `--detail`, `--outline`, `--zoom`, `dapple diff`, `dapple perf`.

## Performance

A figure can hold 60 frames/s and still waste work on every frame. `run
--timing --ratio 2` shows draw, CPU and GPU time per tick;
[cost warnings](#cost-warnings) name the worst drawings.

- Return the same `model` from `tick` once nothing moves (snap an ease to its
  target when it is close). Otherwise the browser draws the unchanged image
  every tick: an idle worksheet spent 13 ms a tick in `draw` (headless).
  `dapple run` warns after 10 redraws for new models or params with the same
  drawing, naming the model fields that changed; a development page after 60.
- Keep static art in a [symbol](draw-symbols.md): otherwise it is rebuilt and
  redrawn every tick. Two fixed paragraphs in one symbol cut a worksheet's
  `draw` from 13 to 8 ms a tick; a glowing sun in a symbol cut a drawing's
  GPU time from 2.5 to 1.4 ms a tick, because its glow is drawn once.
  `dapple run` warns when parts of 100 nodes, glyphs and points stay the same for
  30 redraws while the rest moves; a development page at 400 for 60.

- Prefer a clip with one simple outline. The GPU can reuse its coverage
  or draw it as triangles. Complex clips can require testing every edge
  at every pixel of the clip box. For a complex outline that stays put,
  try a `d.mask` with the outline in a symbol and measure both versions.

- Effects add passes every frame they are drawn:
  [effects.md](effects.md) gives the cheaper forms.
- Flat symbols with fills, plain strokes, gradients, simple clips, text
  or images can reuse triangles on the GPU. Panning draws the
  visible parts again from those triangles. Zooming may need finer triangles.
  Zoom steps on a 36,000-call symbol took 5 to 14 ms.
- Brushes, effects, masks, lighting or blends can put a symbol on the
  raster path. The GPU saves pixels in blocks up to 2048 device pixels
  across or in a single image for effects that need their surroundings.
  Each new block can walk the entire recording. For a large drawing,
  use [regions](regions.md) to select the subjects in view and add
  detail as you zoom in. Use `run --tiles` to compare with triangle reuse disabled.

## Measuring in a browser

`dapple perf <figure-dir>` measures a figure in a real browser. It starts
a Chrome of its own (`DAPPLE_CHROME` names another binary) at a
fixed viewport and pixel ratio (`--viewport 1512x945 --dpr 2` by
default), loads the figure fresh for each of `--repeat` runs (3),
waits `--warmup` ms (2000), then plays an input script as real mouse
and wheel events. Each step of the script is a line of the summary:
frame intervals, frames shown per second and the gaps between them
(pan smoothness), the time from an input event until the renderer has
finished the frame that shows it (the compositor shows it after), and
long animation frames. Below: the
runtime's phases by time (`update:<type>`, `freeze`, `draw.view` (your
`draw`), `draw.record` (`draw` and its checks), `hit.test`,
`render.lower`, `render.encode`, `present.html`, …), the symbol keys
recorded and drawn afresh, and the longest frames with what ran in
them. Phases nest: `draw.view` runs inside `draw.record` and inside
`hit.record` (a drawing recorded again for a hit test), and `render.*`
inside `present.render`. It writes `perf.json` and `summary.txt` to `--out`
(`perf-out`); `--trace` also writes a Chrome trace per run (open it in
the DevTools Performance panel) and adds garbage-collection time and
JavaScript time by function (self and total).
`--dev` turns on the cost and same-drawing checks a live page runs;
`--headed` opens a window (its frames follow the display's rate).
`--clock` and `--zone` pin [wall time](contract.md#wall-clock) as in `run`.
Use `--date YYYY-MM-DD` alone for midnight UTC (default `2026-01-01`).

```sh
dapple perf <figure-dir> --script steps.json
```

`--script steps.json` is `{ "steps": [...] }`, in canvas pixels, each
step one of `{ "do": "idle", "ms" }`,
`{ "do": "wheel", "at": [x, y], "dx", "dy", "ms", "every"? }` (CSS
pixels in all, one event every `every` ms, 16 by default),
`{ "do": "pinch", "at", "scale", "ms" }`,
`{ "do": "drag", "from", "to", "ms" }`, `{ "do": "click", "at" }`,
`{ "do": "param", "name", "values", "ms"?, "every"? }` (`{i}` in a text
value is the send's number) and `{ "do": "press", "name" }`, each
with an optional `"label"`. Without a script it idles, pinches in,
pans by the wheel, drags and pinches out, using only the gestures the
figure takes. In a checkout, `test/gpu/perf-map/` holds a heavy benchmark map and
its scripts.

## Faint marks

Headless runs warn when a brushed mark's peak opacity is below 8%.
This measures alpha after paint, brush and paper grain. Visibility also
depends on the background. The warning gives the line and center, for example
`faint mark (curve centered at (120,80) in canvas coordinates): peak opacity 5%`.
Inside a symbol the center uses its coordinates. For intentional texture
set `gesture: { faint: true }`. Shape, group and use `opacity` are excluded,
so fading with `d.use(…, { opacity })` does not warn. The warning says when
the mark is inside a clip, and a mark its clip hides completely does not
warn. In a frame with at
least 30 bristle marks from one call site in the same symbol or on the
canvas, fewer than 10% faint marks there count as texture. Warnings are
grouped by source line with at most eight detailed reports per run.

Shading inside a shape: fill the shape, clip to it and draw marks, then draw
its outline last. The clip includes the inside half of the outline, so marks
drawn after the outline cover part of it.

```ts
const HATCH: Style = { stroke: "#3f7f3a", strokeWidth: 2.5, brush: "pencil" };
const OUTLINE: Style = { stroke: "#1f2a1f", strokeWidth: 3, brush: "ink" };
const ROWS = Array.from({ length: 20 }, (_, i) => i);

return [
  d.curve(BODY, true, { fill: "#7ccf6a" }),                                   // 1. flat base color
  d.clip(d.curvePath(BODY, true),                                             // 2. marks, kept inside the shape
    ROWS.map((i) => d.line(100 + i * 8, 300, 140 + i * 8, 200, HATCH))),
  d.curve(BODY, true, OUTLINE),                                               // 3. the outline, last
];
```

## Seeing what you made

- `run --zoom x,y,w,h[@scale]` (repeatable) writes an enlarged crop of that
  region beside each snapshot (`tick-0000-zoom1.png`, nearest-pixel,
  scale 3 by default). At 1× an image hides grain, bristle streaks and edges.
  `dapple zoom out/tick-0000.png x,y,w,h` crops an image you already have.
- `run --ratio 2` renders at twice the pixel density, as a phone screen does.
- `run --scene` writes each snapshot's drawing into the transcript as an
  indented outline, with symbol versions and each light's peak;
  `--scene first` writes only the first snapshot's. Use it to check what `draw`
  returned: what is inside which group, and in what order. The outline describes
  geometry at recorded precision, `fillRule`, `clipRule`, stroke width (and cap, join or dash when not the default),
  points or commands (long lists show the first few and a hash of all), a line's
  endpoints, gradient stops, a text's position and where its first line
  starts, effects and material values. Hashes can collide. Compare images
  to verify the pixels. Each line ends with
  `  @figure.ts:42`, the figure line that made it. `diff -u` of two
  outlines is the code-side complement to `dapple diff`'s image: it names the
  node and the line that changed. A line inserted above shifts every `@` line
  below it, so for a diff add `--no-scene-lines`, which leaves them out.
- `run --detail` writes, per snapshot, where its drawing is spent:
  every shape and text drawn (a symbol's body counted once per
  use) under the figure line that drew it, with how many are off the
  canvas and how many are under 1 and under 3 device pixels across, then
  the symbols by key with their uses, versions and shapes per
  use. A line drawing thousands of shapes mostly under 3 pixels at
  a zoom is a candidate for drawing less at that zoom.
- `run --outline` draws over every snapshot the box of each placed
  symbol (magenta, labelled with its key), each clip region (cyan), and each
  `d.debugBox(label, x, y, w, h)` the drawing returns (yellow; e.g. its hit
  areas). Without the flag, `debugBox` draws nothing.
- `run --hits` draws where each named drawing takes a click, `hitPad`
  included, over every snapshot, from the hit test itself
  ([input-hits.md](input-hits.md)).
- `run --timing` renders every drawing, including those skipped by
  capture. It adds no draws while the figure sleeps. Each snapshot lists
  render passes, brushed strokes, work counters, and CPU and GPU time.
  The summary gives average, 95th percentile and worst `draw` and
  `update` times, GPU and CPU percentiles over rendered ticks or inputs,
  the slowest tick or input, how many had GPU timestamps, and the
  drawings that did the most work. The first render is reported
  separately because it fills the caches. Times vary from run to run.
  Measure with `--ratio 2`, the screen most people see.

## Cost warnings

Frame budgets apply to `time: "always"` and to consecutive ticks with
`time: "request"`, starting with the second. An input at rest has no
frame budget. `--timing` still shows the renderer's work counters:
texel reads and passes by effects, brushed strokes prepared afresh, brush dab
pixels, pixels redrawn for symbols, clip edge tests (a clip that is not one
simple shape tests every edge of its outline at every pixel of its box),
texel reads by lighting, and pixels composited from isolated groups and
uses of symbols laid over one another. A bristle stroke's dab pixels count
about half a dab per bristle, since each bristle lays its own strip. A run that draws more than 400
different symbol keys warns once: a key made new each tick defeats the
kept raster. A tick over budget writes a warning
to the transcript and to the terminal, once per counter and top drawing:

```
slow tick 0: 120 effect passes, over the budget of 100 effect passes for ratio 2. Most from circle "spark-0" (5 effect passes), …
```

In a browser only development figures warn (the playground, live pages, a
figure mounted with `costWarnings: true`); a published figure says nothing.
It names up to three drawings (by `name`, else by call and position) and the
change that fixes them, at most twice per counter in a run. Headless runs
check frame budgets on captured drawings by default. With `--timing` they
check every drawing that has a frame budget. Ratio 1 and ratio 2
have budgets of their own; other ratios use ratio 2's. A lit group is judged
by its own counter (its pixel count times its lights, and its bevels'
blurs). A tick that refills emptied caches (the first, a figure waking, or a
snapshot after ticks a run did not render)
is not judged on brush preparations or redrawing symbol pixels, and a symbol's first
paint is not judged on the tick it is first drawn; a symbol drawn again (a
new version, a new scale step) is, and so is one replayed in a lit group.
If a turned symbol is too large for one image or exceeds the tick's
budget for turned images, the warning names it once and gives its size.
`examples:check` fails on these warnings like any other.

Two more warnings compare drawings on consecutive budgeted ticks in a
run and in the same development figures. A redraw counts only when the model
or params are new objects. Sound activity can suppress the idle warning.
Silence from these checks cannot establish that a drawing is correct. One says when `draw` returned the same drawing for
10 redraws in a row in `dapple run`, 60 on a development page (numbers within a
billionth, so an ease that never quite arrives counts): return the same model
from `tick` instead. The other says when parts of 100 or more nodes, glyphs and
outline points stayed exactly the same for 30 redraws while the rest changed
(400 for 60 on a development page), and names the largest: keep them
in a symbol. A placed symbol weighs nothing. Each is said once a run.

An effect whose blur passes 256 device pixels, or a shadow whose offset and
blur together pass 1,024, is drawn cut to that and warns once (a scale-up can
widen a legal blur that far).

The counts are the same run to run only for the same lowered input: the same
ratio, canvas, tick sequence and cache history, and the same fonts, since
text drawn in a fallback font takes that font's widths. The budgets were set
with the repository's pinned fonts.

- `dapple diff before.png after.png` shows what changed between two images.
