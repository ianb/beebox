# Embedding a sketch in a page
<!-- Produced from canvas-loop/facts/embed-html.yaml at threshold topic; edit the base, not this file. -->

Covers `mountSketch(mount, opts)` from `@ianbicking/canvas-loop/browser` (`panel`, `initialParams`, `onParamsChange`, `inspect`); the figure's `setParam(name, value)`, `trigger(name)`.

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

- An embedded sketch gets `keydown` and `keyup` only while its canvas has
  focus. The canvas is in the tab order (`tabIndex` 0) and takes focus when
  it is pressed. For keys anywhere on the page, keep the figure from
  `inspect` and forward them from a page listener:
  `figure.runtime.key({ type: "keydown", key: e.key })` (and `"keyup"`).
  Skip `e.repeat`, and skip keys typed into a page field.
