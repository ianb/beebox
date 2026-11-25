# Embedding a sketch in a page
<!-- Produced from canvas-loop/facts/embed-html.yaml at threshold topic; edit the base, not this file. -->

Covers `mountSketch(mount, opts)` from `@ianbicking/canvas-loop/browser` (`panel`, `initialParams`, `onParamsChange`, `inspect`, `engage`); the figure's `setParam(name, value)`, `trigger(name)`.

## The default export

A TEA module may ALSO carry a `default` export — a host-specific figure
factory that hands the named exports to the imperative browser API:

```ts
export default (cl, { mount, figure }) =>
  cl.mountSketch(mount, { module: { params, canvas, init, update, draw }, initialParams: figure.params });
```

The CLI reads only the contract exports and ignores `default`, so one file is
both the headless sketch and the figure entry.

## mountSketch

`mountSketch(mount, opts)` lives at `@ianbicking/canvas-loop/browser` — the
React-free twin of `<SketchFigure>` (which delegates to the same runtime
attach). Its opts: `module` (validated TEA module object), `seed?`,
`autoplay?`, `panel?` (declaration-generated controls; default on when the
module declares params), `transport?` (play/pause/restart; default off —
embeds are frameless), `initialParams?` (validated against the declaration;
unknown names or mismatched types warn and fall back to defaults),
`onParamsChange?`, `onEvent?`, `onError?`. It draws with WebGPU: a browser
without it reports `NoWebGpuError` through `onError`, and one with no GPU
adapter `NoGpuAdapterError`. It injects no styles — hosts import
`@ianbicking/canvas-loop/browser/figure.css` (CSP-clean by construction).

## Controls from the page

It returns the figure's teardown, which also carries the host's controls:
`setParam(name, value)`, `trigger(name)` and `dispose()`. Each call counts as
a user gesture (it unlocks sound) and is checked like a panel edit: an
unknown name, a mismatched value or a number off a whole-number `step` warns
and is ignored, an out-of-range number is clamped. A call before the figure runs applies when it starts, but
cannot unlock sound. `onParamsChange` reports every applied change, the
host's and a restart's included, so a page can push values in and hear them
out:

```ts
const figure = mountSketch(el, { module: sketch, panel: false, onParamsChange: (v) => (slider.value = String(v.size)) });
slider.addEventListener("input", () => figure.setParam("size", slider.valueAsNumber));
chime.addEventListener("click", () => figure.trigger("ring")); // a button outside the figure plays the sketch's sound
```

## Log and layout

A figure's log (`v.log` and warnings) goes to the browser
console as `[canvas-loop] frame N: …`. The figure shrinks to fit a narrow column; the
canvas keeps its aspect ratio and pointer input stays accurate.

## Keys

- `keys.use` lists exact `KeyboardEvent.key` values: space is `" "`, and
  `"r"` and `"R"` are different keys. Esc, Tab, Control and Meta belong to
  the page and cannot be declared. `hint` (at most 48 characters) shows
  under the canvas.
- A sketch with no `keys` export gets no key input, no tab stop and no
  key state: a press or Tab does nothing keyboard-related.
- A sketch with `keys` shows one of two states on its canvas
  (`data-cl-keys`): `"wants"` (a dashed outline; the chip under the canvas
  shows the hint dimmed, with "Click to use keys") or `"engaged"` (a solid
  ring; "Keys on"). Its declared keys reach `update`, and are kept from the
  page (space does not scroll, repeats included), only while engaged.
- It engages when pressed, tapped or tabbed to; Esc, Tab, a click
  elsewhere, scrolling it mostly out of view, or a failure leave, and each
  held key gets its `keyup`. Ctrl and Meta combinations stay with the
  browser.
- `use: "all"` engages only by a press or Enter, shows "Esc to leave", and
  Esc stops it while keeping focus.
- `mountSketch(mount, { engage: "page" })` engages once at start, for a
  figure that is the whole page (`cli page` does this); anything the
  person does first cancels it.
- Theme the states with CSS variables: `--cl-keys-ring`,
  `--cl-keys-ring-all`, `--cl-keys-wants`, `--cl-keys-chip-ink`,
  `--cl-keys-chip-paper`.
