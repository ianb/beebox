# Using dapple: the CLI, inputs files and the React figure

The reference for running figures headless, scripting their input, and
embedding them in a page. For what a figure is and how to write one, start
with [docs/start.md](./docs/start.md); for the project itself, the
[README](./README.md).

Commands here use `dapple`. In a project with `@ianb/dapple` installed, run
`npx dapple` or `pnpm dapple` from the project root. In a checkout, run
`pnpm cli` from the repository root. For installed examples, prefix
`src/examples/` with `node_modules/@ianb/dapple/` in command arguments.

## What draws

An explicit `renderer` on the mount or React component takes priority over
`manifest.renderers.preferred`. Otherwise an untimed figure defaults to SVG
if its first drawing is supported. Timed figures and those needing GPU
features default to WebGPU. Headless uses Dawn (the `webgpu`
package). A headless run needs a GPU adapter: a GPU with its driver,
or on Linux a software Vulkan driver such as Mesa's lavapipe. Without one,
`run` writes the transcript and throws `NoGpuAdapterError`, whose message lists
possible causes. The GPU renderer reports `NoWebGpuError` without WebGPU.
`mountFigure` also accepts `renderer: "svg"`. On a live page use
`?renderer=svg&s=<figure-key>` for live SVG and figure selection.
`dapple perf --renderer gpu` (default) and `dapple perf --renderer svg` measure each.

Runs are deterministic: time is a fixed timestep, randomness is seeded, and
`Math.random` / `Date.now` / `performance.now` / argless `new Date()` are
disabled inside a figure. Declare `seed: true` for `u.random()` and `clock: "date"` for
the date. The [wall clock](./docs/contract.md#wall-clock) also supports
`"hour"`, `"minute"` and `"second"`. It runs live in the browser and is
frozen between scripted changes headless. Two runs give byte-identical snapshots within one
runtime on one machine (`--timing` lines measure the clock and vary). Between a browser and a headless run, or two machines, pixels can
differ slightly.

## Run

Choose when the figure gets ticks in [`accepts.time`](docs/contract.md#time-and-sequences).

| `accepts.time` | Without `--ticks` | Script |
|---|---|---|
| omitted or `"none"` | Draw once, then after each input | Sequence only. Omit `--ticks`. |
| `"request"` | Run to rest after the last action | Sequence or timeline |
| `"always"` | Run at least 120 ticks, extending to fit the script | Sequence or timeline |

`--ticks N` runs ticks 0 through N−1, disabling automatic waits. For example,
`--ticks 41` ends at tick 40.
Tick 40's inputs precede its tick message, if due. Its snapshot follows both.
A sleeping model skips messages while simulated time passes. An alarm jumps
to its absolute tick. For continuous motion use a fixed duration.
`--rest-limit` caps each wait for rest at 36,000 delivered ticks by default.
Exhausting it fails the run and reports the position and outstanding wake.

`sound` can return voices with `at: "now"` even without ticks. For untimed
audio, initialization and input 1 start at zero. Each further action adds
`--input-ms` milliseconds (default 1000). Timed figures can also queue numeric
starts during sleep. Fixed runs cut off at their horizon. Untimed and
until-rest recordings include the tail.

```sh
dapple run <figure-dir> [--moment name] \
  [--ticks 120] [--inputs inputs.json] [--out out/] [--seed 42] [--param name=value]... [--tick-rate 60] \
  [--date 2026-01-01 | --clock 2026-01-01T00:00:00Z --zone UTC] [--rest-limit 36000] [--input-ms 1000] \
  [--every 30] [--zoom x,y,w,h[@scale]]... [--ratio 2] [--scene [first]] [--no-scene-lines] [--detail] \
  [--outline] [--hits] [--timing] [--tiles] [--svg] [--note text] [--no-typecheck]
```

Each figure is a directory with `figure.ts`, `dapple.json`, sibling helpers,
assets and input files. Run `dapple manifest <figure-dir>` after changes.
Add named moments and a preview as in [the contract](docs/contract.md).
Use `--moment name` in place of input, time and seed flags. For example,
`dapple run src/examples/lamps --moment warming --out out` replays
through tick 60. Run `dapple manifest <figure-dir> --check` to verify the
mirror and render every moment with each renderer in `renderers.checked`.

A Node host can jump to a named moment with the same recipe the gallery
uses. Import `readManifest`, `momentRun`, `toTeaModule` and `teaRun` from
`@ianb/dapple/headless`. With the entry already imported as `figure`:

```ts
const module = toTeaModule(figure);
const manifest = readManifest(dir);
const recipe = momentRun(dir, { manifest, module, name: "warming" });
await teaRun({
  module, sketchPath: dir, outDir: "out", tickRate: 60, every: 0, ...recipe
});
```

Read the last capture in `out/captures.json` for the resulting image.
The recipe replays from initialization, so starting at a moment also
reproduces the effects of earlier inputs.

`run` first type-checks the figure, the files it imports and its exports
against the TEA contract; a type error stops the run with exit 1 and is listed
in the transcript. `--no-typecheck` skips the check, for runs that time the
renderer.

`--clock` takes an ISO instant with Z or a numeric offset. `--zone` takes an
IANA name. They default to `2026-01-01T00:00:00Z` and `UTC`. Use
`--date YYYY-MM-DD` alone for midnight UTC. Omit all three for a replay.
The transcript header gives the initial reading. `--ratio` sets the pixel density (default 1). `--tiles` disables triangle reuse for comparison. Symbols then use saved pixels. `--scene` writes each
snapshot's drawing as an outline into the transcript (`--scene first`: only the
first), each node's line ending with `@file:line` of its figure call;
`--no-scene-lines` leaves those out, so `diff -u` of two outlines (the code-side
complement to `dapple diff`'s image) shows recorded changes. Long lists use hashes, so check pixels too. `--detail` lists, per snapshot, the
figure lines that drew the most shapes (symbols counted per use), with how many are off the canvas or under 1
and 3 device pixels, then the symbols by key: where to simplify at a zoom. `--outline` draws symbol, clip and `debugBox` outlines over each
snapshot; `--hits` draws, over each snapshot, where a click at
each point would land (each named drawing's hit area, its `hitPad` hatched)
and adds a line of each name's area; `--timing` renders every drawing and adds
render counts, work counters, CPU and GPU times and the new symbol versions by key, with their
cost, to the transcript (see
[docs/perf.md](./docs/perf.md#seeing-what-you-made)). Frame budgets apply during continuous time or consecutive requested ticks.
An input at rest still has timing data. A tick that does too much
work (many separate effects, brushed strokes prepared every tick, a large
symbol redrawn every tick) warns on stderr and in the transcript
([cost warnings](./docs/perf.md#cost-warnings)).

### SVG and raster comparison

Use `dapple svg src/examples/lamps --moment warming --out lamps.svg` for
one file without a GPU. Omit the moment to draw immediately after init.
The default destination is `<figure-name>.svg` in the current directory.

`dapple run --svg` also writes every captured GPU drawing as an SVG. Both
exports use the manifest title and description, keep text as text, and
give named drawings titles and accessible labels. See [renderer coverage](docs/svg.md)
for differences, omissions and the names used by manifest checks.

`dapple raster tick-0000.svg` draws it
in headless Chrome as `tick-0000.svg.png`, so `dapple diff tick-0000.png
tick-0000.svg.png` shows where the two differ.

### Zoom

`--zoom` (repeatable) also writes an enlarged crop of that region beside every
snapshot (`tick-0000-zoom1.png`, nearest-pixel, scale 3 by default) and
lists it under the snapshot in the transcript. Use it to judge brush texture and
edges, which a whole image at 1× hides. To crop an image you already have:
`dapple zoom out/tick-0000.png 90,80,160,120@4`
writes `out/tick-0000-crop-90,80,160,120.png`.
`run --zoom` uses logical canvas pixels even at `--ratio 2`. `dapple zoom` and
`sheet --crop` use PNG pixels. Both zoom commands require whole-pixel
rectangles, a scale from 1 to 16 and at most 2400 output pixels per side.

### Checkpoints

With `DAPPLE_CHECKPOINTS=<dir>` in the environment,
each run that reaches a recorded result saves a numbered checkpoint there.
Setup failures (including type and import errors) have no checkpoint.
It copies all sibling `.ts` files and eligible images, including unused
ones, the inputs file, snapshots and transcript, and
`meta.json` (time, arguments, errors, and `run --note "what I changed"`).
`dapple checkpoints <dir> [--out page.html] [--title text]` turns them into one
self-contained page with a slider: each render's image, note, changed lines
per file, and source. It records how a drawing was developed, one look at a
time.

### Comparing images

`dapple diff <before.png> <after.png> [--out dir]` (experimental) writes views of
what changed between two images: `highlight.png` (the second image grayed,
magenta where pixels got darker, green where they got lighter),
`change-N.png` (each separate changed region cropped and enlarged, before and
after), `side-by-side.png`, and `stats.txt` (pixel counts and where each
change crop is). Look at the highlight first to find the edits, then the
change crops to judge them.

`dapple animate <out> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100]`
makes a run's snapshots into one looping animated WebP: render with
`--ticks <loop length> --every 1`, then animate the out directory.
The capture index preserves the duration of holds. Gaps in a timed run
outside those holds are errors. For an untimed run give `--fps` to make a
slideshow of its captures, including repeated images.
`--nearest` enlarges with hard pixels (whole-number scales); quality 100,
the default, is lossless. Timing and the pixel-art workflow:
[docs/pixel-art.md](docs/pixel-art.md#exporting-an-animation). A quality
below 100 is lossy and about the size `img2webp -lossy` writes.

`dapple sheet <out> [--ticks 0,24,48 | --inputs 0,1,2 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png]`
lays snapshots for chosen ticks of a run side by side in one PNG (default
`<out>/sheet.png`; every snapshot when a run has at most 12, else eight evenly spaced ticks), each cell labeled with its
tick number; `48 ← 30` means tick 48 shows the capture from tick 30.
`--crop` shows the same region of each snapshot. Use it to judge motion from
one image. Untimed sheets default to all captured positions, including
input 0. Select specific input numbers with `--inputs 0,2,5`.

### Run warnings

`dapple run` empties its output directory before checking the figure. Give it a
dedicated directory. The CLI refuses an existing file, a symlink, the
working directory or a directory containing the figure or inputs file.
Type, import, date, inputs and gesture errors exit 1
with a fresh `<out>/transcript.md`. A render writes `<out>/tick-NNNN.png` or `<out>/input-NNNN[-label].png`
images and prints the transcript path and number of ticks or actions. The final image
list includes zooms and SVGs in write order, relative to the working directory.
Above 12 files it shows the first and last four with a count. The transcript
names every file, including earlier PNGs reused by unchanged captures. Undeclared scripted
actions, including keys, fail before rendering. Warnings use `warning: tick N: …` or `warning: input N: …` for an untimed run. A
closing line after the transcript path counts them; warnings are advisory and
exit 0. A figure raises its own with `u.warn(key, message)` (in `update`) or
`d.warn(key, message)` (in `draw`): one line per key and call line with the
figure's `file:line`, listed in the closing summary with the ticks it fired on
(`prob-sum: ticks 12–40, 29 ticks`), with no extra snapshot. A figure error, or a figure's `console.error`, prints one line and
exits 1 (the transcript is still written, with the line tick-tagged). The
transcript ends with a summary line when some redraws drew the same drawing. A run that takes longer than 3
seconds prints `120/700 positions, 9 s` to stderr every 3 seconds.

Read `transcript.md` for warnings.
For several snapshots, run `dapple sheet out`
and open `out/sheet.png`, then open individual snapshots only for a closer look.
For a still, just open its one image.

Run one heavy GPU process at a time on a machine: several large renders at
once have crashed the GPU driver. The `dapple` launcher and the checkout’s GPU tests
run under the lock that `DAPPLE_GPU_WRAPPER` names, if set; wrap other GPU
work in the same lock.

## Inputs file

Use one JSON array. Choose one form for the whole file, apart from the recorded `clock-start` and `motion` metadata.

**Sequence.** Omit tick numbers. Each action can target what the preceding
one drew. A request figure normally runs to rest after each action. To see
the middle of the [button dip](docs/contract.md#time-and-sequences), follow
the press immediately with `advance`. It captures after four positions here,
including the press position. A second press interrupts the first.

```json
[
  { "type": "button", "name": "dip" },
  { "type": "advance", "ticks": 4, "label": "halfway" },
  { "type": "button", "name": "dip" },
  { "type": "rest", "label": "up again" }
]
```

A standalone `advance` adds a positive number of positions. `rest` waits for
`wake` to return `"never"` and captures there. Both take optional labels.
Without time, omit `advance`. A `rest` then works like a `snapshot` and
captures the current result without advancing. For
a clockless sequence see [Town map](src/examples/town-map/inputs.json).
A sequence `mousepath` visits each point once. Omit `ticks` on that path.

**Timeline.** Give every entry a zero-based `tick`. Existing tick-based
timelines still work. At N the runtime handles inputs in file order before
any tick message. Each sees preceding model changes. All hit the previous committed
drawing. At tick 0 this is the initial drawing.

```json
[
  { "tick": 6, "type": "mousedown", "x": 200, "y": 150 },
  { "tick": 8, "type": "mousemove", "x": 212, "y": 144 },
  { "tick": 17, "type": "mouseup", "x": 260, "y": 120 },
  { "tick": 30, "type": "mousedown", "target": "pan-left" },
  { "tick": 40, "type": "snapshot", "label": "mid-arc" },
  { "tick": 55, "type": "param", "name": "speed", "value": 2.5 },
  { "tick": 90, "type": "keydown", "key": "r" },
  { "tick": 110, "type": "button", "name": "reset" }
]
```

- Input types are `mousedown`, `mouseup`, `mousemove`, `mouseleave` (no
  position: the pointer left the canvas), `keydown` and `keyup`. The figure's
  `accepts` declaration determines which `pointer` or `key` messages reach
  `update`. A `mouseup` may hold `"cancelled": true` for a press that ended
  without a lift. For `pointer: ["down", "up"]`, script a `mousedown` and a
  `mouseup`. For `pointer: ["up"]`, script only the `mouseup`.
- For `pointer: ["click"]`, script a `mousedown` and a `mouseup`. Only a
  completed click delivers a message. A change of target, too much movement
  or cancellation can leave the pair without a verdict. `(unhandled)` means
  `update` received a message and returned the same model without calling
  `u.handled`. See [pointer messages](docs/input-messages.md#pointer-messages).
- `wheel` and `pinch` script gestures for a figure whose `accepts` export
  declares them: `{ "tick": 30, "type": "wheel", "x": 400, "y": 300, "dy":
  120 }` (`dx`, `dy` default 0, not both 0) and `{ "tick": 40, "type":
  "pinch", "target": "park", "scale": 1.25 }` (above 0, not 1). Give both `x`
  and `y` or a `target`. An aimed gesture does not move the scripted pointer.
  A gesture the figure does not declare fails the run.
- `mousepath` scripts a pointer moving: `{ "tick": 100, "type":
  "mousepath", "points": [[40, 200], [300, 120], [520, 180]], "ticks": 60 }`
  is one `mousemove` a tick from tick 100 to 160, walking the line through
  `points` at an even speed, first at its first point and last at its last.
  Each move is an ordinary `mousemove` in the entry's place in file order.
  Put a `mousedown` before it and a `mouseup` after it for a drag. The moves
  between its first and last do not make the runtime save snapshots (see
  [Capture policy](#capture-policy)).
- A mouse entry can aim by name instead of by position: `"target": "pan-left"`
  clicks the center (in whole pixels) of the topmost drawing with that `name`
  in the image drawn before the input, at any depth and inside placed
  symbols. Give `target` or `x`/`y`, not both. When no drawing has the name,
  or its center lands on another named drawing or on nothing named (a ring's
  hole), the run stops with an error that says what the center hit; aim with
  `x` and `y` then. A tick-0 input can aim at the initial drawing. A
  browser's recorded inputs keep `x` and `y`, and the details below that
  differ from their defaults.
- A mouse entry (and a `mousepath`) may hold `"shift"`, `"alt"`, `"ctrl"` and
  `"meta"` (true or false; default false) and `"pointerType"` (`"mouse"`,
  `"touch"` or `"pen"`; default `"mouse"`); a `mousedown` or `mouseup` may hold
  `"button"` (`"left"`, `"middle"`, `"right"`, `"back"` or `"forward"`;
  default `"left"`). These names are reserved: a wrong value is an error naming
  the key, and `button` on a move is refused. Other keys are ignored, so saved
  host events that carry `handled`, `changed` and `targets` replay. A declared `click`
  takes a press and release on the same target within 6 canvas pixels.
  Declared inputs carry no click count.
- `param` sets a declared param and sends a `param` message only with `notify: true`. `button` presses a declared
  button and becomes a `button` message. Both are checked against the figure's `accepts.params` before tick
  0. Unknown names and wrong value types fail. A scripted number need only
  be finite. It can exceed the bounds or miss the step, unlike a slider.
- `snapshot` (`{ "tick", "type": "snapshot", "label"? }`) saves the
  image after that tick without sending a message to `update`, and its `label` goes to the tick heading
  (`### tick 40 — mid-arc`). It is the scriptable twin of `d.snapshot(label?)`.
- `{"type":"clock","instant":"2026-01-01T00:01:00Z"}` sets wall time.
  Add a tick on a timeline. Only a change visible at the declared grain
  sends a `clock` message. A browser recording includes `clock-start`
  with `instant`, `zone` and `reading`, then each change with its `reading`.
  `parseTeaScript` preserves that metadata. Pass its `clock` to `teaRun`.

Each interaction line in the transcript gets an engagement verdict
(`pointer down (200,150) → grab`); see
[docs/input-messages.md](./docs/input-messages.md#engagement-verdicts).

## Capture policy

The recorder saves first and final images, inputs, ordinary logs, explicit
snapshots and transitions to rest. Warnings alone and interior `mousepath`
moves do not trigger capture. Timed runs also capture every 30 positions by
default. `--every 0` disables periodic capture. A single observation can cover
many sleeping positions.

Timed runs use `tick-0040.png`. Untimed runs start at `input-0000.png`.
The first action produces input 1. A following snapshot labeled “First press”
names its image `input-0001-first-press.png`. Labels use at most 48 lowercase
ASCII letters, digits and hyphens. A repeated image reuses the preceding PNG.

`captures.json` records the run kind, completion, number of positions, timed
rate and duration, and each capture's position, inclusive `through` position,
labels, file and reuse flag. Inspect the index to find a held or reused image.
Sheets and animations also read older output directories without an index.

## Worked example

[`src/examples/bounce/figure.ts`](./src/examples/bounce/figure.ts) +
[`bounce/inputs.json`](./src/examples/bounce/inputs.json): a ball
you press on, carry and throw; `r` resets it. A press on the ball (named
`ball`) enters a held mode that keeps where on the ball you took it; each
move carries it; the release throws it with the last move's velocity:

```sh
dapple run src/examples/bounce \
  --inputs src/examples/bounce/inputs.json --out out
```

The transcript gives each interaction its verdict:

```md
**[tick 10]** pointer down (150,244) on ball → grab

**[tick 11]** pointer move (159,237) on ball → drag

**[tick 19]** pointer up (222,188) on ball → throw

### tick 34 — thrown
![tick 34 — thrown](tick-0034.png)
```

## Examples

Each directory in `src/examples/` holds `figure.ts`, `dapple.json` and an
`inputs.json` that drives it. The entry’s header comment
states the one thing it shows and the doc section that links it.
In a checkout, `dapple examples check` runs every example from its
inputs file, twice: it fails on a type or lint error, a transcript warning,
a scripted input that reads `(unhandled)`, or two runs that differ. The
[examples page](https://dappledraw.dev/examples.html) shows them all;
a checkout builds it with `pnpm run build:playground <file.html>`.

| Example | Shows |
| --- | --- |
| [`bounce`](./src/examples/bounce/figure.ts) | a drag as a mode: grab offset, throw, key reset |
| [`orbit`](./src/examples/orbit/figure.ts) | every param kind except `text`; a button resets the model and leaves the params; clicking a moving body by name |
| [`scale`](./src/examples/scale/figure.ts) | names on nested drawings, `targets`, `row` and `column` |
| [`answer-box`](./src/examples/answer-box/figure.ts) | a typed answer over the canvas (`text` param, `d.control`); `summary` |
| [`sound`](./src/examples/sound/figure.ts) | sounds chosen by meaning; a voice id per sound; when a new voice starts |
| [`callouts`](./src/examples/callouts/figure.ts) | a plant cell with nine labels, one pinned and the rest placed by [`d.callouts`](./docs/callouts.md) |
| [`pinwheel`](./src/examples/pinwheel/figure.ts) | [first figure](docs/start.md#the-contract) with requested ticks, named hits and an [HTML host](docs/embed-html.md) |
| [`lamps`](./src/examples/lamps/figure.ts) | animation timed from an input: a start tick per id, then tweens of `tick - start` |
| [`motion`](./src/examples/motion/figure.ts) | motion in seconds with the `/motion` helpers: a `series` schedule, a timed `walk`, waves, `jiggle` and `spring` |
| [`creature`](./src/examples/creature/figure.ts) | living motion with `/creature`: a gait from distance walked, blinking and breathing faces, a hammer `strike`, a `trail` |
| [`pan-zoom`](./src/examples/pan-zoom/figure.ts) | a drag or the wheel pans and a pinch zooms about its point (`accepts.wheel` and `accepts.pinch`), clamped at the map's edges; a click that skips a cancelled release |
| [`regions`](./src/examples/regions/figure.ts) | zoom in on a ladybird to see spots and then dew appear by on-screen width ([regions](./docs/regions.md)) |
| [`town-map`](./src/examples/town-map/figure.ts) | a town drawn in one symbol, with `d.popup` Markdown cards that follow a pan, a `#msg:` link back into `update` and `d.buttons` for zoom and labels |
| [`images`](./src/examples/images/figure.ts) | an image file beside the figure: imported as bytes, declared in `images`, drawn with `d.image` at several sizes |
| [`pendulum`](./src/examples/pendulum/figure.ts) | physics advanced in `update` at a fixed tick rate; a slider on the canvas |
| [`paint`](./src/examples/paint/figure.ts) | strokes from the pointer kept as data, drawn through a chain of symbols |
| [`brushes`](./src/examples/brushes/figure.ts) | ten brush presets and five pressure profiles |
| [`brush-samples`](./src/examples/brush-samples/figure.ts) | every brush preset in one picture, at two widths |
| [`paint-mixing`](./src/examples/paint-mixing/figure.ts) | color jitter, smudge, wet paint and paper |
| [`looks`](./src/examples/looks/figure.ts) | wash and hatching on one drawing |
| [`effects`](./src/examples/effects/figure.ts) | blur, glow, shadow, mask fade, tween, color adjustment |
| [`shader`](./src/examples/shader/figure.ts) | a WGSL paper and pigment effect with changing dusk inputs |
| [`night-room`](./src/examples/night-room/figure.ts) | a lit room: lights, materials, caster heights, tone curve, a flickering lamp |

## React figure (`./react`)

`@ianb/dapple/react` exports `<DappleFigure>` — the browser TEA runner
(runtime + generated controls) as a React component. It is mounting + prop
plumbing + lifecycle only; the runtime, view, and controls are the single
browser implementation, imported, not reimplemented. `react` is an **optional
peer dependency** — only consumers of `./react` need it; importing `.` or
`./eslint` never resolves React.

```tsx
import { DappleFigure } from "@ianb/dapple/react";
import * as orbit from "./orbit/figure.js";
import manifest from "./orbit/dapple.json" with { type: "json" };

<DappleFigure module={orbit} manifest={manifest} />;
```

**SSR-safe.** No `window`/`document`/canvas is touched at the top level or during
render. `useSyncExternalStore` reports server-vs-client, so the server (and the
first hydration pass) render a plain placeholder `div`; the runtime is created in
an effect, only on the client. `react-dom/server`'s `renderToString(<DappleFigure
module={orbit}/>)` never throws and never emits a `<canvas>` (see
`test/react-ssr.test.tsx` in a checkout).

### Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `module` | TEA figure module | — | The named exports to run. See the restart rules below. |
| `manifest` | object | — | Pass the imported `dapple.json` for the accessible description, renderer and presentation defaults. |
| `renderer` | `"svg"\| "gpu"` | automatic | Override renderer selection. SVG names become titles and accessible labels. Only figures declaring keys take keyboard focus. |
| `reducedMotion` | boolean | viewer preference | With `motion: true`, read `u.reducedMotion` at mount. Recordings include a leading `{"type":"motion","reduced":true}` or its false counterpart for replay. |
| `onWakeChange` | function | — | Reports changes to the wake schedule. |
| `seed` | `number` | `42` | Changing it re-runs the figure from tick 0. |
| `clock` | ISO instant | live | Pin wall time to this instant. |
| `zone` | IANA name | viewer's zone at mount | Interpret the live or pinned instant in this zone. |
| `today` | `"YYYY-MM-DD"` | unset | Pin to UTC midnight. Use alone. |
| `autoplay` | `boolean` | `manifest.presentation.autoplay`, then `true` | `false` renders the starting image, paused before tick 0 (a Play button starts it). |
| `showControls` | `boolean` | `manifest.presentation.panel`, then `true` | The generated param panel + a play/pause + restart toolbar. |
| `showRecorder` | `boolean` | `false` | The live recorded-inputs (`{tick, type, …}`) viewer. |
| `height` | `number` | — | Display height in CSS px; the canvas scales to fit (aspect preserved). Without `height` or `scale`, the canvas fills its host's width. |
| `scale` | `number` | — | Display-scale multiplier over the intrinsic size (wins over `height`). |
| `initialParams` | partial record | — | **Uncontrolled**: overrides declaration defaults for the initial run. |
| `params` | record | — | **Controlled**: the host owns the values (see below). |
| `onParamsChange` | `(values) => void` | — | Reports the applied param values after a change. |
| `onEvent` | `(entry) => void` | — | Streams each recorded input entry as it dispatches. |

**Size.** A figure (here or from `mountFigure`) fills its host's width, keeping
the figure's logical size (`size`), and no taller than 90% of the viewport; a host
that wants it smaller narrows its container. It draws at the device pixels it
is shown at (at most 2 per CSS pixel, 6 megapixels in all), and draws again at
the new size once a resize has held for 150 ms. The figure's coordinates do
not change.

A figure without time has no playback controls. The imperative
[`MountHandle`](docs/embed-html.md) exposes `accepts`, `nextWake`, `atRest`,
`asleepUntil` and `suspended`. An alarm is pending work even when the figure
is asleep. Repainting and playing sound can continue at rest.

Controls are plain HTML inputs generated from the figure's `accepts.params` declaration
(the same `controlModels` mapping the browser playground uses). A widget edit
calls back into the runtime's `setParam`/`press` — the same path a scripted
input takes — so widgets dispatch, they never poke model state.

### Module identity

The runtime is (re)created when the figure identity changes — but identity is
keyed on the module's **sub-references** (`init`, `update`, `draw`, `accepts`,
`wake`, `sound`, `summary` and `images`). The logical size, `seed`,
`clock`, `zone`, `today`, `autoplay`, `renderer`, `manifest` and `reducedMotion`
also restart it. Wrapper identity is ignored. An inline literal built from
top-level functions is stable across parent re-renders. Include `wake`
exactly when `accepts.time` is `"request"`, as in this example.
A [`size` function](docs/contract.md) is read with the starting params
(`params`, else `initialParams`) when the figure mounts for a new module
or seed. A later param change does not resize the figure.

```tsx
// Safe: composed from stable top-level references — the figure keeps
// running across re-renders (no reset to the starting state, no reseed).
<DappleFigure module={{ init, update, draw, accepts, wake }} />;
```

Keep `accepts` a stable reference too (define it at the top level, or memoize it)
— it is keyed the same way. Changing any of those references restarts
the figure. If an update or draw throws, the loop stops and a small inline
error box replaces the running readout.

### Uncontrolled vs controlled

- **Uncontrolled** (`initialParams`, no `params`): param state lives inside the
  figure. `onParamsChange` reports each applied change so the host can observe
  (e.g. persist) without owning the values.
- **Controlled** (`params` + `onParamsChange`): the host owns the values. A
  widget edit calls `onParamsChange`; the host updates `params`; the figure
  diffs the new `params` and dispatches the changes through the normal `param`
  message path (`runtime.setParam`) — never by poking model state. Host-injected
  changes (not just widget edits) flow the same way.
- **Imperative** (`mountFigure`): the returned handle's `setParam`/`press`
  push values in and `onParamsChange` reports them out ([docs/embed-html.md](./docs/embed-html.md#controls-from-the-page)).

`onEvent` streams recorded inputs with extra fields. On a handled action
or parameter change it includes the result of `summary(model)` when provided.
The replay log omits this extra data. Saving a full replayable session is likewise a
host-side choice.

### Persistence is host composition

Persistence isn't a component feature — it falls out of controlled mode. Own the
values in the host and write them wherever you like (a beebox card,
`localStorage`, anything):

```tsx
import type { ParamRecord } from "@ianb/dapple/react";
const KEY = "my-figure-params";

function PersistedFigure() {
  const [params, setParams] = useState(() => {
    const saved = localStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : { brush: "ink", strokeWidth: 6 };
  });
  const onParamsChange = useCallback((values: ParamRecord) => {
    setParams(values);
    localStorage.setItem(KEY, JSON.stringify(values)); // restore on reload
  }, []);
  return <DappleFigure module={brushes} params={params} onParamsChange={onParamsChange} />;
}
```

### Demo

`src/dev-demo/main.tsx` embeds two figures — orbit (uncontrolled, controls +
recorder + an `onEvent` readout) and brushes (controlled, wired to `localStorage`
with a "clear saved state" link). In a checkout, build the self-contained page with the following command.

```sh
pnpm run build:dev-demo <file.html>
```

A host imports the
stylesheet once: `import "@ianb/dapple/browser/figure.css"`.

## From another project

Run `dapple agent-setup` from the project root for instructions that
point future agents to the installed docs. It prints without writing.
See [the setup options](./for-agents/README.md) for the paragraph, skill
and Claude Code plugin.

Read `node_modules/@ianb/dapple/docs/start.md` whole first.

In a TypeScript host (the page's `main.ts`, for example), use
`import * as figure from "../figure/figure.js"` for `figure/figure.ts`.
TypeScript resolves the source file. A literal `.ts` import can cause
TS5097 unless the host enables `allowImportingTsExtensions`. Run the
host's type check from its project root with the DOM library enabled.
The package declares `import "@ianb/dapple/browser/figure.css"` for
side effects. The host bundler must load CSS.

The package ships its TypeScript source; the `dapple` launcher (`bin/dapple.js`) loads it
through tsx, so there is no build step. The figure can sit anywhere in that
project and import `@ianb/dapple` and its helper subpaths as usual. Depend on
a local clone with `"@ianb/dapple": "link:../dapple"` while both change.

Set `DAPPLE_GPU_WRAPPER` to a lock executable to serialize GPU work.

### Live page

Without `--out`, `dapple page` writes `dapple-pages/<name>.html` under the
working directory (the figure key for a single figure or `page` for several).
The controls and diagnostics can make the document taller than the viewport.
For a fixed-size page use [mountFigure](docs/embed-html.md)
in your own layout.

```sh
dapple page <figure-dir>… [--name n] --out page.html
```

### Soundtracks

For an animation with `accepts.time` set to `"always"`, put one MP3, WAV,
M4A or Ogg recording in the figure's assets folder. Give it a title in
the authored part of `dapple.json`. Artist, credit and loop are optional.

```json
{
  "presentation": {
    "soundtrack": {
      "src": "assets/song.mp3",
      "title": "Night ride",
      "artist": "Example artist",
      "loop": true
    }
  }
}
```

Use the ordinary tick message's `t` in seconds for cues. A browser mount
waits for Play. During playback the recording sets the pace of the 60 Hz
timeline. A seek, restart or preset moves the song with the picture.
After a loop or a long gap between frames, the animation replays to the
recording's position. Muting keeps the clock running.

`dapple page` embeds the recording and credits in the HTML. For a custom
page, serve the asset relative to that page, pass the manifest to
`mountFigure` and set `transport: true` or supply your own controls.
The handle's `soundtrack` exposes `durationTicks`, `volume` (0–1), `muted`
and `error`. The existing `seek`, `restart` and `setPaused` control both.
Headless runs still use the scripted timeline and omit the recording
from their audio output.

## Development

These scripts run only in a checkout.

```sh
pnpm test        # node --test; *.gpu.test.ts files run one at a time
pnpm run test:cpu
pnpm typecheck
pnpm lint
```
