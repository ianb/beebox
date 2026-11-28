# Messages, activity and engagement
<!-- Produced from canvas-loop/facts/input-messages.yaml at threshold topic; edit the base, not this file. -->

Covers `gestures` export (`use: ["wheel", "pinch"]`); `wheel` and `pinch` messages; `u.handled(name)`, `activity(model)`.

## Message types

The helper types are `PointerMsg`, `KeyMsg`, `WheelMsg` and `PinchMsg`. A
sketch still written for the old `mousedown` and `keydown` names fails its
type check with a line such as `msg.type "mousedown" was removed: …`, which
points to [the migration guide](../migrations/msg-categories.md).

## Pointer messages

In a browser, mouse, touch and pen all arrive as `pointer` messages, so
one sketch serves a phone too. A drag that starts on the canvas does not scroll
the page, and a press always ends with a `pointer` `up`, even when the finger
leaves the canvas or the browser cancels the touch. An `up` for a press that
ended without a lift (the browser took the touch, or capture was lost) has
`cancelled: true`: a sketch that acts on a release does not take it for a click. A finger has no hover: a touch
sketch gets `move` only while pressed. Hit areas a fingertip must land
on want to be about 40 pixels across.

Every `pointer` message but `leave` also has `shift`, `alt`, `ctrl` and
`meta` (the keys held) and `pointerType` (`"mouse"`, `"touch"` or `"pen"`);
`down` and `up` add `button` (`"left"`, `"middle"`, `"right"`, `"back"` or
`"forward"`) and `clicks`. The runtimes always set them, and the type marks
them optional, so read them plainly: `if (msg.shift)`, `msg.clicks === 2`,
`msg.button === "right"`.

`clicks` counts quick presses on one spot. A press continues a series when
the series' last press came at most 30 frames earlier and was released
within 6 canvas pixels of where it went down, this press is within 6 pixels
of it, and the button and pointer type are the same; otherwise `clicks` is 1.
A `pointer` `up` carries its press's count. Frames are simulation frames, so a
`--fps 30` replay of a browser recording keeps the counts, and presses made
while a figure is paused (its frames stop) join one series when they are
near each other. Only a press's ends count toward `clicks`: a
drag that ends where it started counts, and so does a press the browser
cancelled where it began (a sketch that acts on release checks
`cancelled`). A transcript prints the details that differ
from the defaults before the target, `pointer down (40,60) shift right ×2 on
knob`; a folded repeat of an unhandled line does not show its modifiers or
button.

Every press reaches the sketch, whatever its button; `button` tells them
apart. A right press also opens the browser's menu over the figure, so put
a second action on a modifier (`msg.alt`, `msg.ctrl`), not on the right
button.

A `pointer` `leave` says the pointer is gone: the mouse moved off the canvas, or a
finger lifted (after its `up`). Clear hover state on it. A press that
slides off the canvas keeps sending `move` until its `up`; the
`leave` comes after. An events file keeps the old line names: it sends
this as `{ "frame": 90, "type": "mouseleave" }`, with no position, and a
`mousedown`, `mouseup`, `mousemove`, `keydown` or `keyup` line becomes the
matching `pointer` or `key` message. A `mouseup` line may hold
`"cancelled": true`, for a press that ended without a lift.

Example: [`bounce`](../src/examples/bounce-tea.ts) — a drag as a mode on the model, from `pointer` `down` to `up`.

## Wheel and pinch

A `wheel` message has `x`, `y`, `target` and `targets` (where the
pointer is, as for a `pointer` message) and `dx`, `dy`: how far the page
would have scrolled, in canvas pixels; a positive `dy` scrolls down. A
`pinch` message has the same place fields and `scale`, the zoom factor
since the last pinch message (above 1 zooms in), about `x`, `y`. A trackpad
pinch arrives as a `pinch`. Neither moves the pointer.

A sketch that takes the wheel or a pinch exports them:
`export const gestures: GesturesDecl = { use: ["wheel", "pinch"], hint: "Scroll to move, pinch to zoom" }`.
Without the export neither reaches the sketch. In a page:

- A pinch goes to a figure that declares `"pinch"` whenever it runs. A
  trackpad pinch arrives as Ctrl-wheel, so Ctrl-wheel over a figure that
  does not take `"pinch"` zooms the page.
- The plain wheel goes to a figure that declares `"wheel"` only while it is
  engaged, as keys are (after a click or tap); otherwise the page scrolls.
  A figure that takes the wheel shows the same brackets and pill as one
  that takes keys; until a click its pill reads "Click to scroll the figure".
- The `hint` and `hintCorner` are written once, in `keys` or in
  `gestures`; setting `hint` in both, or `hintCorner` in both, is an error.

Example: [`pan-zoom`](../src/examples/pan-zoom-tea.ts) — a map panned by the wheel and zoomed by a pinch about its point.

An events file sends a wheel as `{ "frame": 40, "type": "wheel", "x": 400, "y": 300, "dy": 120 }`
and a pinch as `{ "frame": 60, "type": "pinch", "target": "park", "scale": 1.25 }`.
Aim with both `x` and `y`, or with a `target`; one coordinate alone, or
both forms, is an error. `dx` and `dy` are finite and default to 0, but not
both 0; `scale` is finite, above 0 and not 1. An aimed gesture does not
move the scripted pointer. A wheel or pinch line the sketch's `gestures`
export does not declare fails the run (a key line it does not declare only
warns). Transcript lines read `wheel (400,300) dy 120 on park → pan` and
`pinch (410,110) ×1.5 on park → zoom`.

## Activity

An optional `activity(model)` export turns the state into a small data
object, the way `draw` turns it into pixels:

```ts
export function activity(model: DeepReadonly<Model>): Record<string, unknown> {
  return { molecules: model.molecules.map(formula), openBonds: openBonds(model) };
}
```

After an input `update` handled (it called `u.handled`) or a param change,
the runtime calls it on the new model and adds the result as `activity` to
the event it streams to the host (`onEvent`). Headless transcripts show it as
an `activity {…}` line. Keep it pure and small: what the state means, not
the whole model. If it throws or returns a non-object, the event goes without
it and the console warns once; the sketch keeps running. What the host does
with it is the host's business: a beebox figure logs it as the person's
activity for the chat agent.

Example: [`answer-box`](../src/examples/answer-box-tea.ts) — `activity` after each handled input.

## Engagement verdicts

Every scripted **interaction** event (pointer, key, wheel, pinch, trigger — not `tick`, not
`param`, not `snapshot`) gets an engagement verdict on its transcript line, so
an events file reads as a test of whether each input connected:

```
**[frame 30]** pointer down (180,216) on pan-left → add-weight
**[frame 40]** key down ArrowUp → Δmodel
**[frame 55]** pointer down (200,150) → (unhandled)
```

- **a name**: `update` called `u.handled("add-weight")` (several calls
  join with `, `). `on pan-left` names the [drawings hit](input-hits.md).
- **Δmodel**: no name, but `update` returned a different model reference.
- **(unhandled)**: no name and the same model. Nothing engaged.

A `tick` changes everything and handles nothing; an absorbed click (a toggle
already in its target state) handles and changes nothing. Call `u.handled`
when `Δmodel` is too coarse. A scripted click aimed at a moving target that
has drifted reads `(unhandled)`, so the miss shows in the transcript. `param`
changes keep their own `param: name → value` line. The browser runtime
streams the same signal on its `onEvent` entries as `handled?: readonly
string[]` and `changed?: boolean`.
