# Params and inputs over the canvas
<!-- Produced from dapple/facts/input-params.yaml at threshold topic; edit the base, not this file. -->

This file covers `params` kinds `number`, `boolean`, `select`, `text`, `trigger`; `panel: false`; `u.params`; `v.control`.

## Param declarations

`params` is a record of declarations. Five types:

| Type | Declaration | `p` value |
| --- | --- | --- |
| number | `{ type: "number", min, max, default, step?, control? }` | `number` — a slider, or with `control: "field"` a box the person types into (only a valid, in-range value is sent; `step: 1` requires a whole number) |
| boolean | `{ type: "boolean", default }` | `boolean` |
| select | `{ type: "select", options: [...] as const, default }` | union of `options` — a row of toggle buttons, one per option |
| text | `{ type: "text", default, placeholder?, multiline?, maxLength? }` | `string`, empty allowed — a text box (a textarea with `multiline`) for typed answers, formulas, predictions |
| trigger | `{ type: "trigger" }` | — (arrives only as a `trigger` msg) |

Declare with `as const satisfies ParamsDecl` so selects narrow to their option
union. Read values via `u.params.name` (in `update`) and the `p` argument (in
`draw`). Triggers carry no value — handle the `{ type: "trigger", name }` msg.

Every declaration also takes `label`, `hint` and `panel`. `panel: false`
keeps the param out of the side panel.

Example: [`orbit`](../src/examples/orbit-tea.ts) — every param kind but `text`; a trigger resets the model and leaves the params.

## Inputs over the canvas

`v.control(name, { x, y, w, h?, size?, align?, bold? })` in `draw` puts the
param's native input over the canvas at that box (logical pixels) for this
frame: a slider or number field, checkbox, text box or button, or for a select a
row of toggle buttons that fills the box (each button its text's width plus an
equal share of the rest, so size `w` to fit every option). Browser figures place
the real `<input>`/`<textarea>`/radio buttons there and take it out
of the panel; headless renders draw a stand-in showing the current value, so
frames show the layout. Call it every frame the input should show: an input not
placed in a frame is hidden (a three-species equation places three boxes).
Scripted `param` events drive it headless as before. A text box sends every
edit (empty included) as a `param` msg, so `update` sees the answer as it is
typed; keys typed into it are not `key` msgs. Use `u.handled` and a check
button, or check on each edit, as the exercise needs. `mountSketch`,
`<SketchFigure>` and the playground all place inputs.

Example: [`answer-box`](../src/examples/answer-box-tea.ts) — a typed answer checked on each edit.
