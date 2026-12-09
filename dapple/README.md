# dapple

> **EXPERIMENTAL.** `@ianb/dapple@0.2.0`. This is a workspace library
> whose API is expected to move as agent exercises teach us more — imports,
> exports, and event shapes may change between versions. Every change is recorded
> in [CHANGELOG.md](./CHANGELOG.md).

A deterministic, frame-stepped **drawing sandbox for agent programming**.

Developed at [github.com/ianb/dapple](https://github.com/ianb/dapple) (MIT
license). The beebox monorepo holds a pinned copy at `dapple/`; change it
upstream, then run `bin/dapple-update <commit>` there.

You write a sketch, run one CLI command, and get back a single interleaved
**transcript**: frame-tagged log lines with rendered PNG frames inline.
Synthetic input events come from a JSON script and reach the sketch as
messages, the same path a real UI uses. So one events file is a test, a
reproduction, and a demo.

A sketch has one form: The Elm Architecture (TEA). `init` builds a model,
`update` folds each message into a new model, and `draw` returns the drawing
of the model, built from calls that each return a node and take their style as
an argument. [docs/start.md](./docs/start.md) is the sketch reference: the
contract and core rules, and an index of the topic files in `docs/` (drawing,
pictures, params, events, sound, brushes, effects, lighting). They are
produced from the facts base in [facts/](./facts/PRODUCE.md).
[RENDERER.md](./RENDERER.md) is the renderer's contract, for work on
dapple itself.

## What draws

One renderer, on WebGPU: the browser's in a figure, and Dawn (the `webgpu`
package) headless. A headless run needs a GPU adapter: a GPU with its driver,
or on Linux a software Vulkan driver such as Mesa's lavapipe. Without one,
`run` writes the transcript and throws `NoGpuAdapterError`, whose message lists
possible causes. A browser without WebGPU reports `NoWebGpuError`.

Runs are deterministic: time is a fixed timestep, randomness is seeded, and
`Math.random` / `Date.now` / `performance.now` / argless `new Date()` are
disabled inside a sketch. Use `u.random()` for randomness and `u.today` for
the date: the viewer's local date when a figure mounts, fixed for its life (no
change at midnight), and `--date` (default `2026-01-01`) headless
([docs/contract.md](./docs/contract.md)). Two runs give byte-identical frames within one
runtime on one machine (`--timing` lines measure the clock and vary). Between a browser and a headless run, or two machines, pixels can
differ slightly; `beebox/docs/plans/dapple-scene/parity-criteria.md`
sets how much.

## Run

```sh
pnpm --dir dapple run cli run <sketch.ts> \
  [--frames 120] [--events events.json] [--out out/] [--seed 42] [--fps 60] \
  [--date 2026-01-01] \
  [--every 30] [--zoom x,y,w,h[@scale]]... [--ratio 2] [--scene [first]] \
  [--outline] [--hits] [--timing] [--tiles] [--note text] [--no-typecheck]
```

`run` first type-checks the sketch, the files it imports and its exports
against the TEA contract; a type error stops the run with exit 1 and is listed
in the transcript. `--no-typecheck` skips the check, for runs that time the
renderer.

`--date YYYY-MM-DD` sets `u.today` (default `2026-01-01`, or the events
file's `today` line); the transcript header names it. `--ratio` sets the pixel density (default 1). `--tiles` draws every picture
through kept raster tiles instead of GPU geometry, to compare the two. `--scene` writes each captured
frame's drawing as an outline into the transcript (`--scene first`: only the
first). `--outline` draws picture, clip and `debugBox` outlines over each
captured frame; `--hits` draws, over each captured frame, where a click at
each point would land (each named drawing's hit area, its `hitPad` hatched)
and adds a line of each name's area; `--timing` renders every frame and adds
render counts, work counters, CPU and GPU times and the new picture versions by key, with their
cost, to the transcript (see
[docs/perf.md](./docs/perf.md#seeing-what-you-made)). A frame that does too much
work (many effect layers, brushed strokes prepared every frame, a large
picture redrawn every frame) warns on stderr and in the transcript
([cost warnings](./docs/perf.md#cost-warnings)).

`--zoom` (repeatable) also writes an enlarged crop of that region beside every
captured frame (`frame-0000-zoom1.png`, nearest-pixel, scale 3 by default) and
lists it under the frame in the transcript. Use it to judge brush texture and
edges, which a whole frame at 1× hides. To crop a frame you already have:
`pnpm --dir dapple run cli zoom out/frame-0000.png 90,80,160,120@4`
writes `out/frame-0000-crop-90,80,160,120.png`.

**Checkpoints.** With `DAPPLE_CHECKPOINTS=<dir>` in the environment,
every `run` also saves a numbered checkpoint there: the sketch directory's
`.ts` files, the events file, the rendered frames and transcript, and
`meta.json` (time, arguments, errors, and `run --note "what I changed"`).
`cli checkpoints <dir> [--out page.html] [--title text]` turns them into one
self-contained page with a slider: each render's picture, note, changed lines
per file, and source. It records how a drawing was developed, one look at a
time.

`cli diff <before.png> <after.png> [--out dir]` (experimental) writes views of
what changed between two frames: `highlight.png` (the after frame grayed,
magenta where pixels got darker, green where they got lighter),
`change-N.png` (each separate changed region cropped and enlarged, before and
after), `side-by-side.png`, and `stats.txt` (pixel counts and where each
change crop is). Look at the highlight first to find the edits, then the
change crops to judge them.

`cli animate <out> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100]`
makes a run's frames into one looping animated WebP: render with
`--frames <loop length> --every 1`, then animate the out directory.
`--nearest` enlarges with hard pixels (whole-number scales); quality 100,
the default, is lossless. Timing and the pixel-art workflow:
[docs/pixel-art.md](docs/pixel-art.md#exporting-an-animation). A quality
below 100 is lossy and about the size `img2webp -lossy` writes.

`cli sheet <out> [--frames 0,24,48 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png]`
lays chosen frames of a run side by side in one PNG (default
`<out>/sheet.png`, eight evenly spaced frames), each cell labeled with its
frame number; `48 ← 30` means frame 48 shows the capture from frame 30.
`--crop` shows the same region of each frame. Use it to judge motion from
one image.

Writes `<out>/transcript.md` plus `<out>/frame-NNNN.png`. The out directory is
emptied first. On success it prints only the transcript path and frame
count. Each warning in the transcript prints as `warning: frame N: …`, and a
closing line after the transcript path counts them; warnings are advisory and
exit 0. A sketch error, or a sketch's `console.error`, prints one line and
exits 1 (the transcript is still written, with the line frame-tagged). The
transcript ends with a summary line when some redraws drew the same drawing. A run that takes longer than 3
seconds prints `frame 120/700, 9 s` to stderr every 3 seconds.

Read `transcript.md` — the inline `![frame N](frame-NNNN.png)` images render
directly in tools that display markdown images (including Claude Code's `Read`).

Run one heavy GPU process at a time on a machine: several large renders at
once have crashed the GPU driver. `cli`, `examples:check` and the GPU tests
take a machine-wide lock (`bin/with-gpu` at the repo root); wrap other GPU
work in it.

## Events file

A JSON array of events, each stamped with the frame it fires on. **Guarantee:
all events for frame N dispatch, in file order, before frame N's `draw`.** So
the first event of frame N sees the state after frame N−1's draw (later
events see the folds before them), and hit-testing a moving target is a calculation, not trial and error:

```json
[
  { "frame": 6, "type": "mousedown", "x": 200, "y": 150 },
  { "frame": 8, "type": "mousemove", "x": 212, "y": 144 },
  { "frame": 17, "type": "mouseup", "x": 260, "y": 120 },
  { "frame": 30, "type": "mousedown", "target": "pan-left" },
  { "frame": 40, "type": "snapshot", "label": "mid-arc" },
  { "frame": 55, "type": "param", "name": "speed", "value": 2.5 },
  { "frame": 90, "type": "keydown", "key": "r" },
  { "frame": 110, "type": "trigger", "name": "reset" }
]
```

- Input types are `mousedown`, `mouseup`, `mousemove`, `mouseleave` (no
  position: the pointer left the canvas), `keydown` and `keyup`. Each becomes
  a `pointer` or `key` message with its phase (`mousedown` is `{ type:
  "pointer", phase: "down" }`). A `mouseup` may hold `"cancelled": true`: the
  press ended without a lift.
- `wheel` and `pinch` script gestures for a sketch whose `gestures` export
  declares them: `{ "frame": 30, "type": "wheel", "x": 400, "y": 300, "dy":
  120 }` (`dx`, `dy` default 0, not both 0) and `{ "frame": 40, "type":
  "pinch", "target": "park", "scale": 1.25 }` (above 0, not 1). Give both `x`
  and `y` or a `target`. An aimed gesture does not move the scripted pointer.
  A gesture the sketch does not declare fails the run.
- `mousepath` scripts a pointer moving: `{ "frame": 100, "type":
  "mousepath", "points": [[40, 200], [300, 120], [520, 180]], "frames": 60 }`
  is one `mousemove` a frame from frame 100 to 160, walking the line through
  `points` at an even speed, first at its first point and last at its last.
  Each move is an ordinary `mousemove` in the entry's place in file order.
  Put a `mousedown` before it and a `mouseup` after it for a drag. The moves
  between its first and last do not make their frames captured ones (see
  [Capture policy](#capture-policy)).
- A mouse entry can aim by name instead of by position: `"target": "pan-left"`
  clicks the center (in whole pixels) of the topmost drawing with that `name`
  in the frame drawn before the event, at any depth and inside placed
  pictures. Give `target` or `x`/`y`, not both. When no drawing has the name,
  or its center lands on another named drawing or on nothing named (a ring's
  hole), the run stops with an error that says what the center hit; aim with
  `x` and `y` then. A frame-0 event cannot aim: nothing is drawn yet. A
  browser's recorded events keep `x` and `y`, and the details below that
  differ from their defaults.
- A mouse entry (and a `mousepath`) may hold `"shift"`, `"alt"`, `"ctrl"` and
  `"meta"` (true or false; default false) and `"pointerType"` (`"mouse"`,
  `"touch"` or `"pen"`; default `"mouse"`); a `mousedown` or `mouseup` may hold
  `"button"` (`"left"`, `"middle"`, `"right"`, `"back"` or `"forward"`;
  default `"left"`). These names are reserved: a wrong value is an error naming
  the key, and `button` on a move is refused. Other keys are ignored, so saved
  events that carry `handled`, `changed` and `targets` replay. The click count
  is never read from the file: the runtime counts it from the frames, so a
  replay gives the counts the recording had.
- `param` sets a declared param and becomes a `param` msg. `trigger` becomes a
  `trigger` msg. Both are checked against the sketch's `params` before frame
  0: an unknown name or a wrong value type is an error.
- `snapshot` (`{ "frame", "type": "snapshot", "label"? }`) is not input. It
  captures that frame without a msg, and its `label` goes to the frame heading
  (`### frame 40 — mid-arc`). It is the scriptable twin of `v.snapshot(label?)`.
- `today` (`{ "type": "today", "date": "YYYY-MM-DD" }`, no `frame`, at most
  one) is the date the recording ran on, which a browser recording writes
  first. A replay gives it to `u.today`; a `--date` that differs is an error.
  A file without one runs on `--date` or `2026-01-01`.

Each input line in the transcript gets an engagement verdict
(`pointer down (200,150) → grab`); see
[docs/input-messages.md](./docs/input-messages.md#engagement-verdicts).

## Capture policy

To keep image counts sane, a frame's PNG is captured when it is frame 0, the
final frame, an `--every N` multiple, or a frame that logged, ran an event
(other than a move inside a `mousepath`), or called `snapshot()`. Consecutive identical frames are hashed and deduped: the
transcript references the earlier PNG and notes `(unchanged)` instead of writing
a duplicate.

## Worked example

[`src/examples/bounce-tea.ts`](./src/examples/bounce-tea.ts) +
[`bounce-tea-events.json`](./src/examples/bounce-tea-events.json): a ball
you press on, carry and throw; `r` resets it. A press on the ball (named
`ball`) enters a held mode that keeps where on the ball you took it; each
move carries it; the release throws it with the last move's velocity:

```sh
pnpm --dir dapple run cli run src/examples/bounce-tea.ts \
  --events src/examples/bounce-tea-events.json --out out
```

The transcript gives each scripted input its verdict:

```md
**[frame 10]** pointer down (150,244) on ball → grab

**[frame 11]** pointer move (159,237) on ball → drag

**[frame 19]** pointer up (222,188) on ball → throw

### frame 34 — thrown
![frame 34 — thrown](frame-0034.png)
```

## Examples

Each example in `src/examples/` is one sketch, `<name>-tea.ts`, and one
events file, `<name>-tea-events.json`, that drives it. Its header comment
states the one thing it shows and the doc section that links it.
`pnpm --dir dapple run examples:check` runs every example from its
events file, twice: it fails on a type or lint error, a transcript warning,
a scripted input that reads `(unhandled)`, or two runs that differ. The
playground page, `dev/dapple-examples.html`, shows them all; rebuild it
after changing an example with `pnpm --dir dapple run build:playground`.

| Example | Shows |
| --- | --- |
| [`bounce`](./src/examples/bounce-tea.ts) | a drag as a mode: grab offset, throw, key reset |
| [`orbit`](./src/examples/orbit-tea.ts) | every param kind; a trigger resets the model and leaves the params; clicking a moving body by name |
| [`scale`](./src/examples/scale-tea.ts) | names on nested drawings, `targets`, `row` and `column` |
| [`answer-box`](./src/examples/answer-box-tea.ts) | a typed answer over the canvas (`text` param, `v.control`); `activity` |
| [`sound`](./src/examples/sound-tea.ts) | sounds chosen by meaning; a voice id per sound; a click's sound stamped with `msg.frame` in the next `tick` |
| [`lamps`](./src/examples/lamps-tea.ts) | event-time animation: a start frame per id, then tweens of `frame - start` |
| [`motion`](./src/examples/motion-tea.ts) | motion in seconds with the `/motion` helpers: a `series` schedule, a timed `walk`, waves, `jiggle` and `spring` |
| [`creature`](./src/examples/creature-tea.ts) | living motion with `/creature`: a gait from distance walked, blinking and breathing faces, a hammer `strike`, a `trail` |
| [`pan-zoom`](./src/examples/pan-zoom-tea.ts) | the `gestures` export: the wheel pans and a pinch zooms about its point, clamped at the map's edges; a click that skips a cancelled release |
| [`map-cards`](./src/examples/map-cards-tea.ts) | HTML over the drawing: `v.popup` Markdown cards that follow a pan, a `#msg:` link back into `update`, `v.buttons` with a toggle |
| [`backdrop`](./src/examples/backdrop-tea.ts) | a `stills` backdrop placed `under: true`: the frame shape (background, the still alone in the camera's `v.at`, one plain group), with a moving boat and a bridge on the canvas |
| [`images`](./src/examples/images-tea.ts) | an image file beside the sketch: imported as bytes, declared in `images`, drawn with `v.image` at several sizes |
| [`pendulum`](./src/examples/pendulum-tea.ts) | physics stepped in `update` at a fixed time step; a slider on the canvas |
| [`paint`](./src/examples/paint-tea.ts) | strokes from the pointer kept as data, drawn through a chain of pictures |
| [`brushes`](./src/examples/brushes-tea.ts) | every brush preset under every pressure |
| [`paint-mixing`](./src/examples/paint-mixing-tea.ts) | color jitter, smudge, wet paint and paper |
| [`looks`](./src/examples/looks-tea.ts) | wash and hatching on one scene |
| [`effects`](./src/examples/effects-tea.ts) | blur, glow, shadow, mask fade, tween, color adjustment |
| [`night-room`](./src/examples/night-room-tea.ts) | a lit room: lights, materials, caster heights, tone curve, a flickering lamp |

## React figure (`./react`)

`@ianb/dapple/react` exports `<SketchFigure>` — the browser TEA runner
(runtime + generated controls) as a React component. It is mounting + prop
plumbing + lifecycle only; the runtime, view, and controls are the single
browser implementation, imported, not reimplemented. `react` is an **optional
peer dependency** — only consumers of `./react` need it; importing `.` or
`./eslint` never resolves React.

```tsx
import { SketchFigure } from "@ianb/dapple/react";
import * as orbit from "./orbit-tea.js";

<SketchFigure module={orbit} />;
```

**SSR-safe.** No `window`/`document`/canvas is touched at module scope or during
render. `useSyncExternalStore` reports server-vs-client, so the server (and the
first hydration pass) render a plain placeholder `div`; the runtime is created in
an effect, only on the client. `react-dom/server`'s `renderToString(<SketchFigure
module={orbit}/>)` never throws and never emits a `<canvas>` (see
`test/react-ssr.test.tsx`).

### Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `module` | TEA sketch module | — | The `init`/`update`/`draw` (+ `params`/`canvas`) to run. Identity is keyed on the sub-references, not the wrapper — see below. |
| `seed` | `number` | `42` | Changing it re-runs the sketch from frame 0. |
| `today` | `"YYYY-MM-DD"` | the viewer's local date at mount | `u.today`; changing it re-runs the sketch. |
| `autoplay` | `boolean` | `true` | `false` renders a paused frame 0 (a Play button starts it). |
| `showControls` | `boolean` | `true` | The generated param panel + a play/pause + restart toolbar. |
| `showRecorder` | `boolean` | `false` | The live recorded-events (`{frame, type, …}`) viewer. |
| `height` | `number` | — | Display height in CSS px; the canvas scales to fit (aspect preserved). Without `height` or `scale`, the canvas fills its host's width. |
| `scale` | `number` | — | Display-scale multiplier over the intrinsic size (wins over `height`). |
| `initialParams` | partial record | — | **Uncontrolled**: overrides declaration defaults for the initial run. |
| `params` | record | — | **Controlled**: the host owns the values (see below). |
| `onParamsChange` | `(values) => void` | — | Reports the applied param values after a change. |
| `onEvent` | `(entry) => void` | — | Streams each recorded input entry as it dispatches. |

**Size.** A figure (here or from `mountSketch`) fills its host's width, keeping
the sketch's `canvas` shape, and no taller than 90% of the viewport; a host
that wants it smaller narrows its container. It draws at the device pixels it
is shown at (at most 2 per CSS pixel, 6 megapixels in all), and draws again at
the new size once a resize has held for 150 ms. The sketch's coordinates do
not change.

Controls are plain HTML inputs generated from the sketch's `params` declaration
(the same `controlModels` mapping the browser playground uses). A widget edit
calls back into the runtime's `setParam`/`trigger` — the same path a scripted
event takes — so widgets dispatch, they never poke model state.

### Module identity

The runtime is (re)created when the sketch identity changes — but identity is
keyed on the module's **sub-references** (`init`, `update`, `draw`, `params`,
`sound`; the canvas size, `seed`, `today` and `autoplay` also restart it),
NOT on the wrapper object. So an inline literal built from module-scope
functions is stable across parent re-renders:

```tsx
// Safe: composed from stable module-scope references — the sketch keeps
// running across re-renders (no frame-0 reset, no reseed).
<SketchFigure module={{ init, update, draw, params }} />;
```

Keep `params` a stable reference too (define it at module scope, or memoize it)
— it is keyed the same way. Passing a genuinely new `init`/`update`/`draw`/`params`
reference restarts the sketch, as intended. If a frame (`update`/`draw`) throws,
the loop stops and a small inline error box replaces the running readout rather
than throwing uncaught every animation frame.

### Uncontrolled vs controlled

- **Uncontrolled** (`initialParams`, no `params`): param state lives inside the
  figure. `onParamsChange` reports each applied change so the host can observe
  (e.g. persist) without owning the values.
- **Controlled** (`params` + `onParamsChange`): the host owns the values. A
  widget edit calls `onParamsChange`; the host updates `params`; the figure
  diffs the new `params` and dispatches the changes through the normal `param`
  message path (`runtime.setParam`) — never by poking model state. Host-injected
  changes (not just widget edits) flow the same way.
- **Imperative** (`mountSketch`): the returned handle's `setParam`/`trigger`
  push values in and `onParamsChange` reports them out ([docs/embed-html.md](./docs/embed-html.md#controls-from-the-page)).

`onEvent` generalizes watching past params: every input — pointer, key, param,
trigger — is already a logged `{frame, type, …}` msg, so `onEvent` is the same
stream the recorder captures. Saving a full replayable session is likewise a
host-side choice.

### Persistence is host composition

Persistence isn't a component feature — it falls out of controlled mode. Own the
values in the host and write them wherever you like (a beebox card,
`localStorage`, anything):

```tsx
const KEY = "my-sketch-params";

function PersistedFigure() {
  const [params, setParams] = useState(() => {
    const saved = localStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : { brush: "ink", weight: 6 };
  });
  const onParamsChange = useCallback((values) => {
    setParams(values);
    localStorage.setItem(KEY, JSON.stringify(values)); // restore on reload
  }, []);
  return <SketchFigure module={brushes} params={params} onParamsChange={onParamsChange} />;
}
```

### Demo

`src/dev-demo/main.tsx` embeds two figures — orbit (uncontrolled, controls +
recorder + an `onEvent` readout) and brushes (controlled, wired to `localStorage`
with a "clear saved state" link). Build the self-contained page with:

```sh
pnpm --dir dapple run build:dev-demo   # writes dev/dapple.html
```

Served from disk at `/<worktree>/dev/dapple.html`. A host imports the
stylesheet once: `import "@ianb/dapple/browser/figure.css"`.

## Development

```sh
pnpm --dir dapple test        # node --test; *.gpu.test.ts files run one at a time
pnpm --dir dapple typecheck
pnpm --dir dapple lint         # @ianbicking/personal-vibe-check preset
pnpm --dir dapple run cli page <sketch.ts>… [--name n] [--out f.html]   # live page at /<worktree>/dev/dapple-pages/<n>.html
```
