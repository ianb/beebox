# Migrating drawing and program names, 13 December 2026

These are breaking renames. Update a sketch, its inputs files and its host
together. There are no aliases. The [vocabulary record](2026-12-13-vocabulary/README.md)
gives the reasoning. Claude chose `DrawTools`, `UpdateTools`, `size`,
`button` for the kind of input, `summary` and `cullBox`. Astra chose `press`
for the host action and the region width and fade field names. The mount names use the provisional word *figure*.

## Drawing and regions

| Before | After |
| --- | --- |
| `View` | `DrawTools` |
| `draw(v, model, p)`, drawing helpers receiving `v` | `draw(d, model, p)`, helpers receiving `d` |
| `Util`, `Util<typeof params>` | `UpdateTools`, `UpdateTools<typeof params>` (still `u`) |
| `Region.box`, `Detail.box` | `Region.cullBox`, `Detail.cullBox` |
| `Region.width` | `Region.referenceWidth` (defaults to `cullBox.w`) |
| `Detail.minPx` | `Detail.minWidthPx` |
| `Detail.fadePx` | `Detail.fadeOverPx` |

Rename the drawing parameter and its references together. The letter is
conventional. Leave velocities, matrix coefficients and unrelated variables
alone. The camera still takes `view` and `scale`.

The cull box must contain everything the region paints. It controls when
dapple can skip drawing. It does not clip, and it is not a click target.
Batched neighbours can be drawn together. The detail thresholds use
`referenceWidth * scale` in logical pixels.

## Program and recorded inputs

| Before | After |
| --- | --- |
| `export const canvas`, `module.canvas` | `export const size`, `module.size` (logical size) |
| `DEFAULT_CANVAS` | `DEFAULT_SIZE` |
| Transcript header `canvas` | `logical size` |
| `TriggerParam` | `ButtonParam` |
| Param declaration `{ type: "trigger" }` | `{ type: "button" }` |
| Message `{ type: "trigger", name }` | `{ type: "button", name }` |
| Input `{ "frame": 12, "type": "trigger", "name": "reset" }` | `{ "tick": 12, "type": "button", "name": "reset" }` |
| Transcript input `trigger reset` | `button reset` |
| Performance script `{ "do": "trigger", "name": "reset" }` | `{ "do": "press", "name": "reset" }` |
| `export function activity(model)` | `export function summary(model)` |
| `event.activity`, transcript `activity {…}` | `event.summary`, transcript `summary {…}` |

The logical size still has `width` and `height`. The HTML canvas, its backing
store, `d.width` and `d.height` work as before. A button carries no value.
Keep `u.handled` and the separate HTML button message unchanged.

## Hosts

| Before | After |
| --- | --- |
| `mountSketch`, `MountSketchOptions` | `mountFigure`, `MountFigureOptions` |
| `MountedSketch` | `MountHandle` |
| `attachSketch`, `AttachSketchOptions` | `attachFigure`, `AttachFigureOptions` |
| `AttachedSketch` | `FigureAttachment` |
| `<SketchFigure>`, `SketchFigureProps` | `<DappleFigure>`, `DappleFigureProps` |
| `handle.trigger(name)`, `runtime.trigger(name)` | `handle.press(name)`, `runtime.press(name)` |
| Live page `element.figure` | `element.dappleHandle` |
| `dapple-figure-ready` | `dapple-handle-ready` |
| Panel classes `.dapple-trigger-row`, `.dapple-trigger-btn` | `.dapple-button-row`, `.dapple-param-button` |

The live page still dispatches the bubbling event from `.dapple-figure`.
Its `detail` is the same handle as `element.dappleHandle`.

## Reading the docs

| Before | After |
| --- | --- |
| Drawing scope | Container |
| Region layer | Region set |
| Subject width | Reference width |
| Picture on screen | Image |
| Figure depicted in a drawing | Character |

`picture` and `place` still record and reuse artwork.

## Time, inputs and snapshots

Claude chose `tick` for one advance of simulated time, its zero-based number
and its message, plus *inputs file*, *image* and *snapshot*. Astra chose
`completedTicks` for the browser count and the API spellings below.

| Before | After |
| --- | --- |
| `{ type: "tick", frame: n, t }`, `msg.frame` | `{ type: "tick", tick: n, t }`, `msg.tick` |
| `--events`, `*-events.json` | `--inputs`, `*-inputs.json` |
| `"frame": N`, `mousepath` duration `"frames"` | `"tick": N`, `"ticks"` |
| `run --frames N --fps R` | `run --ticks N --tick-rate R` |
| `sheet --frames 0,40` | `sheet --ticks 0,40` |
| `frame-0040.png`, `frame-0040.svg` and zooms | `tick-0040.png`, `tick-0040.svg` and zooms |
| Transcript `[frame 40]` and `### frame 40` | `[tick 40]` and `### tick 40` |
| Header `frames`, `fps`, `events` | `ticks`, `tick rate`, `inputs` |
| `piece.json` fields `frame`, `events` | `tick`, `inputs` |
| Checkpoint `frames/` and `meta.events` | `snapshots/` and `meta.inputs` |
| `TeaScriptEvent`, `parseTeaEvents`, `bucketTeaByFrame` | `TeaScriptInput`, `parseTeaInputs`, `bucketTeaByTick` |
| `undeclaredKeyEvents`, `TeaScript.events` | `undeclaredKeyInputs`, `TeaScript.inputs` |
| Run options and metadata `frames`, `fps`, `eventsPath` | `ticks`, `tickRate`, `inputsPath` |
| `TeaRunOptions.events`, `RunResult.framesRun` | `TeaRunOptions.inputs`, `RunResult.ticksRun` |
| `CapturedFrame.frame`, `TranscriptEntry.frame` | `Snapshot.tick`, `TranscriptEntry.tick` |
| Input transcript entry `event` | `input` |
| `onFrame`, `figure.frame()` | `onCompletedTicks`, `figure.completedTicks()` |
| `runtime.eventsJSON()`, `runtime.eventCount()` | `runtime.inputsJSON()`, `runtime.inputCount()` |
| `onEvent` entry and browser log `frame` | `tick` |
| `.dapple-frame`, `.dapple-events` | `.dapple-ticks`, `.dapple-inputs` |

`--ticks 41` runs ticks 0 through 40. Inputs at tick 40 arrive before tick 40.
Its snapshot shows the result after that tick. In a browser the first image
shows the starting state, before tick 0. The completed count starts at zero
and reaches 41 after tick 40. One screen frame can span several ticks.

`update` receives messages. The host still gets events through `onEvent`.
Keep `animate --fps` for playback and `frames/s` for screen presentation.
Regenerate old run directories before using `sheet` or `animate`.
