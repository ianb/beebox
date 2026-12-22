[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Embedding a figure in a page
<!-- Produced from dapple/facts/embed-html.yaml at threshold topic; edit the base, not this file. -->

## A page you can copy

Start in a project with `@ianb/dapple` installed. Copy
[the pinwheel](../src/examples/pinwheel/figure.ts) to `figure/figure.ts`.
It has a numeric setting, a button, a Space shortcut and a gust count.
The page below fits the picture and controls in 900 × 600 CSS pixels.

**index.html**

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Paper pinwheel</title>
<link rel="stylesheet" href="dist/main.css">
<style>
  body { margin: 0; width: min(100%, 900px); }
  #picture { width: min(100%, 810px); margin: auto; }
  footer { display: flex; align-items: center; justify-content: center; gap: 1em; height: 60px; }
</style>
<body>
<div id="picture"></div>
<footer>
  <label>Strength <input id="strength" type="range" min="4" max="16" value="10"></label>
  <button id="blow">Blow</button>
  <output id="count">Gusts: 0</output>
</footer>
<script type="module" src="dist/main.js"></script>
</body>
</html>
```

**src/main.ts**

```ts
import { mountFigure, type EmittedEvent, type MountHandle } from "@ianb/dapple/browser";
import "@ianb/dapple/browser/figure.css";
import * as figure from "../figure/figure.js";

const picture = document.querySelector<HTMLElement>("#picture")!;
const strength = document.querySelector<HTMLInputElement>("#strength")!;
const count = document.querySelector<HTMLOutputElement>("#count")!;

const handle: MountHandle = mountFigure(picture, {
  module: figure,
  renderer: "svg",
  panel: false,
  engage: "press",
  initialParams: { strength: strength.valueAsNumber },
  onEvent(event: EmittedEvent) {
    const gusts = event.summary?.gusts;
    if (typeof gusts === "number") count.value = `Gusts: ${gusts}`;
  },
});

const canvas = picture.querySelector("canvas")!;
canvas.setAttribute("aria-label", "Paper pinwheel. Press the wheel or Space to spin.");
strength.oninput = () => handle.setParam("strength", strength.valueAsNumber);
document.querySelector<HTMLButtonElement>("#blow")!.onclick = () => handle.press("gust");
```

**tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2023", "module": "ESNext", "moduleResolution": "Bundler",
    "lib": ["ES2023", "DOM", "DOM.Iterable"], "types": ["@webgpu/types"],
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
    "noUncheckedSideEffectImports": true, "noEmit": true, "skipLibCheck": true
  },
  "include": ["src/main.ts"]
}
```

Run `npm install -D typescript esbuild @webgpu/types` once in the project
root. Type-check, then bundle and open the local server URL.

```sh
npx tsc -p tsconfig.json
npx esbuild src/main.ts --bundle --format=esm --outdir=dist --servedir=.
```

- esbuild emits both files linked in the HTML. The package ships the CSS
  type declaration. The figure uses only named exports. The host imports
  the module as a namespace. This figure works with SVG. Omit
  `renderer` for automatic selection (a timed figure then needs WebGPU).
- The pinwheel's logical size is 450 × 300. At 900 × 600 the host leaves
  60 px for its own controls. The stage fits 810 × 540 and shrinks to
  the host width or 90% of viewport height. For another aspect ratio,
  multiply the available height by the figure's width divided by its height.
- The canvas exists as soon as `mountFigure` returns. Give it an
  `aria-label` even if you pass a manifest. Its `description` supplies
  `aria-description`. For a still, also set `role="img"` on the canvas.
- With `engage: "press"`, click the wheel or Tab to the figure before
  pressing Space. Esc releases keys. Use `engage: "page"` for a figure
  that owns the whole page. See [Keys](#keys).
- Import `MountFigureOptions`, `MountHandle` and `EmittedEvent` from
  `@ianb/dapple/browser`. The event is a recorded input
  (`TeaScriptInput` from `@ianb/dapple/headless`) with optional fields
  `handled?: readonly string[]`, `changed?: boolean`, `targets?: readonly string[]`
  and `summary?: Record<string, unknown>`. Narrow the values before use.
  A param edit or an input acknowledged with `u.handled` carries the
  figure's [summary](input-messages.md#summary) after the edit.
  Ticks do not stream. Call `handle.dispose()` when removing the figure.

## Host API

Covers `mountFigure(mount, opts)` from `@ianb/dapple/browser` (`panel`, `initialParams`, `onParamsChange`, `inspect`, `engage`); the figure's `setParam(name, value)`, `press(name)`; the `accepts.keys` and `accepts.wheel` engagement cues.

## The default export

A TEA module may ALSO carry a `default` export — a host-specific figure
factory that hands the named exports to the imperative browser API:

```ts
type FigureParams = Record<string, string | number | boolean>;
type Host<Mount, Result> = {
  mountFigure(mount: Mount, options: { module: object; initialParams: FigureParams }): Result;
};
export default <Mount, Result>(cl: Host<Mount, Result>,
  { mount, figure }: { mount: Mount; figure: { params: FigureParams } }) =>
  cl.mountFigure(mount, { module: { accepts, size, init, update, draw }, initialParams: figure.params });
```

The CLI type-checks the whole file, including the factory. A run calls
the named figure exports and ignores `default`.

## mountFigure

A mount is one running instance of a figure. To use an existing canvas,
call `attachFigure(canvas, opts)`. It returns a `FigureAttachment` with
`ready`, `runtime` and `teardown()`.

`mountFigure(mount, opts)` lives at `@ianb/dapple/browser` — the
React-free twin of `<DappleFigure>` (which delegates to the same runtime
attach). Its opts: `module` (validated TEA module object), `seed?`,
`clock?` (a pinned ISO instant), `zone?` (default local), or `today?` alone (UTC midnight),
`autoplay?`, `panel?` (declaration-generated controls; default on when the
module declares params), `transport?` (play/pause/restart; default off —
embeds are frameless), `initialParams?` (validated against the declaration;
unknown names or mismatched types warn and fall back to defaults),
`onParamsChange?`, `onEvent?`, `onError?`, `moment?` and `momentInputs?` (start at a manifest moment). Pass `manifest` for the accessible
description, presentation defaults and renderer preference. An explicit
`renderer` (`"gpu"` or `"svg"`) takes precedence over `renderers.preferred`.
Otherwise an untimed figure starts in SVG if the first drawing is supported.
Timed figures and those needing GPU features use WebGPU. Declare keys to
make the figure keyboard focusable. Named SVG drawings have a title and
an accessible label. With `motion: true`, the host can set `reducedMotion`
or let the browser supply the viewer's preference at mount. With WebGPU, a browser
without it reports `NoWebGpuError` through `onError`, and one with no GPU
adapter `NoGpuAdapterError`. It injects no styles — hosts import
`@ianb/dapple/browser/figure.css` (CSP-clean by construction).

In a TypeScript host (the page's `main.ts`, for example), use
`import * as figure from "../figure/figure.js"` for `figure/figure.ts`.
TypeScript resolves the source file. A literal `.ts` import can cause
TS5097 unless the host enables `allowImportingTsExtensions`. Run the
host's type check from its project root with the DOM library enabled.
The package declares `import "@ianb/dapple/browser/figure.css"` for
side effects. The host bundler must load CSS.

If the GPU device is lost, the figure tries to get a new one when it
comes back into view. If a shader had run on the page, shader effects
stay off until you reload the page.

On a live page use `?renderer=svg&s=<figure-key>` to choose live SVG and
a figure. See [renderer coverage](svg.md#renderer-coverage) for supported
filters, brush differences and the omissions reported in SVG.
Compare renderers with `dapple perf --renderer gpu` or `dapple perf --renderer svg`.

## Controls from the page

`mountFigure` returns a `MountHandle`. Read its `accepts` property for the input declaration.
Once running, `nextWake` is `"never"`, `"next"` or an alarm. `asleepUntil`
gives the absolute tick for an alarm and otherwise `undefined`. `atRest`
means no pending inputs or model wake. Audio can still play at rest.
`suspended` reports pause or off-screen suspension. A suspended figure can
still have a pending alarm. Before startup `nextWake` is `undefined` and
`atRest` is false. `clockExpiresAt` gives the next observable live wall change
in milliseconds since the Unix epoch. It is `undefined` with no clock or a
pinned one. Recheck after resume before reusing a live preview.

Call the handle to tear down the mount, or call
`dispose()`. To edit a param or press a button, use
`setParam(name, value)` or `press(name)`. Each call counts as
a user gesture (it unlocks sound) and is checked like a panel edit: an
unknown name, a mismatched value or a number off a whole-number `step` warns
and is ignored, an out-of-range number is clamped. A call before the figure runs applies when it starts, but
cannot unlock sound. `onParamsChange` reports every applied change, the
host's and a restart's included, so a page can push values in and hear them
out:

```ts
const handle = mountFigure(el, {
  module: figure,
  panel: false,
  onParamsChange: (values) => (slider.value = String(values.size)),
});
slider.addEventListener("input", () => handle.setParam("size", slider.valueAsNumber));
chime.addEventListener("click", () => handle.press("ring")); // a button outside the figure plays the figure's sound
```

## Time and moments from the page

A host that builds its own controls leaves `transport` and `panel` off and
drives the figure through the handle. `paused` says whether time is stopped
and `setPaused(paused)` stops or starts it, as the transport's Pause and Play
do. A paused figure still takes inputs. `tick` is the count of completed ticks
(the tick the next `tick` message carries), `furthestTick` the furthest the
run has reached, `seed` the run's seed and `params` the current values
(frozen, replaced on each change). Read them each animation frame to show
them. `restart(seed?)` starts the run again from its first image and clears
the recording. Before the figure runs, `tick` is 0, `seed` is `undefined`
and `params` is empty, and the calls wait.

`seek(tick)` goes to a tick and shows it as one frame. Back, it replays the
recorded inputs unseen, from a checkpoint kept every 120 ticks (further apart
on a long run), and reaches the state a straight run reached; the figure's
`draw` can be called on the way, unseen, to find what a recorded pointer hit.
Forward past `furthestTick` it folds the ticks between with no inputs: the
future has none. One seek plays at most an hour of ticks past the furthest.
Inputs stamped with the tick itself count as part of it, since a paused
figure records its inputs at the tick it waits at; play that reaches a tick
has them too. Inputs made and not yet folded are folded first, at the tick
the figure is at. Inputs recorded later are kept, and play again as time
reaches them (their `onEvent` entry carries `replayed: true`), until a new
input at an earlier tick drops them, like an edit after an undo. A seek
keeps the pause, plays no sound and reports the params it leaves through
`onParamsChange`. A `seek` or `restart` called from `onEvent` waits until
the inputs being folded are done. A figure with `accepts.clock` or a `sound`
export replays from the start on each seek back, and a live wall clock goes
on reading the present, so its next reading is a new input. For a figure
without time, `seek(n)` is the state after its first n inputs. The built-in
transport's button does not follow `setPaused`: leave `transport` off when
the page has its own.

`recording()` returns what replays to the state now in a manifest moment's
terms: `{ seed, tick, at, exact, params, inputs }`. Save `inputs` as a sibling
file and `{ inputs: file, seed, at, params }` as a moment. `at` is `tick - 1`.
When inputs were made at this tick while the figure waited, or nothing has
run, `at` is `tick` and `exact` is false: the moment is one tick later than
the state now. `params` holds the values the run started with; later changes
are in `inputs`. For a figure without time `tick` stays 0, `at` counts the
inputs folded and `exact` is true.

`pointAt(event)` says where a DOM event is in the figure:
`{ x, y, width, height, targets }`, in whole canvas pixels, with the named
drawings a press there would hit, innermost first. The figure hears and
records nothing, so a host can take a comment on a point without acting on
the figure. It is `undefined` off the canvas and before the figure runs.
`teaRun`'s `mark: [x, y]` rings that point in the images of a run.

To start at a moment pass `moment`, its name in `manifest.moments` or the
recipe itself, and `momentInputs`, the parsed content of the recipe's inputs
file. The figure takes the recipe's `params`, `seed`, `clock` and
`reducedMotion` in place of the mount's, folds the inputs up to `at` without
drawing, draws once and waits paused; `autoplay: true` plays on. It is in the
state `dapple run --moment` reaches, and is live from there. A moment the
mount can tell it cannot start at (an unknown name, a param or an input the
figure does not accept) throws as a bad module does, and leaves nothing in the
page; one that fails as it runs (a `target` that names nothing drawn) goes to
`onError`. A recorded clock start keeps its civil reading.

```ts
const handle = mountFigure(el, { module: figure, manifest, moment: "dusk", momentInputs: await (await fetch("tour.json")).json() });
play.addEventListener("click", () => handle.setPaused(!handle.paused));
scrub.addEventListener("input", () => handle.seek(scrub.valueAsNumber));
```

## Controls from a live page's script

The controls and diagnostics on a `dapple page` preview can make the document
taller than the viewport. For a fixed size use `mountFigure` in your own layout.
On a preview, script added to the page drives the figure through
the `.dapple-figure` element's `dappleHandle` property: a frozen object with that
figure's `setParam(name, value)` and `press(name)`, checked as above, and
no `dispose`. It is set as the figure mounts, before it runs, and the
element then dispatches a bubbling `dapple-handle-ready` event whose `detail`
is the same object. Both say the handle exists, not that the figure runs:
a figure that fails to start ignores the calls. A call that passes the
checks is recorded as a `param` or `button` input in order, with a tick
only for timed figures. An inputs file of the recorded session
replays it. Do not drive the param panel's inputs: their markup is not an
interface.

```js
const use = (figure) => button.addEventListener("click", () => figure.setParam("camera", "2 120 80"));
const el = document.querySelector(".dapple-figure");
if (el?.dappleHandle) use(el.dappleHandle);
else document.addEventListener("dapple-handle-ready", (e) => use(e.detail), { once: true });
```

## Log and layout

A figure's log (`d.log`, `u.warn`/`d.warn` and warnings) goes to the browser
console as `[dapple] tick N: …` or `[dapple] input N: …` for untimed figures. The figure shrinks to fit a narrow column; the
canvas keeps its aspect ratio and pointer input stays accurate.

## Keys

- `accepts.keys` accepts `"all"` or a nonempty array of exact `KeyboardEvent.key`
  values. Each entry is one Unicode code point or one of ArrowUp, ArrowDown,
  ArrowLeft, ArrowRight, Enter, Backspace, Delete, Home, End, PageUp,
  PageDown, Shift, Alt and F1 through F12. For example, space is `" "`, and
  `"r"` and `"R"` are different keys. Esc, Tab, Control and Meta belong to
  the page and cannot be declared. `hint` (at most 48 characters) shows
  over the canvas while engaged; `hintCorner` (`"bottom-left"` by default,
  or `"bottom-right"`, `"top-left"`, `"top-right"`) moves it off a
  `d.control` input in that corner.
- A figure with no `accepts.keys` or `accepts.wheel` gets no key or
  wheel input, no tab stop and no engagement state: a press or Tab does
  nothing keyboard-related.
- A figure with `accepts.keys` or `accepts.wheel`, shows one of two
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
  corner are written once, in `accepts`.
- On a touch-only device (a finger, no hover, no mouse or trackpad) the
  overlay is hidden, since there is likely no keyboard or wheel; the first
  key pressed on the page shows it. A tap still focuses the figure.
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
- A figure with `keys: "all"` in `accepts` engages only by a press or Enter.
  The pill says "Enter to start" when tabbed to, the brackets have their
  own color, and Esc stops engagement while keeping focus.
- `mountFigure(mount, { module: figure, engage: "page" })` engages once at
  start for a figure that is the whole page (`dapple page` does this).
  Anything the person does first cancels it.
- Theme the states with CSS variables: colors `--dapple-keys-wants`,
  `--dapple-keys-ring`, `--dapple-keys-ring-all`, `--dapple-keys-pill-ink`,
  `--dapple-keys-pill-paper`; sizes `--dapple-keys-bracket`,
  `--dapple-keys-bracket-engaged`, `--dapple-keys-bracket-width`,
  `--dapple-keys-bracket-width-engaged`, `--dapple-keys-pill-inset`. The brackets
  ease between states, except under reduced motion.
