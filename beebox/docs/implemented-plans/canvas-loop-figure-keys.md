---
title: "canvas-loop figure keys: declared keys, visible engagement"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/closed/features/2026-11-24-figure-key-engagement.md
  - ../../../issues/features/2026-11-24-figure-keys-other-figure-types.md
---
# canvas-loop figure keys: declared keys, visible engagement

A canvas-loop sketch declares the keys it uses and a short hint. The figure
shows one of three key states: no keys, wants keys, engaged. Keys reach the
sketch, and are kept from the page, only while it is engaged. Today DOM focus
decides this, and nothing shows it. Other figure types (p5, three, d3) are
deferred to a separate issue.

**Issues addressed:** `issues/features/2026-11-24-figure-key-engagement.md`
(the direction, with the boxholder's words). Deferred work for other figure
types: `issues/features/2026-11-24-figure-keys-other-figure-types.md`.
Searched `issues/` for "focus", "keydown", "keyboard" and "scroll": no other
related item. `issues/features/2026-11-24-box-fullscreen-container.md` is
adjacent: a later box-level container can take over this state (see NOT in
scope).

## Design

### Situations

- When I open an exhibit or live page whose main content is a game, I want to
  hold space at once and have the saucer rise, so I can play without first
  learning that I must click the canvas.
- When I read a courseware lesson card with an orbit figure that uses the
  arrow keys, I want space and the arrows to scroll the lesson until I choose
  to use the figure, so I can read past it without it taking my keys.
- When a figure wants keys and I have not engaged it, I want to see that it
  does and what the keys do, so I know there is more to it than clicking.
- When I have engaged a figure, I want to see plainly that my keys go to it,
  and to leave with Esc, Tab or a click elsewhere.
- When I use a typing-tutor figure that takes every key, I want it to say so
  while engaged and to let me out with Esc, so I am never trapped.
- When a figure uses no keys (most figures), I want nothing to change: no
  ring, no chip, no tab stop that does nothing.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| A figure that is the whole page (live page, exhibit) | act: engaged from load while on screen | the figure | background: ring and chip |
| A figure in a card or a doc page | show: the "wants keys" state; act only on press, tap or Tab | the figure, in its card | waits to be found |
| Engaged | show: solid ring, bright chip | the figure | background |
| All keys, engaged | show: a stronger ring and "Esc to leave" | the figure | background, stronger |
| No keys | quiet | none | none |

The moment is the press: before it, the page owns its keys. The whole-page
case engages at load because the figure is what the page is for (agreed in
the discussion, recorded in the originating issue).

### Spirit

- **Serves:** "see the gears". Where keys go is shown on the figure.
- **Risks:** "feel like a place", through chrome on every figure. Guard: a
  figure with no keys shows nothing; the chip is one line under the canvas,
  never over it.

### Trust

Shows only; acts on no data. Engaging is the person's own press, tap or Tab;
whole-page engagement is a host choice (`cli page`, the playground), not
available to box cards. Esc, Tab, a click elsewhere, scrolling away and a
figure failure always disengage.

### When it goes wrong or does nothing

- **A sketch reads keys but declares none:** in a page its keys never arrive
  and it shows no key state. `cli run` and `bbx figure run` warn when an
  events file sends a key the sketch does not declare: "keydown ArrowUp: the
  sketch declares no keys, so in a page this key would not reach it". The
  replay still delivers the key.
- **A declared key the sketch ignores:** it is still kept from the page while
  engaged. The hint is the sketch author's, visible and fixable.
- **Engaged and scrolled away:** it disengages; each held key gets its
  `keyup`, so the sketch does not stay "held".
- **The figure fails** (a frame throws, the device is lost): it disengages
  and shows no key state until it runs again; it does not take focus back by
  itself.

### Walkthrough

The cavern exhibit, built with `cli page`:

1. The page loads; `livePage` mounts the figure with `engage: "page"`.
2. The sketch exports `keys = { use: [" ", "ArrowUp", "w"], hint: "Hold Space
   or ↑ to fly" }`; `coerceModule` validates it.
3. The figure starts. After its first frame and its first visibility report,
   it is in view, so the controller focuses the canvas without scrolling: a
   solid ring, and the chip under it reads "⌨ Hold Space or ↑ to fly".
4. The person holds space. The canvas `keydown` handler sees a declared key,
   calls `preventDefault` on it and on each auto-repeat, and sends one
   `keydown " "` to the runtime, recording the physical key (`code`). The
   page does not scroll.
5. The person wheel-scrolls to the stills. When too little of the canvas is
   visible, the controller blurs it: a `keyup " "` is sent for the held key,
   the ring becomes the dashed "wants keys" style, the chip dims. Space now
   scrolls the page.
6. The person scrolls back and clicks the game: focused, engaged.

## Smallest fix and budget

**Smallest fix:** `preventDefault` on the scroll keys while the canvas has
DOM focus, including auto-repeats. It is written and uncommitted
(`canvas-loop/src/browser/canvas-dom.ts:14-15,67-69`, one test in
`test/browser/mount.test.ts`, a sentence in `facts/embed-html.yaml` and
`docs/embed-html.md`). It fixes the page-down during play only after the
person clicks the canvas. It leaves the state invisible, and takes space
from every focused figure, including those that use no keys. This plan
**reverts it**; track B keeps its repeat lesson (prevent before the repeat
check).

**Chosen design:** tracks A–E below.

| | Source | Tests | Docs (authored) |
|---|---|---|---|
| A. `keys` export: type, validation, module threading, replay warning | 90 | 100 | |
| B. engagement controller (pure reducer + canvas wiring) | 200 | 220 | |
| C. chip, CSS states and variables; hosts | 100 | 60 | |
| D. migration: examples, test sketch | 10 | 10 | |
| E. box: wrapper, theme mapping, chat scroll tracker, instructions | 40 | 40 | |
| Docs: facts base and produced docs | | | 150 |
| **Total** | **440** | **430** | **150** |

About 1,020 changed lines, generated output aside. Not a BIG CHANGE.

Uses of the changed signatures (`grep -rn "<name>(" canvas-loop/src
beebox/src workstreams-app/src`, built `dist/` excluded): `wireInput` has one
in-tree caller, `mount.ts:157`, and is a package export (re-exported at
`mount.ts:29`); `attachSketch` has 4 callers (`mount.ts`,
`react/SketchFigure/figure/view.tsx:31`, `app/playground.ts:145`,
`site-background.ts:59`). Box: `FigureMount.tsx:79-83` loads the library;
`lib/figure-canvas-loop.ts:113` wraps `mountSketch` and passes other options
through.

## Stated preferences this plan trades against

- Boxholder, 2026-11-24: "I hate opaque and fragile keyboard focus issues."
  Focus stays the browser mechanism, but its state is shown, has a fixed set
  of ways in and out, and only exists for figures that want keys.
- Boxholder: "Some of course also belong to the site, like space means
  pagedown." Site keys are kept from the page only while engaged.
- Boxholder: "if there's nothing that uses a keyboard, 'focus' shouldn't mean
  anything" and "'wants keys but is unfocused' probably has to be a visible
  state". Three states, the middle one visible.
- Boxholder: "I'm assuming 'Space up to fly' is a string the interactive
  specifies". `hint` is written by the sketch.
- Boxholder: "defer all that and just do it for these figures, with roughly
  automatic (but overridable) visual patterns". canvas-loop only; CSS
  variables and classes for overrides.
- Boxholder: "It usually doesn't make sense to have the interactive scrolled
  offscreen at all when the keyboard is focused!" Engaged implies on screen.
- Principle 3 (validate at boundaries): `coerceModule` validates `keys`.
- Principle 13 (a control shows the state the system is in): the ring and
  chip are set from the controller's state, which follows actual focus.
- Principle 8 (one way): the documented page-listener forwarding
  (`facts/embed-html.yaml:94-101`) is retired in favour of `engage: "page"`.
- Memory, "Courseware has no live audience": the courseware box's key-reading
  figures are migrated by hand, without a transition period.

## What already exists

- **Key input today:** `wireInput` (`canvas-loop/src/browser/canvas-dom.ts:25`)
  listens for `keydown`/`keyup` on the canvas, drops repeats, and focuses the
  canvas on pointerdown (`:43`, `canvas.focus({ preventScroll: true })`).
  `buildShell` makes the canvas `tabIndex = 0` always (`:135`). Rebuild: key
  handling moves to the controller; pointer wiring stays.
- **Runtime key entry:** `Runtime.key` (`src/browser/runtime/engine.ts:232`)
  queues `{ type, key }` with no check. Reuse; it stays the unfiltered
  programmatic entry.
- **Off-screen watching:** `watchVisibility`
  (`src/browser/scene/figure/visibility.ts:25`) uses an IntersectionObserver
  with a 200 px margin to sleep; the margin is wrong for engagement. The
  controller keeps its own observer. Rebuild, small.
- **Failure:** `attachSketch`'s `report` fails the figure (`mount.ts:107`);
  input detaches only in `teardown` (`mount.ts:173`). The live page keeps a
  failed mount on screen (`live-page.ts:57`). Device loss and recovery go
  through `start.ts:175` and `onNotice`. The controller must hear both.
- **Module loading:** `toTeaModule` (`src/headless/tea-load.ts:155`) reads
  `params`, `canvas`, `sound`, `activity`, `images`; `coerceModule`
  (`src/browser/mount.ts`, end) copies them; `PlaygroundModule`
  (`src/browser/sketch-types.ts:9`) types them; the React figure rebuilds the
  module field by field (`react/SketchFigure/figure/view.tsx:112`). Each gets
  `keys`.
- **Events replay:** `parseTeaEvents(raw, decl)`
  (`src/headless/tea-events.ts:263`) and the runners (`cli run`, the examples
  check, `bbx figure run-one.ts:85`) deliver every key event listed. Kept:
  replay is not routing.
- **Figure shell and styles:** `buildShell` (`canvas-dom.ts`, `cl-figure` >
  `cl-stage` > `cl-canvas`); `figure.css:13`
  `.cl-canvas:focus { box-shadow: 0 0 0 2px #2563eb; }`. The playground has
  its own canvas and focus rule (`app/playground.ts:139`, `build.ts:38`); the
  React figure renders its own `cl-canvas` with `tabIndex={0}`
  (`view.tsx:313-319`). Neither calls `buildShell`.
- **Box:** the figure view imports the compiled module namespace
  (`components/FigureView/view.tsx:99`) and hands only its `default` factory
  to `FigureMount` (`view.tsx:128,141`). The documented factory passes a
  module literal (`schemas/figure.ts:127-129`), so a named `keys` export
  alone never reaches the browser. `themes/figure-controls.css` overrides
  `.cl-` classes under `.bbx-figure-mount`; every theme sets
  `--bbx-focus-ring` (`themes/bloom.css:9`, `themes/deck.css:9`). The chat's
  scroll tracker counts space and the arrows on `window` keydown whatever
  their target or `defaultPrevented`
  (`components/chat/everywhere/InteractiveChat/use-capture-anchor.ts:72,84`).
- **Key-reading sketches** (`grep -rn "msg.key" canvas-loop/src
  canvas-loop/test`): `examples/orbit-tea.ts:81` (ArrowUp/ArrowDown),
  `examples/bounce-tea.ts:83` ("r"), `test/gpu/intra-walk-styles/sketch-tea.ts:114,118`
  (arrows). Nine other examples have `case "keydown":` arms that ignore keys.
  In local boxes, 6 `.ts` files in the courseware box read `msg.key`
  (`grep -rl "msg\.key\b" ~/src/boxes`, backups and purged excluded).
- **Box instructions:** `schemas/figure.ts:280` shows an events example with
  `"key": "r"`; `templates/builtins/starters.ts:189` has an ignoring arm.

## Prior art (external)

- WCAG 2.1.2 No Keyboard Trap and 2.1.4 Character Key Shortcuts (a
  single-character shortcut is active only when its component has focus, or
  can be turned off):
  https://www.w3.org/WAI/WCAG21/Understanding/no-keyboard-trap and
  https://www.w3.org/WAI/WCAG21/Understanding/character-key-shortcuts.
  Evaluated-only. Keeping DOM focus as the mechanism satisfies 2.1.4 as
  written; Esc and Tab always leave.
- Embedded web games (itch.io, Scratch players) use a "click to play" or a
  focus overlay. Evaluated-only: the same press-to-engage, plus a visible
  "wants keys" state they lack.
- `KeyboardEvent.key` for the space bar is `" "`, and `key` can differ
  between a keydown and its keyup when a modifier changes, while `code` (the
  physical key) does not
  (https://developer.mozilla.org/en-US/docs/Web/API/UI_Events/Keyboard_event_key_values,
  https://www.w3.org/TR/uievents/#keys-code). Adopted: match on `key`, pair
  releases by `code`.

## Ontology

- **keys declaration** (`KeysDecl`, new, `core/tea.ts`): the sketch's
  `export const keys`: `{ use: readonly string[] | "all"; hint?: string }`.
  Browser routing only; replay does not enforce it. Not a param.
- **declared key**: one entry of `use`, an exact `KeyboardEvent.key` value
  (`"r"` and `"R"` are different keys; declare both to take both). Never
  `"Escape"`, `"Tab"`, `"Control"` or `"Meta"`.
- **hint**: the sketch's text for the chip, at most 48 characters, optional.
- **key state** (new): `"none" | "wants" | "engaged"`, plus `all` as a flag
  on `engaged`. `none` when the module declares no keys, or while the figure
  is not running (failed, device lost, before its first frame). Shown as
  `data-cl-keys` on the canvas.
- **engagement**: the canvas has DOM focus, the figure is running, and it is
  in view. The controller makes focus follow the other two: it blurs the
  canvas when the figure fails or leaves view.
- **engage mode** (new `attachSketch`/`mountSketch` option `engage`):
  `"press"` (default) or `"page"`.
- **key chip** (`.cl-keys-chip`, new): one line under the canvas showing the
  state and hint; the canvas's `aria-describedby` points at it.
- **site keys**: Esc, Tab, and any key pressed with Ctrl or Meta held. Never
  kept from the page.

## Tracks / scope

### A. The `keys` export

- **What:** sketches export `keys`; it is validated and threaded to every
  browser host. Replay warns about undeclared keys.
- **Why:** the controller and the visuals need to know, before the sketch
  runs, whether it wants keys and which.
- **Direction:**
  ```ts
  export const keys: KeysDecl = { use: [" ", "ArrowUp", "w", "W"], hint: "Hold Space or ↑ to fly" };
  export const keys: KeysDecl = { use: "all", hint: "Type the line" };
  ```
  `parseKeysDecl` in `tea-load.ts`: `use` is `"all"` or a non-empty array of
  strings, each one character or a name from a fixed list (`ArrowUp`,
  `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Enter`, `Backspace`, `Delete`,
  `Home`, `End`, `PageUp`, `PageDown`, `Shift`, `Alt`, `F1`–`F12`).
  `"Space"` is an error that says to write `" "`. `"Escape"`, `"Tab"`,
  `"Control"` and `"Meta"` are errors that say the site keeps them. `hint` is
  at most 48 characters. `LoadedTeaModule.keys` and `PlaygroundModule.keys`
  are `KeysDecl | undefined`; `coerceModule` and the React `sketchModule`
  copy it. `attachSketch` validates it again with `parseKeysDecl`, because
  the playground and the React figure reach `attachSketch` without
  `coerceModule` (the playground's module is a cast,
  `sketch-types.ts:36`).
  Replay: `parseTeaEvents` keeps delivering every key event. A pure
  `undeclaredKeyEvents(events, keys)` in `tea-events.ts` returns one warning
  per undeclared key named in the events file. `cli run` prints them;
  `bbx figure run-one` appends them to its `warnings` list, next to
  `undeclaredCardParams` (`run-one.ts:86-89`). The helper is re-exported
  from `@ianbicking/canvas-loop/headless` (`src/exports/headless.ts`), the
  entry `run-one.ts` imports from.
- **Vocabulary lock-ins:** `keys`, `KeysDecl`, `use`, `hint`.
- **Depends on:** `toTeaModule` reads named exports (`tea-load.ts:155-179`,
  read); `coerceModule` copies fields one by one (`mount.ts`, end, read);
  the React module rebuild (`view.tsx:112-124`, read); `run-one.ts` keeps
  its own `warnings` list and prints it (`run-one.ts:86-89,107`, read).
- **First chunk:** `KeysDecl`, `parseKeysDecl` and its tests; nothing reads it
  yet.

### B. The engagement controller

- **What:** `src/browser/keys/state.ts`, a pure reducer for the key state,
  and `src/browser/keys/engage.ts`, `wireKeys(canvas, opts)` that applies it
  to the canvas. (Implementation: the layout check makes helpers used only by
  `mount.ts` one unit, so they live in their own `keys/` directory.)
- **Why:** keys must go where the visible state says, and the state must
  change only on a fixed set of events.
- **Direction:**
  - Reducer: `nextKeyState(state, event) → { state, effects }`. The state
    holds `focused`, `running`, `visible` (the fraction below), `armed`
    (an `"all"` figure that was activated) and the held keys. The shown key
    state is derived once from it, and both the ring and the key claim read
    that one value: `engaged` iff focused, running, visible enough, and (for
    `"all"`) armed. Events: `running`, `stopped` (failure or device loss),
    `focus` (with `byPress`), `blur`, `escape`, `enter`, `visible(fraction)`,
    `pageStart`, `userActed`, `windowBlur`, `hidden`.
    Effects: `focus`, `blur`, `scrollIntoView`, `releaseHeld`, `dropHeld`.
    - `focus` by Tab, or by a press while not visible enough, adds
      `scrollIntoView({ block: "nearest" })`; the state becomes `engaged`
      once the next visibility report says it is in view.
    - An `"all"` figure is armed only by a press or by `enter` while
      focused; Tab focus alone shows `wants` with the cue "Enter to start".
      `escape` disarms it and keeps focus, so Enter re-enters by keyboard
      (the issue's explicit activation for all-keys figures).
    - For other figures, `escape` blurs the canvas.
    - Leaving `engaged` for any reason while the runtime runs sends
      `releaseHeld` (a `keyup` per held key). `windowBlur` and `hidden`
      (the tab is hidden) send `releaseHeld` too and keep focus.
    - `stopped` sends `dropHeld` (forget held keys; the runtime no longer
      takes input), blurs, sets `tabIndex = -1`, and shows `none`.
      `running` after a recovery restores the tab stop and shows `wants`
      without focusing.
    - `pageStart` is one-shot: engage `"page"` fires it after the first
      frame and the first visibility report, and it focuses the canvas with
      `preventScroll` when visible. Any `userActed` (a pointerdown or keydown
      anywhere in the document, or a focus change) before then cancels it.
      Ignored for `"all"` figures.
  - Visibility: one IntersectionObserver on the canvas, root the viewport,
    thresholds every 0.05 from 0 to 1, so it reports while the canvas is
    partly visible. On each report the fraction is
    `intersectionRect.height / min(boundingClientRect.height,
    rootBounds.height)`, so a canvas taller than the window counts as fully
    visible. Below one third, the figure is not visible enough. A canvas
    clipped by a scrolling pane (the chat) is measured by the same
    intersection, which the browser clips by ancestors.
  - Keys: on the canvas, `keydown` is claimed when the key is declared (or
    `"all"`), no Ctrl or Meta is held, and it is not Esc or Tab. A claimed
    keydown gets `preventDefault` before the repeat check, so repeats never
    scroll; the first one goes to `runtime.key` and is recorded by `code`
    with the exact `key` sent. A `keyup` is routed by its `code` from that
    record, whatever the modifiers now; an unmatched keyup is ignored.
    `releaseHeld` sends a `keyup` for every recorded key. The first claimed
    keydown keeps the existing `enableSound()` call. Esc is the reducer's
    `escape`.
  - `canvas.tabIndex` is 0 only when the module declares keys; a figure with
    no keys is not a tab stop. `wireInput` stops handling keys and stops
    focusing the canvas on press when the module declares none (a press on a
    keyed figure focuses it, as today). Its exported signature is unchanged.
  - The figure's own controls (transport, panel) are separate focus targets:
    tabbing to them leaves the canvas, so the state shows `wants`. That is
    accurate and visible.
  - `attachSketch` and `mountSketch` take `engage?: "press" | "page"`.
- **Vocabulary lock-ins:** `engage: "press" | "page"`, `data-cl-keys`.
- **Depends on:** `wireInput` is the built-in canvas key listener
  (`canvas-dom.ts:67-88`, read; `grep -rn 'addEventListener("key'
  canvas-loop/src` also finds `headless/checkpoint/page.ts:91`, the
  checkpoint review page's own listener, left alone); `Runtime.key` queues
  any key (`engine.ts:232-234`, read); failure and device loss surface in
  `attachSketch` (`mount.ts:107,173`, `start.ts:175`, read).
- **First chunk:** the reducer and its table tests, no DOM.

### C. Chip, styles and hosts

- **What:** the chip, the three CSS states and their variables, applied in
  every host that attaches a sketch.
- **Direction:**
  - `wireKeys` builds the chip itself and inserts it after a host-given
    element (`chipAfter`): `mountSketch` passes its stage, the React figure
    its canvas, the playground its canvas wrap. So every host gets the same
    chip without `buildShell`.
  - Chip: one line of two parts, the same height in every state, so states
    never reflow. The hint part (`white-space: nowrap`, ellipsis) shows the
    sketch's hint, or nothing. The cue part never shrinks and says how to
    enter or leave: `wants` "Click to use keys" (an `"all"` figure focused
    by Tab: "Enter to start"); `engaged` "Keys on", or "Esc to leave" for
    `"all"`. Dimmed in `wants`, bright in `engaged`. No timer.
  - `figure.css`: `.cl-canvas[data-cl-keys="wants"]` a 1 px dashed outline
    in `--cl-keys-wants`; `[data-cl-keys="engaged"]` a 2 px solid outline in
    `--cl-keys-ring` with an offset; `[data-cl-keys-all]` uses
    `--cl-keys-ring-all`. Chip colours: `--cl-keys-chip-ink`,
    `--cl-keys-chip-paper`. Outlines do not change the canvas box. The old
    `.cl-canvas:focus` rule and the playground's `.sketch-canvas:focus` rule
    go; the playground canvas gets the `cl-canvas` styles' outline rules.
  - Hosts: `livePage` passes `engage: "page"`; the playground passes
    `engage: "page"` for the sketch it opens with and `"press"` for later
    tab switches (`#select`, `playground.ts:131`, runs for both), stops
    setting `tabIndex`, and its CSS build (`build.ts`) includes the key-state
    rules; the React figure drops its `tabIndex={0}`, threads `keys`, and
    adds it to its attach effect's dependencies; `site-background` takes the
    default (its sketches declare no keys).
  - `wireInput` keeps its exported signature but no longer handles keys.
    No caller outside this package exists (searched); the CHANGELOG entry
    says so.
- **Depends on:** `figure.css:13` holds the figure's only canvas focus rule
  (read); `livePage` mounts with `mountSketch` (`live-page.ts:57`, read);
  the playground and React canvases (`playground.ts:139`, `build.ts:38`,
  `view.tsx:313-319`, read).

### D. Migration

- `examples/orbit-tea.ts` declares `["ArrowUp", "ArrowDown"]`;
  `examples/bounce-tea.ts` declares `["r"]`;
  `test/gpu/intra-walk-styles/sketch-tea.ts` declares `["ArrowLeft",
  "ArrowRight", "a", "d"]` (`dirOfKey`, `:53`).
- The music-box sketches named in the originating issue's evidence were
  gallery experiments; `src/gallery` is gone, and no tracked sketch is one
  (`grep -rl music canvas-loop/src/examples` finds none).
- The cavern scratch game is not tracked; its exhibit is rebuilt after
  landing.
- Courseware box: each of the 6 files that read `msg.key` gets its `keys`
  export **before** this lands. `toTeaModule` ignores exports it does not
  know (`tea-load.ts:155-179`, read), so the export is harmless until then.
  After landing, each is checked in the browser. Only the named export is
  needed (track E).

### E. Box

- **Module threading.** `FigureView/view.tsx` passes the module's `keys`
  export to `FigureMount`, and the `mountSketch` wrapper
  (`lib/figure-canvas-loop.ts`) sets `opts.module.keys` from it. The named
  export is authoritative: a factory literal whose `keys` differs from it is
  an error shown in the figure's place (`figureNotice`). So what `bbx figure
  run` reads is what the browser gets; the documented factory is
  unchanged.
  The wrapper also drops `engage`: a card figure never engages on load.
- **Theme:** `themes/figure-controls.css` sets, under `.bbx-figure-mount
  .cl-figure`, `--cl-keys-ring: var(--bbx-focus-ring)`, `--cl-keys-wants:
  var(--bbx-edge)`, chip ink `var(--bbx-ink-soft)` and paper
  `var(--bbx-paper)`.
- **Chat scroll tracker:** `use-capture-anchor.ts:84` skips a keydown whose
  `defaultPrevented` is set, so space kept by a figure in chat does not count
  as the reader scrolling.
- **Instructions** (`schemas/figure.ts`): one paragraph on `keys` and `hint`
  in the canvas-loop section; the events example (`:280`) notes that `r`
  must be declared.

## Could this be simpler?

The simplest version is the uncommitted fix: keep the scroll keys while the
canvas has focus. It fails the first situation (space before any click still
scrolls), keeps space for figures that use no keys, and shows nothing:
against "opaque and fragile" and principle 13.

A document-wide key listener with its own engagement registry was the first
draft of this plan. Cross-model review showed it recreates hidden state: a
Tab to the figure's own Pause button kept the ring lit while keys stopped
going anywhere. Keeping DOM focus as the mechanism and making it visible is
smaller (no registry, at most one focused element by construction) and
matches WCAG 2.1.4.

What the controller buys over "a focus style plus declared keys": the
whole-page start, blurring when scrolled away or failed, and releasing held
keys. Each is one rule in a pure reducer.

Not built: per-key labels, key remapping, a chip over the canvas, a timed
fade, a box-level container.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A sketch reads keys but exports no `keys` | A2 runner test | replay warning | clear in tools; silent in a page |
| `"Space"` written for `" "`; Esc/Tab/Control/Meta declared | A1 tests | `parseKeysDecl` errors | clear |
| A key released after its modifier changed (Shift+W, release Shift) | B1 reducer/B2 DOM test | keyups paired by `code` | clear |
| Space held, Ctrl pressed, space released | B2 DOM test | keyups routed from the record, not re-claimed | clear |
| Disengaged while a key is held | B1 test | `releaseHeld` | clear: the sketch gets keyup |
| A frame throws while engaged | B2 test: the next space reaches the page | `stopped` → `dropHeld`, blur, no tab stop, state `none` | clear |
| Device lost, then recovered | B1 test | `stopped`, then `running` → `wants`, no refocus | clear |
| Whole-page figure off screen at start | B1 test | `pageStart` focuses only when visible | clear: shows `wants` |
| The person acts before a slow figure starts | B1 test | `userActed` cancels `pageStart` | clear: no focus jump |
| Tab passes an all-keys figure | B1 test | focus without arming; "Enter to start" | clear |
| Window or tab switched with a key held | B1 test | `windowBlur`/`hidden` → `releaseHeld` | clear |
| Factory literal `keys` differs from the named export | E test | error notice | clear |
| A canvas taller than the window | B1 test | fraction over `min(canvas, viewport)` | clear |
| The factory literal lacks `keys` in a box figure | E test | wrapper fills it from the named export | clear |
| Playground or React figure passes an invalid `keys` | A1 test | `attachSketch` validates | clear |
| Space in a chat figure marks the chat as scrolled | E test | tracker skips `defaultPrevented` | clear |
| A figure for a runtime other than canvas-loop | none | unchanged | deferred (other issue) |

> **Critical gap:** a sketch that reads keys without declaring them gets no
> keys in a page and shows no key state. Accepted: the loader cannot see
> what `update` reads; the replay warning catches it whenever the author's
> events file uses a key.

## Agent-flow / user-flow edge cases

Walk: the cavern walkthrough above. Hops: `livePage` (`live-page.ts:57`) →
`mountSketch` → `coerceModule` → `toTeaModule` (`tea-load.ts:155`, `keys`
parsed) → `attachSketch` (`mount.ts:107`) → `wireKeys` (new) → reducer →
canvas `keydown` → `Runtime.key` (`engine.ts:232`) → `update` gets `keydown`.
Box walk: `FigureView/view.tsx:99` imports the module → `FigureMount` →
wrapper fills `module.keys` → `mountSketch` as above, engage `"press"`.

- Wrong field: `"Space"` for `" "` — ADDRESSED (A1 error).
- Stale ref: none; nothing stored.
- Two agents: none; a sketch file.
- Hand-edit drift: a hint over 48 characters — ADDRESSED (A1 error).
- Fabricated free-form value: the hint is the sketch's text, shown as is.
- Validation error UX: each error names the export, the bad value and the
  fix (A1).
- Partial migration: an old figure without `keys` that reads keys stops
  receiving them in a page at landing. ADDRESSED for tracked sketches (D);
  the courseware files are migrated by hand (memory: no live audience).
- Stored state that never clears: engagement is in memory and follows focus.
  It clears on Esc, Tab out, a press elsewhere, too little in view, a
  failure, and teardown. Held keys clear on every disengage. Nothing clears
  it while the canvas keeps focus and stays in view.

## NOT in scope

- Other figure types (p5, three, d3), a card-frontmatter override forcing
  wants-keys or no-keys, and detecting focus inside a figure that cannot
  declare keys: `issues/features/2026-11-24-figure-keys-other-figure-types.md`.
- A box-level figure container owning engagement: the state is in canvas-loop
  now because exhibits and live pages need it outside boxes. The reducer and
  CSS variables are the seam a box container would take over.
- Composed text input (IME, dead keys) for `"all"` figures: `"all"` delivers
  `keydown`/`keyup` key values only. A typing tutor for composed text would
  need a text-input contract.
- Ctrl/Meta combinations for sketches.
- Enforcing declarations in replay: replay is not routing; it warns.

## Open design questions

- **The one-third visibility threshold.** Lean: one third; tune on the
  rebuilt cavern exhibit.

## Knowledge audits

New agent-facing concept: the `keys` export. One `--dev` audit,
`canvas-loop-keys-export`, `knows_directly`: "A sketch steers with the arrow
keys and jumps with space. What must it export so the keys reach it in a
page?" Expected: `keys` with the four arrows and `" "`. Run `pnpm
knowledge-audit run --dev --filter canvas-loop-keys-export` before landing.
`start.md` is at its 15,000-character cap (`wc -c` gives 15,056 bytes): the
`keys` fact is core, so one existing core fact moves to `index` with
evidence in its `why` (PRODUCE.md step 3).

## What will hold this after it ships

- The reducer is pure: a table test of event sequences covers engagement,
  each way out, held keys, failure and recovery, `"all"` and `pageStart`.
  Most risk is here.
- `test/browser/mount.test.ts` with `FakeElement` covers the canvas wiring:
  claimed space prevented on repeat, the Ctrl and Shift release sequences,
  Tab and Cmd combinations passing, a throwing frame releasing keys.
- `parseKeysDecl` and runner-warning unit tests cover track A; a box
  frontend test covers the wrapper filling `keys` and dropping `engage`.
- `FakeElement`'s `focus()` is a no-op (`test/fake-dom.ts:74`), so real focus
  movement is checked in a browser: a `bin/browse` pass on the rebuilt
  cavern exhibit and on a box figure (Tab in, Esc out, scroll away, a click on
  the Pause button). Not a kept test.

## Implementation order

1. A1: `KeysDecl`, `parseKeysDecl`, loader, `coerceModule`, React threading;
   tests.
2. A2: runner warning; migrate orbit, bounce, intra-walk-styles (D).
3. B1: reducer and table tests.
4. B2: `wireKeys`, `wireInput` change, failure hooks, `engage`; revert the
   uncommitted scroll-key change; DOM tests.
5. C: chip, CSS, hosts (`livePage`, playground, React).
6. Docs: facts base (`embed-key-focus` rewritten; a new core `keys-export`
   fact in `input-messages.yaml`; one core fact moved to `index`), produced
   per PRODUCE.md, fidelity pass.
7. E: box wrapper and view threading, theme mapping, chat tracker,
   instructions.
8. Courseware `keys` exports (box repository); rebuild the cavern exhibit;
   browser checks (Tab in, Esc out, scroll away, the Pause button, an
   all-keys figure by Tab and Enter, a figure in chat); knowledge audit.

## Implementation notes

Where the implementation differs from the tracks above:

- The examples check fails, rather than warns, when an example's events file
  sends an undeclared key: an example teaches.
- The core fact moved to make room in `start.md` is `hits-targets` (to
  `topic`, in `input-hits.md`); its `why` records the reason.
- `wireKeys` also ignores a key that confirms IME composition (the preset's
  `ime-safe-enter` rule).
- The knowledge audit is a box audit, `figure-keys-export`, since box agents
  write the figures; it passes on a throwaway box.
- The chat scroll tracker change (`defaultPrevented`) has no kept test: no
  test covers that hook, and the change is one condition.
- Restyled after the boxholder tried it ("the key hints are too far from the
  interactive … the focus indicator is not very good"): the dashed outline,
  ring and chip under the canvas became an overlay (`keys/overlay.ts`):
  corner brackets, dim and short while waiting, bright and longer when
  engaged, and a pill with a keyboard icon in a corner of the canvas
  ("Click to use keys", then the hint and an Esc keycap). A press on the pill
  while waiting engages. `hintCorner` moves the pill off a `v.control` input;
  the inputs stay above the overlay. Nothing sits below the canvas.

## Rollout shape

Tests first per chunk, as listed. No data migration in tracked code. The
courseware files get their `keys` exports by hand before landing. Built pages in
`dev/canvas-loop-pages/` bundle their own canvas-loop and are unaffected until
rebuilt.
