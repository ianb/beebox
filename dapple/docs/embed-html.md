# Embedding a sketch in a page
<!-- Produced from dapple/facts/embed-html.yaml at threshold topic; edit the base, not this file. -->

Covers `mountSketch(mount, opts)` from `@ianb/dapple/browser` (`panel`, `initialParams`, `onParamsChange`, `inspect`, `engage`); the figure's `setParam(name, value)`, `trigger(name)`; the `keys` and `gestures` engagement cues.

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

`mountSketch(mount, opts)` lives at `@ianb/dapple/browser` — the
React-free twin of `<SketchFigure>` (which delegates to the same runtime
attach). Its opts: `module` (validated TEA module object), `seed?`,
`today?` (`u.today`; default: the viewer's local date),
`autoplay?`, `panel?` (declaration-generated controls; default on when the
module declares params), `transport?` (play/pause/restart; default off —
embeds are frameless), `initialParams?` (validated against the declaration;
unknown names or mismatched types warn and fall back to defaults),
`onParamsChange?`, `onEvent?`, `onError?`. It draws with WebGPU: a browser
without it reports `NoWebGpuError` through `onError`, and one with no GPU
adapter `NoGpuAdapterError`. It injects no styles — hosts import
`@ianb/dapple/browser/figure.css` (CSP-clean by construction).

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

## Controls from a live page's script

On a `cli page` page, script added to the page drives the figure through
the `.dapple-figure` element's `figure` property: a frozen object with that
figure's `setParam(name, value)` and `trigger(name)`, checked as above, and
no `dispose`. It is set as the figure mounts, before it runs, and the
element then dispatches a bubbling `dapple-figure-ready` event whose `detail`
is the same object. Both say the handle exists, not that the figure runs:
a figure that fails to start ignores the calls. A call that passes the
checks is recorded as a `param` or `trigger` event at the frame it applies
on, the same as a panel edit, so an events file of the recorded session
replays it. Do not drive the param panel's inputs: their markup is not an
interface.

```js
const use = (figure) => button.addEventListener("click", () => figure.setParam("camera", "2 120 80"));
const el = document.querySelector(".dapple-figure");
if (el?.figure) use(el.figure);
else document.addEventListener("dapple-figure-ready", (e) => use(e.detail), { once: true });
```

## Log and layout

A figure's log (`v.log`, `u.warn`/`v.warn` and warnings) goes to the browser
console as `[dapple] frame N: …`. The figure shrinks to fit a narrow column; the
canvas keeps its aspect ratio and pointer input stays accurate.

## Keys

- `keys.use` lists exact `KeyboardEvent.key` values: space is `" "`, and
  `"r"` and `"R"` are different keys. Esc, Tab, Control and Meta belong to
  the page and cannot be declared. `hint` (at most 48 characters) shows
  over the canvas while engaged; `hintCorner` (`"bottom-left"` by default,
  or `"bottom-right"`, `"top-left"`, `"top-right"`) moves it off a
  `v.control` input in that corner.
- A sketch with no `keys` export and no `gestures` export gets no key or
  wheel input, no tab stop and no engagement state: a press or Tab does
  nothing keyboard-related.
- A sketch with `keys`, or with `"wheel"` in `gestures`, shows one of two
  states over its canvas (`data-dapple-keys`): `"wants"` (thin, dim corner
  brackets and a pill with a keyboard icon and a cue; a press on the pill
  engages) or `"engaged"` (bright, longer brackets; the pill shows the hint
  and an Esc keycap; a press on the pill leaves, as Esc does). The overlay
  otherwise takes no pointer input and does not move the canvas. Its
  declared keys reach `update`, and are kept from the page (space does not
  scroll, repeats included), only while engaged; so does the wheel, for a
  figure that declares `"wheel"`.
- The cue says what engaging gives: keys only "Click to use keys", wheel
  only "Click to scroll the figure", both "Click to use keys and scroll"
  ("Tap" on a coarse pointer, a finger). Engaged without a hint, the pill
  says "Keys on", "Scroll on" or "Keys and scroll on". The hint and its
  corner are written once, in `keys` or in `gestures`.
- A figure that takes only the wheel is focusable by a press but is not a
  tab stop. A pinch needs no engagement: it goes to a figure that declares
  `"pinch"` whenever it runs, and shows no overlay when that is all the
  figure takes.
- It engages when pressed, tapped or tabbed to, a press on its own
  buttons and cards included; Esc, Tab, a click elsewhere, scrolling it
  mostly out of view, or a failure leave, and each held key gets its
  `keyup`. With a card that has a close button open, Esc closes it first
  ([html-layer.md](html-layer.md)). Ctrl and Meta combinations stay with the
  browser.
- `use: "all"` engages only by a press or Enter (the pill says "Enter to
  start" when tabbed to), draws its brackets in its own color, and Esc
  stops it while keeping focus.
- `mountSketch(mount, { engage: "page" })` engages once at start, for a
  figure that is the whole page (`cli page` does this); anything the
  person does first cancels it.
- Theme the states with CSS variables: colors `--dapple-keys-wants`,
  `--dapple-keys-ring`, `--dapple-keys-ring-all`, `--dapple-keys-pill-ink`,
  `--dapple-keys-pill-paper`; sizes `--dapple-keys-bracket`,
  `--dapple-keys-bracket-engaged`, `--dapple-keys-bracket-width`,
  `--dapple-keys-bracket-width-engaged`, `--dapple-keys-pill-inset`. The brackets
  ease between states, except under reduced motion.
