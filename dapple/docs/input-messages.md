[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Messages, summary and engagement
<!-- Produced from dapple/facts/input-messages.yaml at threshold topic; edit the base, not this file. -->

Covers `accepts.wheel`, `accepts.pinch`; `wheel` and `pinch` messages; `u.handled(name)`, `summary(model)`.

## Message types

Import types from `@ianb/dapple`. Use `Msg<typeof accepts>` in `update`.
The first column gives `msg.type` and the helper type where one exists.
For a single variant use e.g. `Extract<Msg<typeof accepts>, { type: "param" }>`.

| Message | When delivered | In `accepts` | Other fields |
| --- | --- | --- | --- |
| `tick` | Every tick or when due | `time: "always"` or `time: "request"` | `tick` (from 0), `t` (seconds) |
| `clock` | Wall reading changes | `clock: "minute"` (or date, hour, second) | None. Read `u.clock`. |
| `pointer` · `PointerMsg` | Press, release or both | `pointer: ["down", "up"]` or either alone | `phase` (down/up), point, `button?`, on up `cancelled?: true` |
| `pointer` · `PointerMsg` | Press, moves while held, release | `pointer: ["drag"]` | As above, plus `phase: "move"` with point |
| `pointer` · `PointerMsg` | Move or leave | `pointer: ["hover"]` | `phase: "move"` with point or `phase: "leave"` alone |
| `pointer` · `ClickMsg` | Completed activation | `pointer: ["click"]` | `phase: "click"`, point, `button?` |
| `key` · `KeyMsg` | Press or release while engaged | `keys: [" ", "ArrowUp"]` or `keys: "all"` | `key`, `phase` (down/up) |
| `wheel` · `WheelMsg` | Scroll while engaged | `wheel: true` | point, `dx`, `dy` in canvas pixels |
| `pinch` · `PinchMsg` | Pinch, even without engagement | `pinch: true` | point, `scale` since last pinch |
| `param` | After an edit | `params: { fast: { type: "boolean", default: false, notify: true } }` | `name`, `value` of the declared type |
| `button` | Button press | `params: { go: { type: "button" } }` | `name` |
| `html` · `HtmlMsg` | Action on a drawn button or popup | `html: ["press", "link", "close"]` (choose the events you use) | `event`, `key`, on link also `msg` |

A **point** means fields directly on the message, `x`, `y`, `target`
(name or `undefined`) and `targets` (names, innermost first). Pointer
points also carry optional `pointerType`, `shift`, `alt`, `ctrl` and `meta`.

In an [inputs file](../USING.md#inputs-file), script only `mousedown` for
`pointer: ["down"]`. For `["click"]` script both `mousedown` and `mouseup`.

`Msg<typeof accepts>` narrows to declared messages or `never`. Lint checks
`msg.type` switches.
An empty or omitted `accepts` means a still figure with no inputs.

- Omit `time` or use `"none"` for no ticks. `"always"` delivers every `tick`.
  With `time: "request"`, export `wake(model, params)` returning `"never"`,
  `"next"` or an absolute tick such as `{ at: 120 }`.
- `pointer: ["down", "up"]` delivers presses and releases, including
  cancelled releases. Use `["down"]` for presses alone or `["up"]` for
  releases alone. Use `["drag"]` for both plus moves while pressed,
  or `["click"]` for completed activations. Add `"hover"` to any of
  these for move and leave.
- `wheel: true`, `pinch: true` and `html: ["press", "link", "close"]`
  opt into gestures and HTML actions.
- Put settings and buttons in `accepts.params`. Add `notify: true` to a
  setting for a `param` message after the edit. A button has no value
  in `params`. Pressing it sends a `button` message.
- `seed: true` enables `u.random`, `u.randomChoice` and `d.noise`.
  `motion: true` enables `u.reducedMotion`. Use `clock: "date"`, `"hour"`, `"minute"` or
  `"second"` for [wall time](contract.md#wall-clock). A `clock` message signals a new reading.

The helper types are `PointerMsg`, `KeyMsg`, `WheelMsg` and `PinchMsg`. A
figure still written for the old `mousedown` and `keydown` names fails its
type check with a line such as `msg.type "mousedown" was removed: …`, which
points to [the migration guide](../history/2026-11-27-migration-msg-categories.md).

## Keys

A `key` `down` is one per press: a held key does not repeat. For a held action,
keep the key down from `down` to `up` and act on tick.
An inputs file sends exactly the `keydown` lines it lists.

Declare exact keys with `keys: [" ", "ArrowUp"], hint: "Hold Space to fly"`
inside `accepts`. A page sends them while engaged. An inputs file that
sends an undeclared action fails the run.

## Pointer messages

In a browser, mouse, touch and pen all arrive as `pointer` messages, so
one figure serves a phone too. Declare `pointer: ["down", "up"]` for press
and release. With `pointer: ["up"]` alone, the browser tracks a press on the
canvas but delivers only its release. Script just a `mouseup` in that case.
Use `["drag"]` for press, moves while pressed and release. Combining `"drag"`
with `"down"` or `"up"` is an error. Each of `"drag"` and `"click"` can combine
only with `"hover"`, which adds move and leave to any declaration.
A drag that starts on the canvas does not scroll the page. With `"up"` or
`"drag"`, the release arrives even outside the canvas. An `up` for a press that
ended without a lift (the browser took the touch, or capture was lost) has
`cancelled: true`: a figure that acts on a release does not take it for a click. A finger has no hover: a touch
figure gets `move` only while pressed. Hit areas a fingertip must land
on want to be about 40 pixels across.

Every `pointer` message but `leave` also has `shift`, `alt`, `ctrl` and
`meta` (the keys held) and `pointerType` (`"mouse"`, `"touch"` or `"pen"`);
`down` and `up` add `button` (`"left"`, `"middle"`, `"right"`, `"back"` or
`"forward"`). The runtimes always set them, and the type marks
them optional, so read them plainly: `if (msg.shift)`,
`msg.button === "right"`.

With `pointer: ["click"]`, script a `mousedown` and `mouseup`. The
`click` phase arrives on release over the same target, with the same
button and pointer type, if the pointer stayed within 6 canvas pixels
of the press and the gesture was never cancelled. No tick-based click
count is supplied. A `down` declaration alone acts immediately and
takes no release.

A declared press reaches the figure, whatever its button; `button` tells them
apart. A right press also opens the browser's menu over the figure, so put
a second action on a modifier (`msg.alt`, `msg.ctrl`), not on the right
button.

With `"hover"`, a `pointer` `leave` says the mouse moved off the canvas
or a finger lifted. Clear hover state on it. If you also declare `"up"`
or `"drag"`, a press that slides off the canvas keeps sending `move` until
its `up`. The `leave` comes after. With `"up"` alone you get only the release.

Script a leave as `{ "type": "mouseleave" }` in a sequence or
`{ "tick": 90, "type": "mouseleave" }` on a timeline, with no position.
The other raw inputs are `mousedown`, `mouseup`, `mousemove`, `keydown`
and `keyup`. A `mouseup` line may hold
`"cancelled": true`, for a press that ended without a lift.

Example: [`bounce`](../src/examples/bounce/figure.ts) — a drag as a mode on the model, from `pointer` `down` to `up`.

## Wheel and pinch

A `wheel` message has `x`, `y`, `target` and `targets` (where the
pointer is, as for a `pointer` message) and `dx`, `dy`: how far the page
would have scrolled, in canvas pixels; a positive `dy` scrolls down. A
`pinch` message has the same place fields and `scale`, the zoom factor
since the last pinch message (above 1 zooms in), about `x`, `y`. A trackpad
pinch arrives as a `pinch`. Neither moves the pointer.

Declare gestures independently in `accepts`, for example
`{ wheel: true, pinch: true, hint: "Scroll to move, pinch to zoom" }`.
Without those fields neither reaches the figure. In a page:

- A pinch goes to a figure that declares `"pinch"` whenever it runs. A
  trackpad pinch arrives as Ctrl-wheel, so Ctrl-wheel over a figure that
  does not take `"pinch"` zooms the page.
- The plain wheel goes to a figure that declares `"wheel"` only while it is
  engaged, as keys are (after a click or tap); otherwise the page scrolls.
  A figure that takes the wheel shows the same brackets and pill as one
  that takes keys; until a click its pill reads "Click to scroll the figure".
- Write `hint` and `hintCorner` once in `accepts`.

Example: [`pan-zoom`](../src/examples/pan-zoom/figure.ts) — a map panned by the wheel and zoomed by a pinch about its point.

In an untimed sequence like Pan Zoom's, send a wheel as
`{ "type": "wheel", "x": 240, "y": 160, "dy": 120 }`
and a pinch as `{ "type": "pinch", "target": "park", "scale": 1.25 }`.
For a timed figure using a timeline, add `"tick": 40` to the wheel
and `"tick": 60` to the pinch to schedule them at those ticks.
Aim with both `x` and `y`, or with a `target`; one coordinate alone, or
both forms, is an error. `dx` and `dy` are finite and default to 0, but not
both 0; `scale` is finite, above 0 and not 1. An aimed gesture does not
move the scripted pointer. An undeclared wheel, pinch or key line
fails the run. Transcript lines read `wheel (400,300) dy 120 on park → pan` and
`pinch (410,110) ×1.5 on park → zoom`.

## Summary

An optional `summary(model)` export turns the state into a small data
object, the way `draw` turns it into pixels:

```ts
export function summary(model: DeepReadonly<Model>): Record<string, unknown> {
  return { molecules: model.molecules.map(formula), openBonds: openBonds(model) };
}
```

After an input `update` handled (it called `u.handled`) or a param change,
the runtime calls it on the new model and adds the result as `summary` to
the event it streams to the host (`onEvent`). Headless transcripts show it as
a `summary {…}` line. Keep it pure and small: what the state means, not
the whole model. If it throws or returns a non-object, the event goes without
it and the console warns once; the figure keeps running. What the host does
with it is the host's business: a beebox figure logs it as the person's
actions for the chat agent.

Example: [`answer-box`](../src/examples/answer-box/figure.ts) — `summary` after each handled input.

## Engagement verdicts

Each scripted pointer, key, wheel, pinch, button or HTML message delivered
to `update` gets an engagement verdict. Repeated unhandled messages of
the same kind and target path fold into a summary. Check the counts
when testing a sequence.

```
**[tick 30]** pointer down (180,216) on pan-left → add-weight
**[tick 40]** key down ArrowUp → Δmodel
**[tick 55]** pointer down (200,150) → (unhandled)
```

- **a name**: `update` called `u.handled("add-weight")` (several calls
  join with `, `). `on pan-left` names the [drawings hit](input-hits.md).
- **Δmodel**: no name, but `update` returned a different model reference.
- **(unhandled)**: no name and the same model. Nothing engaged.

With `pointer: ["click"]`, the press gets no verdict. If the target
changes before release, the pointer moves too far or the gesture is
cancelled, no `click` reaches `update` and the release gets no verdict
either. A missing named `target` or a center that misses it stops the run
with an inputs-file error. Only a delivered message can read `(unhandled)`.

Call `u.handled` when `Δmodel` is too coarse. A `tick` gets no verdict.
`param` changes keep their own `param: name → value` line. The browser runtime
streams the same signal on its `onEvent` entries as `handled?: readonly
string[]` and `changed?: boolean`.
