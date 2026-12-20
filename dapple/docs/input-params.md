[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Params and inputs over the canvas
<!-- Produced from dapple/facts/input-params.yaml at threshold topic; edit the base, not this file. -->

This file covers `params` kinds `number`, `boolean`, `select`, `text`, `button`; `panel: false`; `u.params`; `d.control`.

## Param declarations

Write settings inside `accepts.params`. Moving this slider redraws the circle
with the new radius. The figure needs no model or `update`.

```ts
import type { DrawTools, AcceptsDecl, ParamValues } from "@ianb/dapple";

export const accepts = {
  params: { radius: { type: "number", min: 1, max: 80, default: 24 } },
} as const satisfies AcceptsDecl;

export function draw(d: DrawTools<typeof accepts>, _model: undefined, p: ParamValues<typeof accepts.params>) {
  return d.circle(100, 100, p.radius, { fill: "#e89c19" });
}
```

Add `notify: true` to send `update` the new value too.
For example, `answer: { type: "text", default: "", notify: true }`.
A button has no value in `params`. Pressing it sends a `button` message
with its name. A button cannot take `notify`.

| Type | Declaration | `p` value |
| --- | --- | --- |
| number | `{ type: "number", min, max, default, step?, control? }` | `number` — a slider, or with `control: "field"` a box the person types into (only a valid, in-range value is sent; `step: 1` requires a whole number) |
| boolean | `{ type: "boolean", default }` | `boolean` |
| select | `{ type: "select", options: [...] as const, default }` | union of `options` — a row of toggle buttons, one per option |
| text | `{ type: "text", default, placeholder?, multiline?, maxLength?, suggestions? }` | `string`, empty allowed — a text box (a textarea with `multiline`) for typed answers, formulas, predictions |
| button | `{ type: "button" }` | — (arrives only as a `button` msg) |

Use `as const satisfies AcceptsDecl` so selects narrow to their option union.
Read values via `u.params.name` in `init` and `update`, and via `p` in `draw`.
Handle the `{ type: "button", name }` message in `update`.

For a long settings record, you can import the type `ParamsDecl` from
`@ianb/dapple` to check a local constant used as `accepts.params`.

Every declaration also takes `label`, `hint` and `panel`. `panel: false`
keeps the param out of the side panel.

Scripted numbers need only be finite. Replay ignores `min`, `max` and `step`.
Browser validation clamps to bounds and `setParam` rejects values off an
integer step. Use values the control can reach when testing a browser flow.

`suggestions: ["warm", "cool"]` on a text param offers those values, as
an HTML `<datalist>` does. The panel's box and a `d.control` box list them,
and the person may type anything else. The value is still any string within
`maxLength`; a link, `initialParams` or `setParam` can set one that is not
listed. Use it where a select is too strict: a list with one value known
only to the page. Give a non-empty list of distinct strings, each within
`maxLength`. `suggestions` with `multiline` is an error: a textarea has no
list.

Example: [`orbit`](../src/examples/orbit/figure.ts) — every param kind but `text`; a button resets the model and leaves the params.

## Inputs over the canvas

`d.control(name, { x, y, w, h?, fontSize?, align?, bold? })` in `draw` puts the
param's native input over the canvas at that box (logical pixels) for this
tick: a slider or number field, checkbox, text box or button, or for a select a
row of toggle buttons that fills the box (each button its text's width plus an
equal share of the rest, so size `w` to fit every option). Browser figures place
the real `<input>`/`<textarea>`/radio buttons there and take it out
of the panel; headless renders draw a stand-in showing the current value, so
snapshots show the layout. Coordinates are absolute. `d.group` does not move the
control. Call it each draw where the overlay should appear. When you stop calling it,
the panel widget can return unless the declaration has `panel: false`.
Scripted `param` inputs drive it headless as before. A text box with `notify: true` sends every
edit (empty included) as a `param` msg, so `update` sees the answer as it is
typed; keys typed into it are not `key` msgs. Use `u.handled` and a check
button, or check on each edit, as the exercise needs. `mountFigure`,
`<DappleFigure>` and the playground all place inputs.

Example: [`answer-box`](../src/examples/answer-box/figure.ts) — a typed answer checked on each edit.
