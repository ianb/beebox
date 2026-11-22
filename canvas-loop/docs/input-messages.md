# Messages, activity and engagement
<!-- Produced from canvas-loop/facts/input-messages.yaml at threshold topic; edit the base, not this file. -->

Covers `u.handled(name)`, `activity(model)`.

## Mouse and pointer messages

In a browser, mouse, touch and pen all arrive as the `mouse*` messages, so
one sketch serves a phone too. A drag that starts on the canvas does not scroll
the page, and a press always ends with `mouseup`, even when the finger leaves
the canvas or the browser cancels the touch. A finger has no hover: a touch
sketch gets `mousemove` only while pressed. Hit areas a fingertip must land
on want to be about 40 pixels across.

`mouseleave` says the pointer is gone: the mouse moved off the canvas, or a
finger lifted (after its `mouseup`). Clear hover state on it. A press that
slides off the canvas keeps sending `mousemove` until its `mouseup`; the
`mouseleave` comes after. An events file sends it as
`{ "frame": 90, "type": "mouseleave" }`, with no position.

Example: [`bounce`](../src/examples/bounce-tea.ts) — a drag as a mode on the model, from `mousedown` to `mouseup`.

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

Every scripted **interaction** event (mouse, key, trigger — not `tick`, not
`param`, not `snapshot`) gets an engagement verdict on its transcript line, so
an events file reads as a test of whether each input connected:

```
**[frame 30]** mousedown (180,216) on pan-left → add-weight
**[frame 40]** keydown ArrowUp → Δmodel
**[frame 55]** mousedown (200,150) → (unhandled)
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
