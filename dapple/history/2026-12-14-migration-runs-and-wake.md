# Migrating to sequences and requested time

On 14 December 2026 the owner wrote “eh, seems like you'd want to script
being able to see the middle of an animation.” See the
[owner review](2026-12-14-declared-inputs-owner-review.md). The names,
defaults, bounds and migration choices below are the implementing agent's.

## Choose the clock

Declare `inputs` even if empty. Without the export the temporary legacy
adapter still assumes a continuous clock. Keep `time: "always"` if
every simulated position matters. Omit `time` or say `"none"` if only
actions change the image. Remove the tick case and any dummy counter.
Use `Msg<typeof inputs>` for the resulting message union.

Use `time: "request"` if the figure can pause integration or jump to a
known change. Add a pure `wake(model, params)` returning `"never"`, `"next"`
or `{ at: tick }`. Keep absolute deadlines in the model. On delivery,
clear or replace the deadline. After sleep the model's last tick may be
old. Stamp an action on the first requested tick if it needs a date.
`wake` runs at initialization and on a change of model or parameter identity.
A paused or off-screen mount freezes simulated time. A visible sleeping
mount can have a future `asleepUntil` and report `atRest` false.

## Convert scripts and readers

Keep numbered timelines for timed figures, especially simultaneous actions
and drags. For a clockless figure remove `--ticks` and all `tick` fields
after ordering entries by tick and file order. Expand interpolated paths
to the points the drawing needs and omit `ticks`. Each new action sees the
last action's drawing. Tick 0 now also hits the initial drawing.

In a request sequence, replace incidental delays with automatic settling.
Insert `{ "type": "advance", "ticks": 4, "label": "halfway" }` immediately
after a press to see its fourth position. A following action interrupts it.
`{ "type": "rest" }` explicitly finishes the motion. Each wait allows
36,000 deliveries by default. Use `--rest-limit` to change the allowance.
A recurring alarm needs a fixed horizon. `--ticks N` covers [0, N) and
disables implicit waits.

Look up captures in `captures.json`. Positions start at 0. Timed captures
span through their inclusive `through` position. Clockless input 0 is the
initial drawing. A snapshot adds labels without consuming a position.
Identical images share a file. For clockless output switch sheet selection
to `--inputs` and set `--fps` for a slideshow. See
[the capture policy](../USING.md#capture-policy).

For immediate sound use a fresh id and `at: "now"`. `sound` can run at
initialization or after an action without a tick. Timed voices keep numeric
starts even during sleep. A clockless WAV uses `--input-ms` spacing, default
1000 ms. Fixed runs cut off at the horizon. Other runs keep tails.

## Fixture changes

The eight clockless example files are now sequences. Paint includes explicit
observations of both former periodic mid-stroke images. Seven examples and
eight gallery pieces request time. The reading page's relief requests time
too. Its six stain assets select `variant` 0 through 5 in place of ticks.
Neon Herbarium commits the last step back to zero sway when a hover ends.
Previously it could retain the penultimate tilt indefinitely.

See [the contract](../docs/contract.md#time-and-sequences) for the dip
and alarm and [the mount guide](../docs/embed-html.md) for live queries.
