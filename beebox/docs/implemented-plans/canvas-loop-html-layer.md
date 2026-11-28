---
title: "canvas-loop HTML layer: anchored Markdown popups and overlay buttons from draw"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/features/2026-11-24-figure-html-layer-around-canvas.md
---
# canvas-loop HTML layer: anchored Markdown popups and overlay buttons from draw

A sketch's `draw` can return two kinds of HTML node beside its drawing: an
anchored popup card and a group of overlay buttons. Popups hold Markdown
that canvas-loop renders itself. Presses,
`#msg:` links and closes reach `update` as a new `html` message, are
recorded in events files, and replay headless. Headless runs draw each node
as a labelled box at an estimated size and list its full text, links and
button states in the transcript. Page chrome outside the figure stays host
HTML and drives the figure through the page handle
(`beebox/docs/implemented-plans/canvas-loop-page-handle.md`).

**Issues addressed:** `issues/features/2026-11-24-figure-html-layer-around-canvas.md`
(the design discussion this plan settles). Related, not resolved here:
`issues/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md`
(fullscreen from the sketch stays open), `issues/features/2026-11-24-box-fullscreen-container.md`,
`issues/features/2026-11-24-canvas-loop-param-panel-controls.md`,
`issues/docs-and-chores/2026-11-22-canvas-loop-control-tab-order.md`
(HTML nodes add tab stops; the order rule below covers them, `v.control`'s
own order stays that issue's). Searched `issues/` and `beebox/docs/plans/`
for "html layer", "HTML layer" and "popup": the hits for "popup" are other
surfaces (for example `beebox/docs/plans/clerk-tab-arrangements.md`), none
a figure layer.

## Design

### Situations

- When Priya reads a courseware article with a neighbourhood map figure and
  clicks the library on the map, I want a small card to open beside the
  library with its hours and a link to its website, so I can read it as
  text, select the address, and follow the link in a new tab.
- When the card says "see the park next door", I want that phrase to be a
  link that moves the map to the park and opens the park's card, so I can
  follow the figure's own connections without hunting for the park.
- When I pan or zoom the map while a card is open, I want the card to stay
  beside the library, and to go away when the library leaves the view, so
  the card never points at nothing.
- When I want to zoom with buttons instead of a pinch, I want "+", "−" and
  "Reset" buttons in the figure's corner, real buttons that Tab reaches and a
  screen reader names, so I can use the map with a keyboard.
- When I read the figure in a narrow card on my phone, I want a card that
  does not fit beside the library to flip or shift and to scroll inside
  itself, so it never runs off the figure.
- When the agent builds the figure, I want to read in the check render where
  each card sits and all of its text and links, so I can fix wrong library
  hours without opening a browser.
- When a figure is a pendulum or a balance with no cards, I want nothing
  new: no extra tab stops, no extra work per frame, the same messages as
  before.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Click a thing that has a card | show: the sketch opens the card (model state) | the figure, beside the thing | waits to be found |
| `#msg:` link in a card | act: the sketch moves and opens what the link names | the figure | none beyond the figure's change |
| Pan or zoom with a card open | show: the card follows its anchor; hidden while the anchor is off the canvas | the figure | background |
| Overlay buttons | show: always there while the sketch draws them | the figure's corner | waits to be found |
| A figure without HTML nodes | quiet | none | none |

The moment a card opens is the person's press on the thing, handled by the
sketch's `update`. canvas-loop never opens a card by itself.

### Spirit

- **Serves:** "feel like a place". The map's places carry real text the
  person can select, translate and follow, as a page does.
- **Risks:** "see the gears", if a card's link or button does something the
  person cannot see. Guard: a `#msg:` link is styled as a link inside the
  figure, external links open in a new tab and show their address on hover
  (the browser's own), and every press goes through `update`, so the
  figure's visible state is the only effect.

### Trust

Shows only; acts on no box data. Every action is the person's press. An
external link opens a new tab, which the browser shows as one. No rung
changes.

### When it goes wrong or does nothing

- **The card does not fit anywhere around its anchor:** it shifts inside the
  figure and scrolls inside itself; it is never cut off by the page.
- **The anchor leaves the canvas** (panned away): the card hides; it comes
  back when the anchor returns, with its scroll kept.
- **The Markdown holds raw HTML or a `javascript:` link:** the HTML shows as
  text and the link as plain text; the headless check names both in a
  warning, so the agent sees the mistake.
- **A `#msg:` link names something the sketch does not handle:** the
  transcript line reads `html link card-library "pool" (unhandled)`, and
  `examples:check` fails on it, as for any input.
- **The figure stops** (no WebGPU, a lost device, a frame that throws): its
  buttons and links go inert with it; on recovery they come back as the
  last frame drew them.

### Walkthrough

An article card with the map figure, in a box, on a laptop:

1. The figure runs; its `draw` returns the map under the camera `v.at` and
   `v.buttons("zoom", { x: 470, y: 10, corner: "top-right" }, [...])`.
   The layer builds three `<button>` elements in the figure's top-right
   corner.
2. Priya clicks the library drawing (`name: "library"`). `update` gets a
   `pointer` `down` with `target: "library"` and sets `open: "library"`.
3. The next `draw` returns `v.at(camera, [..., v.popup("card-library",
   { x: 212, y: 140 }, LIBRARY_MD, { side: "top", close: true })])`. The
   resolver collects the popup with the camera's matrix: its anchor is
   (318, 96) canvas px.
4. The layer creates the card, renders the Markdown (loading the Markdown
   module the first time in a box build), measures it, and places it above
   (318, 96), flipping below if it does not fit.
5. Priya clicks "the park next door" (`#msg:park`). The layer sends
   `{ type: "html", event: "link", key: "card-library", msg: "park" }`;
   `update` moves the camera to the park and sets `open: "park"`. The event
   is recorded as an events-file line of the same shape.
6. She presses Esc with focus in the card: `{ type: "html", event:
   "close", key: "card-park" }`; `update` clears `open`; the next draw
   returns no popup and the layer removes the card. Focus returns to the
   canvas.
7. The box activity log gets "pressed open-park" and "pressed close-card"
   from the names the sketch marked handled, through the existing reporter.

## Smallest fix and budget

**Smallest fix:** one call, `v.popup(key, anchor, markdown)`, with a fixed
side and no flip, events `link` and `close`, no buttons, a grey
box headless. That serves the map's info cards and nothing else.

**Chosen design (first delivery):** two node calls collected at resolve
time, one message category, a pinned Markdown lexer with a canvas-loop DOM
builder and one shared token inventory, a placement function, a layer made
by `attachSketch` (so the React figure and the playground show HTML nodes),
headless labelled boxes plus full-text transcript lines, the events-file
line, box theming and the docs topic, and one example. Headless Markdown
typesetting, `v.control` on the layer and any pointer veto are left out
(see "NOT in scope").

Estimate (additions plus deletions), revised after the plan review and
again after the boxholder dropped panels (D1):

| Track | Source and tests |
|---|---|
| A. Calls, resolve-time collection | 300 |
| B. `html` message, events line, both runtimes, migration | 650 |
| C. Markdown: lexer adapter, sanitizer, DOM builder, token inventory | 500 |
| D. Browser layer: keyed sync, placement, focus, wheel, lifetime | 780 |
| E. Headless boxes, transcript, `--outline` | 230 |
| G. Box: theme rule, docs topic, instructions | 60 |
| H. Example `map-cards` and its assertions | 260 |
| **Total** | **about 2,780** |

Dropping panels removes one call, its box spec, its placement mode (a
fixed corner with no flip), its display scaling and their tests: about 120
lines. Markdown tables stay inside popups: the lexer already gives table
tokens, and the DOM builder and the transcript's inventory need about 40
lines for them.

Authored docs: about 380 (a facts file `html-layer.yaml`, the migration
note's new section, README, CHANGELOG, one fact moved out of `start.md`).
Generated: about 300 (the produced `docs/html-layer.md`, the `start.md`
index line, the lockfile entry, rebuilt `dev/` pages).

**BIG CHANGE** (about 2,780 lines of source and tests, against the 2,000
line mark). What drives it: two runtimes each need the layer (DOM in the
browser, boxes and transcript headless); Markdown needs a sanitizer and a
builder; focus and wheel routing must join the existing engagement; and a
new `Msg` category touches every exhaustive switch: 21 files with 22
`case "pinch"` sites (12 examples, 4 test or GPU fixtures, the ESLint
fixture, `src/core/engagement.ts:87`, `src/browser/runtime/engine.ts:354`,
two in `src/headless/tea-runtime/runner.ts`, and
`beebox/src/templates/builtins/starters.ts:188`; from
`grep -rn 'case "pinch"' canvas-loop/src canvas-loop/test beebox/src beebox/test`).

Spread of the changed types: `View` (`src/core/tea.ts`) gains two
methods (one implementer, `RecordingView`); `Msg` gains a member (the 22
sites); `FrameRecord` (`src/scene/recorder/frame.ts:19-37`) and `Drawn`
(`src/browser/runtime/engine-types.ts:43-46`) gain a field each.
`SceneNode` does not change (track A).

## Stated preferences this plan trades against

- Boxholder, 2026-11-27: "the popups or buttons being part of canvas-loop.
  Then they really are dependent on the containers, TEA principal, etc."
  The layer lives in canvas-loop, driven by `draw` and `update`.
- Boxholder (paraphrase in the issue): it must not grow into React or
  Svelte. Two node calls, no nesting of HTML nodes, no components, no
  event handlers in `draw`: the vocabulary is closed (D1).
- Boxholder, D1 decided 2026-11-27: popups and buttons only, no panels.
  Chrome around a figure (title, key, legend, controls) belongs to the
  host: page HTML on an exhibit page, or a figure HTML wrapper in a box,
  driven through the page handle.
- Boxholder: "I'm okay having full Markdown rendering … they aren't
  _required_ to be completely pure, like we couldn't enforce it … we don't
  want them to build unspecified on the parent environment." Markdown is
  rendered by canvas-loop, pinned, with its own styles (D4); purity is a
  convention (D8).
- Boxholder: "it would need some positioning hints, because the size is
  unknown until the HTML renders it." The sketch gives an anchor and a side;
  the size never reaches the sketch (D3).
- Boxholder on `Msg`: adding a category is a deliberate break; "if we add a
  whole new type of input I guess some things will need updating, and maybe
  they should" (`canvas-loop-wheel-and-pinch.md`, "Message categories").
- The boxholder's standing preference for platform primitives over invented
  concepts: real `<button>`, `<a>`, `aria-pressed`, the platform's focus
  order; no bespoke attribute registry.
- The plan template's rule "When a DECISION is the risky part, extract it as
  a pure function": placement is one pure function (D3).
- Precedent: the wheel-and-pinch plan (a new input kind recorded in events
  files, wired in `attachSketch`, mirrored headless) and the keys overlay
  (`src/browser/keys/overlay.ts:74`, `canvas.after(overlay)`).

## What already exists

- **`v.control(name, box)`** (`src/core/tea.ts:351-357`): "Put param
  `name`'s native input over the canvas at `box` (canvas coordinates in
  logical pixels; `at` scopes do not move it) for this frame." The recorder
  keeps it as a frame output, not a node
  (`src/scene/recorder/view.ts:362-366`), refuses it inside a picture
  (`#notInPicture`, `view.ts:169-172`), and resolves stand-ins after the
  scene (`view.ts:145-146`; `src/scene/recorder/controls.ts:67-69`), which
  the headless surface composites above the scene
  (`src/headless/scene/surface.ts:181`). The browser places inputs by
  percentages of the logical size and scales font size by shown width
  (`src/browser/controls.ts:268-310`). Reuse: the percentage placement.
  Rebuild: the call shape, because an HTML node must move with `at` scopes
  (a camera), which a side-effect call cannot see.
- **`v.control` reaches only `mountSketch` figures.** Only `mountSketch`
  builds a `ControlOverlay` (`src/browser/mount.ts:303-312`, `onPlace` at
  `mount.ts:332-336`); `attachSketch.onPlace` is public, but the
  playground (`src/browser/app/playground.ts:144-153`) and `<SketchFigure>`
  (searched `src/react` for `onPlace`: no hits) pass none. Seen in a
  browser: the playground's "Answer box" example shows no text box
  (accessibility snapshot of `dev/canvas-loop-examples.html`, 2026-11-27).
  The HTML layer is built in `attachSketch`, so every host shows it;
  `v.control` stays where it is (NOT in scope).
- **Recorder-only metadata consumed at resolve.** A `paper` scope is an
  `at` node with its paper in a side map that the resolver reads and
  removes (`src/scene/recorder/resolve.ts:107-121`, `this.#d.papers.get(n)`,
  "A paper scope has no layer and no transform: its children take its
  place"). The resolver carries the composed matrix per node
  (`resolve.ts:198-199`) and knows whether it is in a picture body or mask
  (`ResolveContext.picture`, `inMask`; set in `view.ts:305` for a body).
  Reuse: HTML nodes follow the paper pattern, so `SceneNode` and the 21
  `case "debug"` switch sites do not change.
- **Keys overlay** (`src/browser/keys/overlay.ts:74-81`): inserted with
  `canvas.after(overlay)` and laid over the canvas by `offsetLeft/Top/Width/
  Height`. Reuse for the layer root. It does not follow a canvas moved by a
  CSS transform: `site-background.ts:47` translates the canvas alone; that
  caller draws no HTML nodes, and the limit is the overlay's today.
- **Wheel over an overlay** (`src/browser/keys/engage.ts:209-211`): the
  wheel listener is also on the overlay element. A figure that takes only
  pinch listens on the canvas alone (`wirePinchOnly`, `engage.ts:107-120`).
- **Engagement leaves on blur and releases held keys**
  (`src/browser/keys/state.ts:101`, `case "blur"`; the `releaseHeld`
  effect, `state.ts:138-141`; listeners at `engage.ts:213-217`).
- **Input recording**: `Runtime.trigger` pushes an intent
  (`src/browser/runtime/engine.ts:208-210`); `#flushPending` logs each with
  its frame and streams it to `onEvent` (`engine.ts:309-323`). While
  paused, the browser runtime redraws after each input batch, so several
  recorded inputs can share one frame number while the person saw a new
  drawing between them (review finding, `engine.ts:266`, `:317`).
- **Events-file parsing** (`src/headless/tea-events.ts:8-16`,
  `TeaScriptEvent`; dispatch by `type` at `tea-events.ts:287-294`).
  Guarantee: "all events for frame N dispatch, in file order, before frame
  N's `draw`" (`canvas-loop/README.md`, "Events file").
- **Aim by name** (`src/headless/tea-runtime/aim.ts:1-7`): a scripted
  pointer entry with `target` stops the run when the name is not there.
- **Box card hosting**: `figureActivityDetail`
  (`beebox/src/frontend/src/lib/figure-canvas-loop.ts:49-58`) reports any
  handled input except wheel and pinch as `pressed <handled names>`; an
  `html` event takes that branch with no change. Theme integration point:
  the `.bbx-figure-mount .cl-figure` rule
  (`beebox/src/frontend/src/themes/figure-controls.css:8`). Box docs ship
  canvas-loop topics listed in `CANVAS_LOOP_TOPICS`
  (`beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:25`, `:86`).
  An outdated figure is recognised by a `was removed:` line
  (`beebox/src/core/figure-sketch-check.ts:50`).
- **Page bundles** (`src/browser/bundle.ts:40-56`): esbuild, one ES module,
  no `splitting`, inlined into one HTML file (`htmlPage`); the playground
  and `cli page` are single files with no outside requests
  (`src/browser/build.ts:1`, `page-build.ts:95-100`). In the box frontend
  (Vite) a dynamic import becomes its own chunk
  (`FigureMount.tsx:78-83` already loads canvas-loop lazily).
- **Theming precedent**: `--cl-keys-*` variables
  (`src/browser/figure.css:17-26`).
- **`start.md` is at its cap**: 14,958 characters (`wc -m`) of 15,000
  (`test/docs/facts.test.ts:13`).
- **`TextRun`** (`src/core/paint.ts:21`): one line, `bold`/`italic`, one
  fill. Typesetting Markdown on the canvas would need more than this
  primitive; the first delivery does not try (track E).

## Prior art (external)

- CSS anchor positioning (`anchor-name`, `position-anchor`,
  `position-try-fallbacks`): Baseline 2026, newly available
  (https://developer.mozilla.org/en-US/docs/Web/CSS/position-try-fallbacks);
  sources disagree on Firefox's version, and Safari tries the base position
  first (https://caniuse.com/css-anchor-positioning). Evaluated only: D3.
- Floating UI (`computePosition` with `flip`, `shift`): the usual JS
  fallback. Evaluated only: the placement is one rectangle around one point
  inside one known box.
- `marked` (MIT; pinned at 18.2.1, the newest past the workspace's seven-day `minimumReleaseAge`; measured as 18.3.0): CommonMark with GFM tables, strikethrough and task
  lists; exports `Lexer` (`lib/marked.d.ts:846`, `_Lexer as Lexer`) with
  `gfm: true` by default (`gfm:!0` in `lib/marked.esm.js`), read from the npm
  tarball. Bundled and minified alone with esbuild: 54,283 bytes, 16,324
  gzipped (2026-11-27); the shipped increment (lexer plus builder) is
  measured in C1. Adopted as a pinned dependency, lexer only:
  ACKNOWLEDGEMENTS.md entry in C1's commit.
- Elm's `Html` with `onClick` messages: the model for "events are messages,
  the DOM holds only transient state". Evaluated only.
- beebox's Markdown (`beebox/src/shared/markdoc-config/parse/core.ts`,
  Markdoc on markdown-it): not reusable; canvas-loop pages and exhibits do
  not load beebox code, and its HTML allow-list is a box policy.

## Ontology

- **HTML node**: what `v.popup` or `v.buttons` returns: a
  `DrawingNode` (an empty `at` node) whose spec sits in the recorder's side
  map, as a paper scope's does. Collected and removed at resolve. Not
  drawn, not hit-tested, refused in a picture body and in mask artwork.
- **key**: a string unique among the frame's HTML nodes and button items;
  the DOM element for it is kept across frames while the key returns. It is
  NOT the drawing `name` (`Style.name`), which the hit scene uses.
- **anchor**: the node's point (`{ x, y }`) in the coordinates where it is
  returned; `at` scopes move it; resolve maps it to canvas px. An anchor
  outside the canvas hides the node.
- **popup**: Markdown placed on a `side` of its anchor, flipped or shifted
  to fit the stage.
- **button group**: plain-text buttons in a row or column, one `corner` of
  the group on the anchor.
- **button item**: `{ key, label, pressed?, disabled? }`; `pressed`
  becomes `aria-pressed` (a toggle).
- **`html` message** (`HtmlMsg`): `{ type: "html"; event: "press" | "link"
  | "close"; key: string }`, with `msg: string` on `link`.
- **`#msg:` link**: a Markdown link token whose href starts `#msg:`;
  following it sends `event: "link"` with `msg` the rest of the href.
- **token inventory**: the sanitized list of a node's links, images and
  text, from the one lexer pass; the DOM builder, the transcript and the
  replay check all read it.
- **layer**: the browser element over the canvas holding the HTML nodes'
  elements; one per figure, made by `attachSketch`.
- **placement**: the pure function from anchor, side, node size and stage
  size, all in CSS pixels, to a rectangle.

## Tracks / scope

### A. Calls and resolve-time collection

- **What:** two `View` calls returning HTML nodes, and their collection
  during resolve into `FrameRecord.html`.
- **Why:** a camera (`v.at`) must move a popup with its anchor
  (`src/examples/pan-zoom-tea.ts:95`, the map under `v.at({ translate,
  scale })`); a side-effect call like `v.control` cannot see the scope
  (`tea.ts:353`).
- **Direction:**
  ```ts
  popup(key: string, anchor: { x: number; y: number }, markdown: string, options?: {
    side?: "top" | "bottom" | "left" | "right";   // default "top"
    maxWidth?: number;                             // logical px, default 280
    close?: boolean;                               // a close button; Esc in the card closes
  }): DrawingNode;
  buttons(key: string, anchor: { x: number; y: number; corner?: KeysCorner; direction?: "row" | "column" },
    items: readonly { key: string; label: string; pressed?: boolean; disabled?: boolean }[]): DrawingNode;
  ```
  Each returns an empty `at` node with the spec in a side map (the paper
  pattern, `resolve.ts:113-118`). The resolver, on meeting one, maps the
  anchor through `ctx.matrix`, appends `{ spec, anchor }` to the frame's
  HTML list, and drops the node from the scene. It refuses, from the real
  returned occurrence: `ctx.picture !== undefined` (a node made outside a
  body and returned inside one is caught too), `ctx.inMask`, the same node
  returned twice, a duplicate key (nodes and items together), and more than
  64 elements (nodes plus items) or 64 KB of Markdown in a frame. An `at`
  scale moves a node but does not resize it (D2).
- **Vocabulary lock-ins:** `v.popup`, `v.buttons`; `key`;
  `FrameRecord.html`.
- **Depends on:** the paper side map consumed in `resolve` (`resolve.ts:113-118`),
  `ctx.picture` and `inMask` in `ResolveContext` (`resolve.ts:29-36`), read.
- **First chunk:** the calls and collection, with `test/scene/` tests: a
  popup under `v.at({ translate: [10, 0], scale: 2 })` at (5, 5) collects
  at (20, 10); a duplicate key throws; a popup made outside a picture and
  returned in its body throws; the same node returned twice throws.

### B. The `html` message, events line, both runtimes, migration

- **What:** `HtmlMsg` in `Msg`; the events line; dispatch in both runtimes;
  verdicts and transcript lines; the migration.
- **Direction:**
  ```ts
  export type HtmlMsg =
    | { type: "html"; event: "press"; key: string }
    | { type: "html"; event: "link"; key: string; msg: string }
    | { type: "html"; event: "close"; key: string };
  ```
  The events line is the message plus `frame`:
  `{ "frame": 40, "type": "html", "event": "link", "key": "card-library", "msg": "park" }`.
  No line-name translation. Shape is checked before frame 0. **Replay
  takes the recorded action as authoritative:** the browser checks an
  action against the element the person activated (displayed, visible, not
  disabled) when it happens, so a recorded line is folded in file order
  without a fatal check. Headless, a line whose key, link or close button
  the last drawn frame lacked prints an informational transcript line
  naming what that frame had (an authored script's likely mistake; not a
  `warn:` line, which `examples:check` fails on,
  `src/headless/examples-check.ts:46`), and the line is still folded. An
  action `update` does not handle still reads `(unhandled)` and fails
  `examples:check`.
  This covers a paused browser recording in which an open and a follow
  share one frame number. `Runtime.html(ev)` pushes the intent
  (`engine.ts:208-210` pattern). Transcript: `html link card-library
  "park" → open-park`. External links are not messages and are not
  recorded: following one changes nothing in the model.
- **Migration:** a switch with a `default:` keeps working (it gets
  `(unhandled)` verdicts only if a line reaches it). An exhaustive
  `switch (msg.type)` in an `update` annotated to return the model fails
  with TS2366 (run 2026-11-27: `tsc --strict --noImplicitReturns` on a
  probe in `scratch/html-probe/`); an unannotated `update` fails the
  contract check (`src/headless/sketch-types.ts:140`) because its return
  includes `undefined`. canvas-loop lint also fails it
  (`src/eslint/plugin.ts:232`, `considerDefaultExhaustiveForUnions:
  false`). `checkSketchTypes` appends a hint naming the migration note to
  both diagnostics when the `update` function's own `switch (msg.type)` has
  no `"html"` case (scoped to that function, not the file: another switch
  may name `"html"`). B1 runs three box-check fixtures through the box
  check and card notice: an annotated exhaustive `update` (TS2366, outdated
  notice), an unannotated one (contract error, outdated notice), and one
  ending in `default: return model;` (no error, no notice). Box: the
  outdated notice matches `was removed:` (`figure-sketch-check.ts:50`); the
  hint uses that form, `Msg without "html" was removed: add case "html"
  (canvas-loop-msg-categories.md)`, or B1 extends the matcher; B1 picks
  after checking both against the box check and notice path. Migrated in
  this change: the 22 sites (an arm `case "html": return model;` placed
  with the kinds each file ignores; `pan-zoom` reads `msg.scale` in its
  pinch arm, so its html arm stands alone), the migration note, the box
  starter. Not migrated: box figures and scratch sketches.
- **Vocabulary lock-ins:** `type: "html"`, `event`, `key`, `msg`.
- **Depends on:** `TeaScriptEvent` (`tea-events.ts:8-16`), the trigger
  intent path (`engine.ts:208-210`, `309-323`), the lint options, all read;
  the box notice matcher (`figure-sketch-check.ts:50`), from the review,
  confirmed by B1 before the hint text is fixed.
- **First chunk (B1):** after A: the type, the parser, headless dispatch
  with the warning, the hint, and the 22-site migration in one commit. Test:
  a paused browser export with an open and a follow at frame 0 replays
  headless to the park open.

### C. Markdown

- **What:** one lexer pass with `marked`'s `Lexer` (no `marked` renderer,
  no `innerHTML`) into a sanitized token inventory, and a DOM builder.
- **Direction:** allow-list: paragraph, heading (shown `h3`–`h6`), strong,
  em, del, codespan, code, list and item (task boxes disabled), blockquote,
  table, link, image, br, hr, text, escape. Anything else, raw `html`
  included, is text. DOM built with `createElement` and `textContent`
  only. Links: `https:` and `http:` become `<a target="_blank"
  rel="noopener noreferrer">`; an href starting `#msg:` becomes a link that
  sends `link` with the rest as `msg`; any other scheme is text, with a
  headless warning. Note: `[park](#msg: park)` lexes as plain text (no
  link) and `[park](<#msg: park>)` as a link with `msg: " park"`. Headless
  warns on both: on a text token that contains `#msg:` ("a `#msg:` that is
  not a link"), and on a `#msg:` href with surrounding spaces. Tests: the
  first spelling renders as plain text with the warning; the second sends
  `msg: " park"` with the warning. Images:
  `![alt](name)` only for a name in the sketch's `images` export, shown
  from an object URL of its bytes, revoked with its element; anything else
  is its alt text, with a headless warning. Box builds load the builder
  with a dynamic import on the first frame with a popup; single-file
  pages include it (D10).
- **Why native:** sketches cannot import npm packages
  (`src/core/helper-modules.ts` lists what they may import; the parser is
  not added there).
- **First chunk (C1):** add `marked` (edit `package.json`, `pnpm install
  --lockfile-only`, check the lockfile diff, `pnpm install`); the inventory
  and builder with fake-DOM tests: raw HTML becomes text; `javascript:`
  becomes text; `#msg:park` calls the link handler; an undeclared image
  becomes alt text. Measure the minified increment in a box build and in a
  `cli page` of the pendulum.

### D. Browser layer

- **What:** a layer over the canvas, made in `attachSketch`, keeping one
  element per key, placing it, and turning DOM events into `html` intents.
- **Direction:** `Drawn` gains `html`. The layer syncs from the record
  that is presented, not the one just recorded: `onPlace` runs at record
  time (`engine.ts:386-393`), while the surface's GPU work is queued and can
  coalesce frames (`src/browser/scene/surface.ts:238`), so a popup synced
  at record time could move ahead of the map under it during a pan. The
  surface reports the presented record's HTML (`onHtml`), on recovery too.
  `attachSketch` creates the layer
  with `canvas.after(layer)` and places it as the keys overlay does. The
  root has `pointer-events: none`; node elements `auto`. Sync per drawn
  frame: create new keys, update changed specs, remove keys that did not
  return.
  - **Units:** placement runs in CSS pixels. The anchor converts from
    logical px by the shown scale (`shownScale`, `canvas-dom.ts:89-95`);
    `maxWidth` converts the same way, then is capped by the stage width;
    the card's max height is the stage height, scrolling inside. Size comes
    from a `ResizeObserver`; placement runs again on each drawn frame and
    on a stage resize, paused or not. `shownScale` gives logical pixels
    per CSS pixel, so the conversion divides by it. The browser case that
    fixes the units: a 480-px-wide canvas shown 240 CSS px wide, anchor
    x = 160 logical (80 CSS), card 150 CSS wide, side left: 80 px on the
    left does not fit, 160 on the right does, so it flips right (comparing
    160 logical with 150 would wrongly keep it left).
  - **Focus and keys:** a press on a button does not take focus from the
    canvas (`pointerdown` `preventDefault` on buttons only). When focus
    moves from the canvas into the layer (Tab to a link, a click on card
    text), held sketch keys are released (`releaseHeld`) but engagement
    stays; focus leaving the layer for the page counts as a blur. Enter and
    Space activate the focused control natively, once. Esc inside a popup
    sends `close` and returns focus to the canvas; if the focused element
    disappears, focus returns to the canvas. A canvas with no tab stop (a
    figure that declares no keys and no wheel, `engage.ts:107-120` for
    pinch-only) cannot take focus: focus goes to the next node in the
    layer, else to the figure's container, which gets `tabindex="-1"` for
    this. Tab order: the canvas, then
    the layer's nodes in draw order.
  - **Wheel:** the layer root gets the figure's wheel listener, including a
    pinch-only figure's. Ctrl-wheel is classified first and always goes to
    a figure that takes pinch; a plain wheel over a card that can scroll in
    that direction scrolls the card; otherwise the figure's rule applies.
  - **Lifetime:** when the figure stops or loses its device, the layer
    goes inert (`inert` attribute) and comes back on recovery with the last
    frame's nodes. A late Markdown import applies only if the figure, key
    and spec revision still match. Teardown removes the layer with the
    keys overlay (`mount.ts:199-208`).
  - **Scale (D2):** button groups scale with the display, as `v.control`
    does; popup text does not.
- **Vocabulary lock-ins:** `.cl-html`, `.cl-popup`, `.cl-buttons`, `.cl-button`; `--cl-card-paper`, `--cl-card-ink`,
  `--cl-card-link`, `--cl-card-border`, `--cl-card-shadow`,
  `--cl-card-radius`, `--cl-card-font`, `--cl-button-paper`,
  `--cl-button-ink`, `--cl-button-pressed`.
- **First chunk (D1):** after A, B1, C1: popups and buttons, placement,
  fake-DOM tests (a key's element kept across frames; a removed key removes
  it; a button press records an `html` `press` line; held ArrowRight then
  Tab into a card releases ArrowRight; Ctrl-wheel over a scrollable card
  reaches a pinch figure as a pinch; a stale Markdown import is dropped).

### E. Headless boxes and transcript

- **What:** a labelled box per node above the scene, full-text transcript
  lines, `--outline` boxes.
- **Direction:** the box is placed by D3's function with an estimated size
  (a width from `maxWidth`, a height from the measured
  line count of the plain text at a fixed size), drawn only by the headless
  surface (not behind the recorder's text-measurer guard, which the
  browser also passes, `view.ts:146`). It shows the key and the first line.
  The transcript, per captured frame with nodes: `html popup card-library
  at (318,96) top, estimated 238,12 160×80, visible`, then the inventory:
  every text line, each link with its target, each image, each button with
  `pressed` and `disabled`. `--scene` lists nodes with the same inventory.
  A pointer line is never refused for landing under a box (a canvas press
  that releases over a card is real); an authored `mousedown` inside a box
  prints a warning that the browser would give it to the card.
- **Depends on:** `FrameRecorder.recordBlock` and `recordInput`
  (`src/headless/recorder/frame-recorder.ts:96`, `:117`), read.
- **First chunk (E1):** boxes and transcript lines for popups. Regression
  test: a canvas `mousedown` on the library, then a `mouseup` inside the
  open card's box, delivers both pointer messages headless (and, in the
  fake DOM, through pointer capture, `canvas-dom.ts:35-58`).

### G. Box

- **Direction:** add the topic to `CANVAS_LOOP_TOPICS`
  (`canvas-loop-doc.ts:25`) and check the installed box-doc name; map
  `--cl-card-*` and `--cl-button-*` to the theme in the
  `.bbx-figure-mount .cl-figure` rule (`figure-controls.css:8`); three
  lines in the figure instructions (`beebox/src/schemas/figure.ts`).
  Activity needs no change: handled `html` events report through
  `figureActivityDetail`'s handled branch; keys and Markdown never reach
  the activity log.

### H. Example

- **What:** `src/examples/map-cards-tea.ts` and its events file: a small
  pannable town (wheel and pinch as in `pan-zoom`), four named places, each
  opening a Markdown card with an external link, a `#msg:` link to a
  neighbour and a close button; `+`, `−`, `Reset` buttons in a corner. The
  events file clicks a place, follows a `#msg:` link, presses `+`, closes
  the card, and ends in a snapshot. In `registry.ts`; `examples:check`
  must pass.
- **Assertions:** `examples:check` compares two headless runs to each
  other, so it cannot catch a wrong card. A test reads the example's
  transcript and checks: after the follow, `card-park` is listed and
  `card-library` is not; the zoom readout changes after `+`; after the
  close, no popup is listed.

## Could this be simpler?

The smallest fix (popups only, no flip, no buttons, a grey box headless,
built in `mountSketch`) is about 1,300 lines. It fails on: the overlay
buttons the boxholder named ("the popups or buttons"); a card near the edge
of a small figure, which runs off it (the phone situation); the agent's
check, which would show no card text, so wrong hours are found only in a
browser (audit norm "verify by frames, not logs" is served by the
transcript's full text here); and the React figure and playground, which
would not show cards.

The first delivery above already drops what the review found unearned:
headless Markdown typesetting, a fatal pointer check, and moving
`v.control`; the boxholder's D1 drops panels. A further cut, about 2,500:
drop button groups' `pressed` toggles and Markdown tables. Keep G: the box
theme mapping is part of the brief.

## Subplans

None: no sub-question needs its own research step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Duplicate key, node in a picture body or mask, node returned twice | planned (A) | throw `SketchUsageError` at resolve | clear |
| A script line names a key the last frame lacked | planned (B) | informational line naming the frame's keys; line still folded | clear |
| Paused recording: open and follow share a frame | planned (B) | replay folds in file order | clear |
| Unhandled `html` (box figure with `default`) | planned (B) | `(unhandled)` verdict | clear in transcript |
| Unmigrated exhaustive switch | planned (B) | TS2366 or contract error plus the hint; box notice | clear |
| Raw HTML, a bad scheme, `#msg:` with a space | planned (C) | text; headless warning | clear headless, quiet in a page |
| The Markdown module fails to load (box build) | planned (D) | the card shows its Markdown as plain text; one console line | clear in console |
| A late Markdown import after the card closed or changed | planned (D) | dropped by revision check | none needed |
| The figure stops with a card open | planned (D) | layer inert | clear |
| Held key while focus moves into a card | planned (D) | `releaseHeld` | clear |
| Headless box size differs from the browser's | none | transcript says "estimated"; size never reaches the model | accepted risk: replays stay identical because no size is recorded |
| Hundreds of cards built from data | planned (A) | the 64-element and 64 KB caps throw | clear |

## Agent-flow / user-flow edge cases

**Walk, the way in** (headless, `cli run` of the example):

1. `draw` returns `v.at(camera, [..., v.popup("card-library", …)])`;
   `RecordingView` makes an empty `at` node with the spec in its side map.
2. `record` resolves the tree (`view.ts:139-141`); the resolver meets the
   node, maps its anchor by `ctx.matrix` (`resolve.ts:198-199`), appends it
   to `FrameRecord.html`, and leaves it out of the scene.
3. The headless surface draws the labelled box above the scene (beside the
   stand-ins at `headless/scene/surface.ts:181`); the transcript lists the
   inventory.
4. Frame 60's line `{ "type": "html", "event": "link", "key":
   "card-library", "msg": "park" }` is folded through `update`; the
   verdict reads `→ open-park`.

**The way out:** `update` clears `open`; the next frame returns no popup;
`FrameRecord.html` is empty; the browser removes the element (and revokes
its image URLs); headless draws no box. Teardown removes the layer.

- **Wrong call** (a sketch wants a fixed legend or title in the figure):
  there is no panel call; the docs topic points such chrome at the host
  page or box wrapper and the page handle. ADDRESSED: D1.
- **Stale ref** (a script names a card closed a frame earlier): ADDRESSED:
  B's informational line.
- **Two agents on one card:** not applicable; figures write no cards.
- **Hand-edit drift** (`[park](#msg: park)`): lexes as plain text, so no
  link and no message; headless warns on text containing `#msg:`. The
  angle-bracket spelling links with a leading space in `msg`, and warns.
  ADDRESSED in C.
- **Fabricated value:** a `#msg:` the sketch does not handle shows as
  `(unhandled)`. ADDRESSED.
- **Validation error UX:** errors and warnings name the key and what the
  frame had. ADDRESSED.
- **Partial migration:** the union change and migration land in one commit
  (B1). ADDRESSED.
- **Stored state that never clears:** layer elements live while their keys
  return; the Markdown module stays loaded for the page; image URLs are
  revoked with their element. ADDRESSED.

## NOT in scope

- An HTML wrapper around figures (title, key, legend, controls). The
  boxholder: "inside boxes we should allow for an HTML wrapper, but it'll
  be box-specific", and later "it will probably be a generic aspect of
  figure"; to be discussed separately. The page handle
  (`beebox/docs/implemented-plans/canvas-loop-page-handle.md`: `setParam` and
  `trigger` on the figure) is the seam such a wrapper would use.
- In-figure panels (`v.panel`): dropped by D1; such chrome belongs to the
  host or the wrapper above.
- `v.control` on the layer: moving it would change who owns a controlled
  React figure's param edit (`view.tsx:274`; `mountSketch` writes to the
  runtime, `mount.ts:294-298`). The gap (no inputs in the playground and
  React figure) is listed for the boxholder; HTML nodes and `v.control`
  inputs coexist, the layer above the inputs.
- Headless Markdown typesetting: `TextRun` is one line with one fill; the
  transcript carries the text instead.
- Fullscreen from the sketch: `issues/features/2026-11-24-box-fullscreen-container.md`.
- Text inputs and selects that are not params; a toggle is a button with
  `pressed`.
- Reporting a node's measured size to `update`.
- Touch beyond what the browser gives buttons and links.
- HTML under the canvas.
- `https:` images in Markdown (D6).

## Open design questions

- **D1. Vocabulary. Decided (boxholder, 2026-11-27):** `v.popup` and
  `v.buttons` only, Markdown inside popups, no nesting, no handlers; no
  `v.panel`, because chrome around a figure belongs to the host.
- **D2. Scale.** A node moves with `at` but is not resized by it; popup
  text keeps the page's size; button groups scale with the display. Lean:
  as written.
- **D3. Placement.** One pure function in CSS pixels with the size from a
  `ResizeObserver`, over CSS anchor positioning. Why: one path, unit-tested
  on the browser case above, no Safari try-order difference; headless uses
  the same function with an estimated size, which is an estimate, not
  parity. Alternative: CSS anchor positioning with a JS fallback (the
  brief's suggestion), which is two paths.
- **D4. Markdown parser.** `marked`'s lexer, pinned, with canvas-loop's
  builder. Alternative: a hand-written parser for a smaller subset.
- **D5. Esc.** Esc inside a popup closes it. Esc on an engaged canvas with
  a closable popup open: lean, it leaves engagement as today.
- **D6. Images in Markdown.** Lean: declared images only.
- **D7. `v.control`.** Lean: leave it in `mountSketch` now; a later plan
  decides whether it becomes a node that moves with `at` and how a
  controlled React figure owns its edits.
- **D8. Purity.** Lean: a convention: anything meaningful lives in the
  model; scroll, focus, selection and hover stay in the DOM.
- **D9. Replay authority.** Lean: the recorded action is authoritative and
  a stale key only prints an informational line. Human decision required if strict reconstruction
  is wanted: that needs presentation boundaries (which draw the person saw)
  in the events format.
- **D10. Single-file pages.** `cli page`, the playground and exhibits are
  single files with no outside requests, so they carry the Markdown code
  whether or not a card opens (about 16 KB gzipped for `marked` alone).
  Lean: keep them single files; only box builds load it on first use.
  Human decision required if dev pages must stay small too: that needs a
  second file next to each page.

## Knowledge audits

New agent-facing concept: the HTML calls and the `html` message. Add a
`knows_directly` entry to `beebox/src/dev/knowledge-audits.yaml` ("a box
figure that shows a clickable card per place uses `v.popup` and handles
`html` messages, not text drawn on the canvas"), run before landing with
`pnpm knowledge-audit run --box ~/src/boxes/test1 --filter <id>`.

## What will hold this after it ships

- Placement: a pure-function unit test (sides, flip, shift, the 240-CSS-px
  case, a stage too small).
- Markdown safety: fake-DOM tests of the builder.
- Collection: `test/scene/` tests under `at`, in a body, returned twice.
- Recording and replay: a fake-DOM press test; the paused-export replay
  test; the example's transcript assertions; `examples:check`.
- Focus: the held-key test. No new test tier.

## Implementation order

1. A. Run `pnpm --dir beebox layout-check --explain canvas-loop/src/scene/recorder`
   with a stub `html.ts` first.
2. B1.
3. C1 (with the ACKNOWLEDGEMENTS.md entry).
4. D1, under `src/browser/html/`; run `layout-check --explain
   canvas-loop/src/browser` with stubs.
5. E1.
6. H, then G, then the facts file, the `start.md` index line (moving one
   core fact to `index` to stay under 15,000), produced docs, README,
   CHANGELOG, `pnpm doc-check`.

## Rollout shape

Tests first per track, as listed. No data migration: box figures meet the
type error and the hint at their next check. Rebuild `dev/` pages that
bundle canvas-loop (`build:playground`, `build:dev-demo`). The map in the
gitignored scratch folder migrates after merge, replacing its page-script
card and button hacks with `v.popup` and `v.buttons`, and its camera
param hack with the page handle.

## Review record

Cross-model plan review, round 1 (codex gpt-6.2-astra, 2026-11-27). Adopted:

- Collect HTML nodes at resolve with the paper side-map pattern instead of
  a new `SceneNode` kind (the grouped-arm claim for 21 `case "debug"` sites
  was wrong: the debug gather and outline read debug fields). This also
  catches a node returned inside a body or mask, or twice.
- Replay treats the recorded action as authoritative; the previous-frame
  check is a warning (a paused recording can hold two dependent actions in
  one frame). D9 records the stricter alternative.
- No veto on pointer lines under a box (a captured release over a card is
  real); a warning for authored presses.
- Headless typesetting cut; the transcript carries full text, links and
  button states.
- Single-file pages carry the parser; D10.
- `#msg: park` is plain text in the pinned lexer; hand-edit case rewritten.
- Placement units, resize, held-key release, Ctrl-wheel order, pinch-only
  route, stopped-figure inertness and late-import checks added to D.
- `v.control` on the layer deferred (controlled React edits).
- 22 `case "pinch"` sites, not 21; `pan-zoom`'s pinch arm reads
  `msg.scale`.
- Box: `CANVAS_LOOP_TOPICS`, the theme rule, activity unchanged, the
  notice matcher.
- Element cap counts button items; the example gets transcript assertions.
- Citations: stand-ins composite at `headless/scene/surface.ts:181`; the
  "popup" search claim corrected.

Round 2 (codex gpt-6.2-sol): round 1 findings 1, 2, 5, 9, 10 and 12
resolved; 3, 4, 6, 7, 8 and 11 partly, now completed: the captured-release
regression test (E1), a focus fallback for a canvas with no tab stop and a
Ctrl-wheel test (D), the hint scoped to `update` and three box fixtures
(B1), a units fixture that catches mixed units (D), and both `#msg:`
misspellings tested (C). D10 stays a human decision. Fresh: the layer
syncs from the presented record, not the recorded one (D); the stale-key
line is informational, so `examples:check` does not fail on a valid
paused export (B).

Not adopted: none rejected outright. The review's preference for CSS anchor
positioning is kept as D3's alternative for the boxholder.

Boxholder revision (2026-11-27): D1 decided, popups and buttons only;
`v.panel` removed from the API, tracks, tests and estimate (about 120
lines); Markdown tables kept inside popups (about 40 lines). The HTML
wrapper around figures is out of scope, with the page handle as its seam.
D2 to D10 were open then. No cross-model round: removing a call changes no
remaining mechanism.

Boxholder approval (2026-11-27): the plan approved at its BIG CHANGE size;
Markdown kept ("go ahead with markdown, inventing a structure is dumb");
the leans of D2 to D10 accepted as written.

Implementation review (codex gpt-6.2-astra, 2026-11-28), adopted: web
links parsed with `URL` and checked by exact scheme (a case-folding
pattern let `httpſ:` through); warnings quote popup source as code spans
and transcript blocks use a fence longer than any backtick run; the layer
stacks above `v.control` inputs and below the lost-device notice; the hint
skips an `update` with `default:` and looks for a `case "html"` rather than
any `"html"`; focus after a card closes goes to the canvas, else the first
layer control, else the figure's container; elements follow draw order;
the anchor's vertical axis uses the vertical display scale; each popup is
observed for size changes; the popup's minimum width no longer exceeds its
cap; a frame with no HTML costs nothing. Deferred, a known gap against
track E: a headless warning for an authored `mousedown` inside an
estimated card box (the boxes are computed only for captured frames).
