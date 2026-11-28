---
title: "canvas-loop wheel and pinch: declared gestures, engaged wheel"
status: partial
workstream: canvas-brushes
issues: []   # partial: see "Issues addressed"; the originating issue stays open
---
# canvas-loop wheel and pinch: declared gestures, engaged wheel

**Status (2026-11-27):** desktop wheel and ctrl-wheel routing, click-to-engage, the `gestures` export and the grouped `Msg` union are implemented. The touch section (touch-action table, held press, touch pinch, tap-only engagement, "Done") is not built; it waits on a phone check by the boxholder.

**Phone check (2026-11-28),** `dev/touch-pointer-check.html` on an iPhone (iOS 27.2.1, Chrome 158 on WebKit, maxTouchPoints 5):
- `touch-action: none`: 8 gestures, no `pointercancel`, the page never scrolled or zoomed. One-finger drags gave 1 pointer and 9–11 moves; two-finger pinches gave 2 pointers down together and 34–71 moves; touch events saw 2 fingers.
- `pan-x pan-y`: four one-finger drags stayed with script; two were taken by the browser (cancel, page scrolled 66–87 px).
- `pan-x pan-y pinch-zoom` and `pinch-zoom`: every two-finger pinch cancelled both pointers and zoomed the page (×0.46–×2.24).
- `auto`: a drag was cancelled and scrolled the page.

So `none` while engaged delivers clean two-pointer pinches; anything allowing pinch-zoom hands the pinch to the browser. Clipboard copy fails on a plain-http LAN page; the check page also needs a way to send results to the computer. Android not yet checked. Touch work is the next step; not started.

A canvas-loop sketch can declare that it takes the scroll wheel, pinch, or
both. Pinch over such a figure always goes to the sketch. The plain wheel goes
to the sketch only while the figure is engaged, the same state that routes
declared keys today. Otherwise the page scrolls. Wheel and pinch reach
`update` as two new messages, are recorded in events files, and replay
headless. A sketch that declares neither never has wheel or pinch taken from
the page, including the touch pinch that every figure blocks today.

**Revised 2026-11-27 (boxholder):** `Msg` becomes one union grouped by input
category, every input an equal member: `pointer` and `key` (each with a
`phase`), `wheel`, `pinch`, beside `tick`, `param` and `trigger`. A breaking
change, with a migration note an agent follows when a sketch hits the new
type errors; every sketch in this repo migrates in the same change. See
"Message categories (revision)" below; it replaces decision 1 and the parts
of tracks A and B that kept gestures outside `Msg`.

**Issues addressed:** part of
`issues/closed/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md`: its
first gap ("`Msg` ... has no wheel or pinch event") and its first question
(wheel/pinch as `Msg` variants or a built-in camera). The page handle
(`setParam`/`trigger` from page script), the param panel's missing
`aria-label`, fullscreen and outside data stay in that issue, so the
frontmatter lists no issue for the finish skill to close; at landing the issue
is amended to strike the wheel/pinch gap. Related, not changed:
`issues/features/2026-11-24-figure-keys-other-figure-types.md` (other figure
runtimes), `issues/features/2026-11-24-figure-html-layer-around-canvas.md`
(buttons over the canvas). Searched `issues/` for "wheel", "pinch",
"touch-action", "scroll trap", "gesture": the only other hit in canvas-loop or
figure scope is `issues/closed/features/2026-07-20-lightbox-mobile-gestures.md`
(the image lightbox, unrelated).

## Design

### Situations

- When I read a courseware article with a neighbourhood map figure half way
  down, I want my wheel and my thumb to scroll the article past the map, so I
  can read on without the map taking my scroll.
- When I stop at the map and want to look around, I want to click it and then
  scroll to move across it, so I can explore it like a map app, and see that
  my scroll now goes to the map.
- When I am at the map's edge and keep scrolling, I want the map to stay put
  and the page not to jump, so I do not lose my place in either.
- When I pinch on my laptop trackpad over the map, I want the map to zoom, not
  the whole page, so I can look closer at one street.
- When I am on my phone in the article, I want a one-finger swipe over the map
  to scroll the article, and a two-finger pinch on the map to zoom the map,
  without the pinch opening whatever building my first finger touched.
- When the map is the whole page (an exhibit), I want scroll and pinch to work
  on it from the start, without a click first.
- When a figure has nothing to do with scrolling (a pendulum, a chemistry
  balancer), I want no new marks, the wheel to scroll the page over it, and
  my phone's pinch to zoom the page over it.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Scrolling past a figure that takes the wheel | quiet: the page scrolls; the figure shows its "wants" brackets and pill, as a keys figure does | the figure in its page or card | waits to be found |
| After a click or tap on it | act: the wheel goes to the figure; bright brackets, the sketch's hint | the figure | background |
| Pinch over a figure that takes pinch | act: the figure zooms, the page does not | the figure | none beyond the figure's own change |
| Whole-page figure (`cli page`, exhibit) | act: engaged from load while on screen, unless the reader already scrolled | the figure | background |
| A figure that declares no gestures | quiet | none | none |

The moment the wheel moves to the figure is the person's press, the same
moment keys move. Pinch needs no such moment: a reader does not pinch over a
figure that zooms by accident, and the browser's page zoom stays available
everywhere else (and through the browser's zoom keys).

### Spirit

- **Serves:** "see the gears". Where the wheel goes is shown on the figure
  with the same brackets that already show where keys go.
- **Risks:** "feel like a place", through a figure that traps the page.
  Guard: the wheel never goes to a figure that the person has not engaged;
  pinch goes only to a figure that declares it; the ways out (Esc, a click
  elsewhere, scrolling it mostly out of view, a tap on the pill) are the keys
  ones plus one.

### Trust

Shows only; acts on no data. The figure takes the wheel only after the
person's own press, tap or Tab, or by the host's choice: the whole-page
start (`engage: "page"`, never in a box card) or a page script that focuses
the canvas, as for keys. Pinch is taken only over a figure
whose sketch declares it. The rung below is the page default, which every
figure keeps until it declares a gesture.

### When it goes wrong or does nothing

- **The person wheels over a map that is not engaged, expecting it to pan:**
  the page scrolls. The "wants" pill over the figure says "Click to scroll the
  figure" (or "Click to use keys and scroll" when it also takes keys). No
  flash or timer (the keys design has none either).
- **A sketch reads wheel without declaring it:** (revised) it type-checks,
  since `Msg` holds `wheel`; in a page the wheel never reaches it, and an
  events file with a `wheel` line fails the run, naming the export to add.
- **At the map's edge while engaged:** the figure keeps the wheel; the page
  does not move. The sketch decides what the edge does (it clamps).
- **On a phone, a swipe over a wheel figure that is not engaged:** the page
  scrolls; the swipe does not engage the figure and does not select what it
  started on. A tap engages it.
- **Engaged on a phone and the figure fills most of the screen:** a tap on
  the pill ("Done") leaves; so does a tap outside it or scrolling it away.
- **The figure fails** (a frame throws, the device is lost): it disengages,
  stops taking wheel and pinch, and the page gets both back, touch included.

### Walkthrough

An article card with the map figure, in a box, on a laptop:

1. The card page loads the figure module; `FigureView` hands its named
   `gestures` export to `FigureMount` beside `keys`
   (`frontend/src/components/FigureView/view.tsx:144` passes `moduleKeys`
   today). The wrapper sets `module.gestures` and drops `engage`
   (`lib/figure-canvas-loop.ts:146`).
2. The figure runs. It declares `gestures = { use: ["wheel", "pinch"], hint:
   "Scroll to move, pinch to zoom" }`, so the engagement controller runs: dim
   corner brackets and a pill "Click to scroll the figure".
3. The reader wheels down the article. The canvas's `wheel` listener sees no
   Ctrl and an unengaged figure and returns without `preventDefault`: the page
   scrolls past the map.
4. The reader scrolls back and pinches on the trackpad. The browser sends
   `wheel` events with `ctrlKey`. The listener classifies each as a pinch;
   pinch is declared, so it calls `preventDefault` (no page zoom) and queues
   a `pinch` at the pointer with a scale factor. The sketch zooms about that
   point. Engagement does not change.
5. The reader clicks the map: focused, engaged, bright brackets, the hint.
   Plain wheel events are now claimed, converted to logical pixels and
   queued as `wheel` messages, one per DOM event. The sketch pans.
6. At the map's edge the sketch clamps; the listener keeps claiming, so the
   article does not move.
7. The reader presses Esc (or clicks the article text). The canvas blurs; the
   brackets dim; the wheel scrolls the article again.

## Message categories (revision)

Boxholder, 2026-11-27, relayed: "we shouldn't make these ones weird just
because they were added later"; "We can break. We should make a migration,
and mostly the migration will point an agent at this (and only invoke if
there are new canvas-loop errors)"; on later input kinds: "if we add a whole
new type of input I guess some things will need updating, and maybe they
should."

**The union** (`core/tea.ts`), each phase keeping exactly the fields it has
today:

```ts
type Msg =
  | { type: "tick"; frame: number; t: number }
  | ({ type: "pointer"; phase: "down" } & Pointer & Press)
  | ({ type: "pointer"; phase: "up"; cancelled?: true } & Pointer & Press)
  | ({ type: "pointer"; phase: "move" } & Pointer)
  | { type: "pointer"; phase: "leave" }
  | { type: "key"; phase: "down" | "up"; key: string }
  | ({ type: "wheel"; dx: number; dy: number } & GesturePoint)
  | ({ type: "pinch"; scale: number } & GesturePoint)
  | { type: "param"; name: string; value: number | boolean | string }
  | { type: "trigger"; name: string };
```

`GesturePoint` is `x`, `y`, `target`, `targets` (no modifiers, no pointer
type). Named aliases `PointerMsg`, `KeyMsg`, `WheelMsg`, `PinchMsg` are
exported for helpers. `GestureMsg` and `TeaModule`'s third parameter are
dropped.

**What stays:** the declarations. A sketch receives keys only when it
declares `keys`, the wheel and pinch only when it declares `gestures`; the
union lists every category regardless, so an exhaustive switch names
`wheel` and `pinch` (canvas-loop's lint wants each kind named; a box
figure, unlinted, may end in `default: return model;`). Keys follow the
existing rule: the page gates them on `keys`, while replay delivers every
key and warns. `KeyMsg` is two members, one per phase, so
`Extract<Msg, { type: "key"; phase: "down" }>` works. The two-way
contract rule of track A is dropped: with gestures in `Msg` there is no
`update` type to tie to the export. What remains of A is the declaration,
its validation and `parseEngagement`.

**Events files keep their line names.** `mousedown`, `mouseup`,
`mousemove`, `mouseleave`, `keydown`, `keyup` lines parse as today and are
translated to `pointer`/`key` messages when folded, in both runtimes. The
browser records the same line names (`eventsJSON`, `onEvent`), so recorded
files, every tracked events file and the parity test are unchanged, and the
box activity log (which reads `EmittedEvent`, the events-line shape) is
unchanged. New lines: `wheel` and `pinch` as in track B. `Runtime.pointer`
and `Runtime.key` keep their line-name arguments (they are the recording
API).

**Transcript lines** describe the message `update` received:
`pointer down (150,244) on ball → grab`, `key down ArrowUp`,
`wheel (400,300) dy 120 on park`. Docs and README examples follow.

**Browser leniency removed.** The browser runtime kept the model when a
pre-`mouseleave` figure returned `undefined` for `mouseleave`
(`engine.ts`, `#fold`). Every migrated sketch handles `pointer`, and an
unmigrated box figure stops at its type error first, so the exception goes:
an `undefined` from `update` is `UnhandledMsgError` in both runtimes.

**The migration note:** `canvas-loop/migrations/msg-categories.md`, outside
`docs/` (which is produced from the facts base). Short and mechanical: the
old→new table, a before/after switch, a `pointer` arm that switches on
`phase`, and the one line that ignores a category. It ships to boxes as
`canvas-loop-msg-categories.md` in box-docs (a static doc in
`core/docs-gen/package-docs/`).

**The error points at the note.** `checkSketchTypes` appends one line to
the first diagnostic that names an old message type (`"mousedown"`,
`"mouseup"`, `"mousemove"`, `"mouseleave"`, `"keydown"`, `"keyup"` in a TS
message, e.g. TS2678 or TS2367 on a `case` or `===`):

```
msg.type "mousedown" was removed: input messages are grouped now ({ type: "pointer", phase: "down" }, { type: "key", phase: "down" }); migrate the sketch by <doc>
```

The hint goes on each file's first error that quotes an old type (either
quote style), or, when a file's errors quote none, on its first error if
its source uses an old type as a message type (`case "mousedown"`,
`type: "keydown"`, `.type === "keyup"`): an `Extract<Msg, { type:
"mousedown" }>` helper is `never`, and its errors name only `never`.
`<doc>` is `canvas-loop/migrations/msg-categories.md` by default; the box
figure check passes `canvas-loop-msg-categories.md (box-docs)` through a new
`SketchTypeOptions.migrationDoc`. The line has the `<call> was removed:
<replacement>` form that `figure-sketch-check.ts` already lifts into
`removed`, so a box card shows its "outdated" notice for an unmigrated
figure, and `bbx figure run` prints the line, as for a removed View call.

**Migration scope (this change):** canvas-loop `src/examples` (20 sketches),
`src/` readers of `Msg` (engagement verdicts, both runtimes, the ESLint
plugin's Msg-switch rule if it names types), tests and GPU fixture sketches,
the facts base and produced docs (`start.md` under 15,000 characters),
README and CHANGELOG, the dev demo and playground build inputs, and in
beebox the starter template's sketch (`templates/builtins/starters.ts`), the
figure instructions (`schemas/figure.ts`) and any test that builds `Msg`
values. Built pages in `dev/` are rebuilt where they bundle canvas-loop
(`build:playground`, `build:dev-demo`).

**Not migrated:** box content (courseware and other box figures) and the
gitignored `scratch/` sketches, the map included. Each gets the type error
and the hint the next time it is checked, and an agent migrates it by the
note.

**Size, revised:** about 1,670 lines for the original tracks, less about 60
for the dropped two-way rule, plus the migration: about 20 examples × 10
lines, 25 test and fixture files × 6, 8 `src/` readers × 15, the note 80,
the hint and its tests 50, docs and facts 150, starter and instructions 40:
about 790 more, so about 2,400 changed lines. A BIG CHANGE by line count;
most of it is mechanical renaming.

## Smallest fix and budget

**Smallest fix:** a `wheel` listener on the canvas that forwards every wheel
event into a new `wheel` message for any sketch, plus ctrl-wheel as pinch.
That is what the map's page script does now (the `wheel` listener in `scratch/map/pagejs/ui.js`
calls `ev.preventDefault()` on every wheel over the canvas). It traps page
scrolling over every figure, breaks every sketch that switches exhaustively on
`msg.type`, and records nothing for replay. Rejected by the boxholder's
requirement below.

**Chosen design:** tracks A–E.

| | Source | Tests | Docs (authored) |
|---|---|---|---|
| A. Types, `gestures` export, loader, contract check | 120 | 120 | |
| B. Events files, headless dispatch, runtime queue | 130 | 200 | |
| C. Browser: wheel and pinch wiring, engagement, touch, `cancelled` | 340 | 400 | |
| D. Box: threading, activity, instructions, chat tracker | 50 | 50 | 20 |
| E. One example and its events file | 130 | | |
| Docs: facts base, README, CHANGELOG | | | 110 |
| **Total** | **770** | **770** | **130** |

About 1,670 changed lines, plus about 120 lines of produced `docs/` output.
Not a BIG CHANGE. The map's own sketch and page script are scratch
(gitignored, `.gitignore:63`) and not counted.

Uses of changed types and signatures (`grep -rn` in `canvas-loop/src`,
`beebox/src`, tests excluded):
- `Msg` itself is **not** changed (see track A), so none of its uses change.
- `PlaygroundModule.update` (`browser/sketch-types.ts:17`) is called in one
  place, `Runtime.#fold` (`browser/runtime/engine.ts:369`);
  `LoadedTeaModule.update` in one, `#fold` in
  `headless/tea-runtime/runner.ts:273`. Both widen to `Msg | GestureMsg`.
- `InteractionMsg` (`core/engagement.ts:7`): `describeInput` and the
  unhandled-input filter (`:17`, `:33`), and the runner (`runner.ts:285`).
- `parseTeaEvents` keeps its signature: 3 callers (`cli/main.ts:207`,
  `examples-check.ts:87`, `beebox/src/cli/commands/figure/run-one.ts:91`)
  and 28 test calls. The gesture check runs once, at `teaRun` entry
  (`runner.ts:351`).
- `wireKeys` (`keys/engage.ts:86`) and `wireInput` (`canvas-dom.ts:24`): one
  in-tree caller each, `mount.ts:173-174`; `wireInput` is also a package
  export (the keys plan: no caller outside the package).
- The box `wrapCanvasLoopLib` harness (`lib/figure-canvas-loop.ts:106`): one
  caller, `FigureMount.tsx:146-149`.

## Stated preferences this plan trades against

- Boxholder, 2026-11-27: "the click should definitely also act as a click
  not just an engage, because engagement isn't something the user naturally
  notices". Settled: the press that engages a figure (mouse click, and the
  tap that engages on touch) is also delivered to the sketch as an ordinary
  pointer down/up. Engagement never swallows the first click. The touch work
  keeps this for the engaging tap.

- Boxholder, 2026-11-27 (relayed by the coordinator): "I agree that
  pinch/scroll should only work if the interactive desires those inputs."
  Settled: a figure that does not declare a gesture never intercepts it.
  Read strictly, this also covers the touch pinch that `touch-action: none`
  blocks over every figure today (track C ends that block; settled).
- Boxholder, 2026-11-27: "Let's add wheel and pinch input now", for the map's
  "pinch to zoom (with scroll wheel being for panning)" (quoted in the
  originating issue).
- Boxholder, 2026-11-24: "I hate opaque and fragile keyboard focus issues."
  The wheel reuses the one visible engagement state; it adds no second
  hidden state.
- Boxholder, keys design: "if there's nothing that uses a keyboard, 'focus'
  shouldn't mean anything". Extended: a figure that takes only the wheel is
  focusable by press but is not a tab stop.
- Keys design: "No timer" for the hint. Kept: no flash when an unengaged
  figure sees a wheel.
- Principle 3 (validate at boundaries): `parseGesturesDecl` at the loader and
  at `attachSketch`, as `parseKeysDecl` is; the gesture check at `teaRun`.
- Principle 8 (one way): one engagement controller for keys and wheel; the
  map's page-script wheel and pinch handling is retired for the messages.
- Principle 13 (a control shows the state the system is in): the brackets
  and pill read the same derived state that routes the wheel.
- Memory, "Bias toward strict": an undeclared gesture in an events file is an
  error, not a warning (track B explains why keys differ).
- Memory, "Minimize invented concepts": the declaration mirrors `KeysDecl`
  (`use`, `hint`, `hintCorner`), and the messages mirror the DOM's names
  (`wheel`, `deltaX`/`deltaY` as `dx`/`dy`).
- Precedent: `plan:canvas-loop-figure-keys`
  (`beebox/docs/implemented-plans/canvas-loop-figure-keys.md`), and the
  `mouseleave` message (commit `1aee5de46`), which added a `Msg` variant and
  migrated every exhaustive switch by hand. This plan avoids that migration
  (track A).

## What already exists

- **Pointer input:** `wireInput` (`src/browser/canvas-dom.ts:24`) listens on
  the canvas for pointer events and sends only the primary pointer
  (`:36` `if (!e.isPrimary || pressedId !== undefined) return;`). It sends
  `mousedown` on the press (`:42`) and `mouseup` on a lift, a cancel or a
  lost capture (`:50-58`). It sets `canvas.style.touchAction = "none"` for
  every figure (`:26`, comment "A drag that starts on the canvas belongs to
  the sketch, not to page scrolling"). So today a one-finger swipe over
  **any** figure on a phone does not scroll the page, and a pinch over it
  does not zoom the page; the `msg-union-mouse` fact says the first
  (`facts/input-messages.yaml:56-57`, "A drag that starts on the canvas does
  not scroll the page"). No `wheel` listener exists in `canvas-loop/src`
  (`grep -rn '"wheel"' canvas-loop/src`: no hits).
- **A press that becomes a click:** the map sketch records `moved: false` on
  `mousedown` (`update`, `case "mousedown"` in `scratch/map/street-tea.ts`) and treats a `mouseup` with
  no movement as a click that opens a card (`case "mouseup"`: `if (pr.moved) return …; return clickAt(…)`; its move test is `Math.hypot(…) > 4`). Any
  `mouseup` that ends a still press is a click to such a sketch.
- **Engagement:** the reducer `src/browser/keys/state.ts` (`shownState`,
  `:49-52`, `engaged` iff running, focused, in view and, for `"all"`, armed)
  and its DOM half `wireKeys` (`keys/engage.ts:86`). `wireKeys` returns a
  no-op handle when the sketch declares no keys (`:89` `if (keys ===
  undefined) return NOOP;`). It engages on the primary `pointerdown`
  (`:152-154`), leaves on Esc (`:130`), blur, scroll-away (`state.ts:87-90`),
  and failure (`:70-72`). A page start is cancelled by a `pointerdown`,
  `keydown` or `focusin` before the figure runs (`watchActed`, `:59-65`;
  `onActed`, `:162-164`); a wheel does not cancel it. Reuse: the controller
  runs for "declares keys or wheel"; the reducer gains a `leave` event and
  the declared inputs for its cue.
- **Overlay:** `keys/overlay.ts:43` builds brackets and a pill; a press on
  the pill engages only while `wants` (`:65`). The overlay takes no pointer
  input (`figure.css:28` `.cl-keys { … pointer-events: none; …}`) except the
  pill while waiting (`:42` `.cl-keys[data-cl-keys="wants"] .cl-keys-pill {
  pointer-events: auto; …}`).
- **Runtime queue:** `Runtime.pointer` and `Runtime.key`
  (`browser/runtime/engine.ts:224-234`) push intents; `#flushPending`
  (`:309-324`) logs each, in order, as an events-file line and folds it;
  `#toMsg` (`:342-365`) resolves `target`/`targets` for mouse intents from
  the hit scene (`:349`). Reuse for `wheel` and `pinch`, one intent per DOM
  event.
- **Undefined from update:** the browser runtime keeps the model when
  `update` returns `undefined` for `mouseleave` only (`engine.ts:375`); the
  headless runner throws `UnhandledMsgError` (`runner.ts:278`). Unchanged: a
  gesture reaches only a sketch whose types require it to handle it.
- **Exhaustive switches:** the `msg-union` fact tells sketches to "Switch
  exhaustively on `msg.type`" (`facts/input-messages.yaml:9-10`). Examples
  without a `default` arm: `bounce-tea.ts:57-91` and 10 others (`grep -c
  default:` per example). In local boxes, courseware figures such as
  `courseware/_content/chem/figures/Element.attach/element-tea.ts:42-51` list
  every case with no default. A scratch check of an exhaustive switch over a
  union with one added member fails with `error TS2366: Function lacks ending
  return statement` (run in the session scratchpad with the root `tsc
  --strict`). The box figure route turns a type error into the figure's error
  (`beebox/src/webapp/routes/figure.ts:97-99`). So a new `Msg` member would
  break each such figure.
- **Contract check:** `boundarySource` (`src/headless/sketch-types.ts:79-97`)
  assigns `sketch.update` to `Fn<Contract["update"]>` strictly and lists the
  optional exports in `rest` (`:95`). It runs for `cli run` and the box
  figure route (`beebox/src/core/figure-sketch-check.ts`), not for the React
  figure or the playground, which take a `PlaygroundModule` (React prop,
  `react/SketchFigure/figure/view.tsx:51`; the registry casts,
  `browser/sketch-types.ts:38-40`).
- **Loader:** `toTeaModule` (`src/headless/tea-load.ts:158-185`) parses
  `keys` (`:179`); `coerceModule` copies it (`browser/mount.ts:441`);
  `attachSketch` parses it again (`mount.ts:116`); the React figure threads it
  (`react/SketchFigure/figure/view.tsx:113,123,150,205`). Each gets
  `gestures`.
- **Events files:** `parseTeaEvents` (`src/headless/tea-events.ts:263`);
  mouse lines take `x`/`y` (each optional) or a `target` name, never both
  (`parseMouseEvent`, `:156-172`). Headless, `ScriptedPointer.msg` stores the
  pointer for both explicit coordinates and an aimed target
  (`headless/tea-runtime/pointer.ts:21-31`); `aimAt` resolves a name and
  refuses frame 0 (`aim.ts:70-79`).
- **Headless runs:** `teaRun` (`runner.ts:351`) is a package export
  (`exports/headless.ts:15`) and already rejects bad options at entry
  (`:356`, `fps`). `#dispatchEvent` (`runner.ts:229-251`), `#toMsg`
  (`:285-302`), `describeInput` (`core/engagement.ts:65`).
- **Hosts:** `livePage` mounts with `engage: "page"` (`browser/live-page.ts:61-62`);
  the playground with `"page"` for its first sketch (`app/playground.ts:146-147`).
- **Box:** `FigureView` passes `moduleKeys={mod.keys}` (`view.tsx:144`);
  `wrapCanvasLoopLib` sets `module.keys` from it and errors on a mismatched
  literal (`lib/figure-canvas-loop.ts:96-103`) and drops `engage` (`:146`).
  Activity: `figureActivityDetail` reports any handled input
  (`lib/figure-canvas-loop.ts:47-55`), and the module comment promises
  "never coordinates, raw keys or model state" (`:12`). The activity queue
  does not merge repeats (`lib/activity/page-queue.ts:41`, read). The chat
  scroll tracker marks the reader as scrolling on any `wheel` in the chat,
  `defaultPrevented` or not
  (`components/chat/everywhere/InteractiveChat/use-capture-anchor.ts:82,89`);
  keys already skip prevented events there (`:84`).
- **The motivating sketch:** `scratch/map/street-tea.ts` (gitignored,
  `.gitignore:63`) takes zoom and pan as text commands (`:372-375`, `"zoom"`,
  `"pan"`) from `scratch/map/pagejs/ui.js`, which writes the hidden `cmd`
  param through the param panel's DOM (`cmdInput` and `send` in `ui.js`) and turns wheel, ctrl-wheel
  and two-finger touch into those commands (its `wheel` and touch `pointer*` listeners). Its zoom snaps
  to fixed levels (`zoomCam` in `street-tea.ts`): a single small factor
  snaps back to the current level, so the page script accumulates a pinch
  before sending it (`flushZoom` in `ui.js`). Its zoom buttons also send `zoom`
  (the `data-z` click handler).

## Prior art (external)

- Google Maps `gestureHandling: "cooperative"`: the page scrolls normally,
  "without zooming or panning the map"; on touch, "zoom and pan by using
  two-finger movements on the map"
  (https://developers.google.com/maps/documentation/javascript/interaction).
  Evaluated-only: the same split of page scroll and figure pinch. This plan
  differs by letting an engaged figure take the plain wheel, shown by the
  brackets.
- Trackpad pinch arrives as a `wheel` event with `ctrlKey: true` in Chrome,
  Firefox and Safari (Safari 18 on macOS reported in
  https://lists.w3.org/Archives/Public/public-webapps-github/2024Oct/0088.html;
  `preventDefault` stops page zoom per https://bugs.webkit.org/show_bug.cgi?id=145214).
  Safari also fires its own `gesturestart`/`gesturechange`, and WebKit's
  test expects no synthesized wheel when the gesture event is prevented
  (https://github.com/WebKit/WebKit/blob/main/LayoutTests/fast/events/gesture/wheel-from-gesture.html,
  lines 29–42 and 86–91, cited by the review; not re-read). Safari may still
  open its tab overview on an inward pinch
  (https://bugs.webkit.org/show_bug.cgi?id=233141). Adopted: ctrl-wheel is
  the one pinch source on desktop, and the gesture events are left alone.
  Safari behaviour is a browser check in track C.
- d3-zoom's `defaultWheelDelta`:
  `-event.deltaY * (event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002) * (event.ctrlKey ? 10 : 1)`
  as a log2 zoom (https://github.com/d3/d3-zoom/blob/main/src/zoom.js).
  Adapted: a pinch's scale is `2 ** (-deltaY * 0.02)` for pixel deltas, and a
  line delta is 25 CSS pixels (d3's 0.05 / 0.002). Credited in
  ACKNOWLEDGEMENTS.md in the commit that lands C1.
- CSS `touch-action`: `pan-x pan-y` allows one-finger panning and not
  pinch-zoom; `pinch-zoom` may be combined with the pan values;
  `manipulation` is `pan-x pan-y pinch-zoom`; "After a gesture starts,
  changes to `touch-action` will not have any impact on the behavior of the
  current gesture" (https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action).
  Adopted: the value is derived from what the figure declares and from its
  state, and takes effect on the next touch; so a touch engages on its lift
  (track C). Pointer Events §8.2–8.3 (cited by the review,
  https://www.w3.org/TR/pointerevents3/) lets the browser cancel pointers
  when it starts an allowed pan.
- Whether a two-finger pinch under `pan-x pan-y` reaches the page as two
  pointers on iOS Safari and Android Chrome, or is cancelled when the
  browser starts a pan: no source found. UNVERIFIED; a real-device check
  before track C's touch chunk, by the field-probe skill if a simulator does
  not answer it.

## Ontology

- **gestures declaration** (`GesturesDecl`, new, `core/tea.ts` beside
  `KeysDecl`, `:347`): `export const gestures = { use: ("wheel" | "pinch")[];
  hint?: string; hintCorner?: KeysCorner }`. Browser routing, and whether
  `update` must take gesture messages. Not a param.
- **wheel message** (`WheelMsg`, new): `{ type: "wheel"; x; y; target;
  targets; dx; dy }`. `x`, `y` are the pointer in logical canvas pixels, as
  for mouse messages; `dx`, `dy` are how far the page would have scrolled, in
  logical canvas pixels (the DOM's `deltaX`/`deltaY` sign: positive `dy` is
  scrolling down). Not a mouse message: it does not move the runtime's
  pointer position.
- **pinch message** (`PinchMsg`, new): `{ type: "pinch"; x; y; target;
  targets; scale }`. `scale` is the zoom factor since the last pinch message
  (above 1 is zooming in), about the point `x`, `y` (the pointer, or the
  midpoint of the two touches). No translation: a two-finger pan is not
  delivered.
- **gesture message** (revised): `WheelMsg` and `PinchMsg` are members of
  `Msg`, beside `pointer` and `key` ("Message categories (revision)");
  there is no `GestureMsg`.
- **engagement** (existing, `keys/state.ts`): the state that routes declared
  keys and now the declared wheel. One state, one overlay. The directory
  keeps its name `keys/`; renaming it is not worth a move.
- **engaging inputs** (new, a reducer field): which of keys and wheel the
  figure declares. Pinch is not an engaging input: it never needs engagement.
- **cue** (existing, `state.ts:55`): gains per-input wording.
- **touch rule** (new): the canvas's `touch-action`, derived from what the
  figure declares and whether it runs and is engaged (track C).
- **held press** (new, touch only): a touch's `mousedown` held back until
  the touch moves or lifts, so a second finger can still turn it into a pinch
  with no press delivered. On an unengaged wheel figure a touch is held to
  the end and delivered only as a tap.
- **cancelled release** (new optional field on `mouseup`, `Press` in
  `core/tea.ts:160-163`): `cancelled: true` when the press ended without the
  person lifting it as a press (the browser took the touch, capture was lost,
  or a second finger turned a drag into a pinch). Additive: a sketch that
  ignores it behaves as today. Recorded in events files as `"cancelled":
  true` on a `mouseup` line.

## Tracks / scope

### A. Types, the `gestures` export, the contract check

> Revised: where this track keeps gesture messages outside `Msg`
> (`GestureMsg`, `Msg | GestureMsg`, the two-way contract rule), "Message
> categories (revision)" replaces it. The declaration, its validation and
> `parseEngagement` stand.

- **What:** `GesturesDecl`, `WheelMsg`, `PinchMsg`, `GestureMsg`; validation;
  threading to every host; the static check that ties the export to
  `update`'s type in both directions.
- **Why:** a new `Msg` member breaks every exhaustive switch without a
  `default`, in tracked sketches and in box figures, whose type error replaces
  the figure (What already exists, "Exhaustive switches"). Keeping gestures
  out of `Msg` makes the type follow the declaration: only a sketch that
  declares a gesture handles gesture messages.
- **Direction:**
  ```ts
  export const gestures: GesturesDecl = { use: ["wheel", "pinch"], hint: "Scroll to move, pinch to zoom" };
  export function update(model: DeepReadonly<Model>, msg: Msg | GestureMsg, u: Util<typeof params>): Model { … }
  ```
  - `parseGesturesDecl(raw)` in a new `headless/gestures-decl.ts`, beside
    `keys-decl.ts`: `use` is a non-empty array of `"wheel"` and `"pinch"`,
    no repeats; `hint` at most `HINT_MAX` (48) characters; `hintCorner` one of
    the four corners. Errors name the export and the fix, as
    `parseKeysDecl` does.
  - One hint per figure: `parseEngagement(keys, gestures)` errors when both
    exports set `hint` or both set `hintCorner` ("write the hint once, in
    keys or in gestures"). The overlay reads the one that is set.
  - `LoadedTeaModule.gestures`, `PlaygroundModule.gestures`; `toTeaModule`,
    `coerceModule`, `attachSketch` (validated again, as keys are) and the
    React `sketchModule` thread it. `PlaygroundModule.update` and
    `LoadedTeaModule.update` take `msg: Msg | GestureMsg`.
  - Contract check (`boundarySource`), both directions, at the type level:
    - `rest` gains `gestures?: GesturesDecl`.
    - A sketch that exports `gestures` must have an `update` that accepts
      `Msg | GestureMsg` (the whole union, whatever `use` lists, so the
      annotated `GesturesDecl` form above works without `as const`).
    - A sketch whose `update` accepts a `WheelMsg` or a `PinchMsg` must
      export `gestures`. The boundary file tests each variant separately
      (`Msg | WheelMsg` alone counts), and skips a parameter typed `unknown`
      or `any`, which says nothing about gestures. When the test holds,
      `sketch.gestures` is required.
    - Each failure names the export and the fix in its message. Boundary
      errors carry no sketch line today (`sketch-types.ts:221`), so the
      message, not a line, points at the export.
    - Fixtures: wheel alone, pinch alone, the whole union, and a `msg:
      unknown` sketch, each with and without the export.
  - Hosts that skip the check (the React figure, the playground) get the
    runtime rule only: no declaration, no gesture delivered. They are
    developer surfaces whose sketches also run through `cli run`.
- **Vocabulary lock-ins:** `gestures`, `GesturesDecl`, `use`, `"wheel"`,
  `"pinch"`, `WheelMsg`, `PinchMsg`, `GestureMsg`, fields `dx`, `dy`, `scale`.
- **Depends on:**
  - `Msg` has no gesture member and the contract compares `update` strictly:
    `core/tea.ts:170-182` (read) and `sketch-types.ts:86,91` (read, the
    `Fn<>` wrapper "as function types they are compared strictly").
  - The type directions, run as a scratch file with the root `tsc --strict`
    (a model `Msg`, `GestureMsg`, a `TeaModule<M, G>` whose `update` takes
    `Msg | GestureMsgOf<G>`, and the `Fn<>` wrapper copied from
    `sketch-types.ts:86`): a sketch typed `Msg | GestureMsg` with no
    declaration passes a plain contract (so the reverse rule needs its own
    conditional, above); one that declares `"wheel"` and types `msg: Msg`
    fails with TS2322 ("Type 'WheelMsg' is not assignable to type 'Msg'");
    `case "wheel"` on `msg: Msg` fails with TS2678 ("Type '"wheel"' is not
    comparable"); a method-typed host module accepts a function typed
    `msg: Msg` (so host types enforce nothing). The review reproduced the
    same results. Not yet run through `checkSketchTypes` itself: A1's first
    tests do that, one per direction.
  - `PlaygroundModule.update` is declared with method syntax
    (`browser/sketch-types.ts:17` `update(model: unknown, msg: Msg, u: …)`),
    so a host's module typed with `msg: Msg` stays assignable after widening.
- **First implementation chunk:** the types, `parseGesturesDecl`,
  `parseEngagement`, and their table tests; nothing reads them yet.

### B. Events files, headless dispatch, the runtime queue

- **What:** wheel and pinch lines in events files, their dispatch in both
  runtimes, their transcript lines, and the undeclared-gesture error.
- **Direction:**
  - Lines: `{ "frame": 30, "type": "wheel", "x": 400, "y": 300, "dx": 0,
    "dy": 120 }` and `{ "frame": 40, "type": "pinch", "target": "park",
    "scale": 1.25 }`. Both `x` and `y`, or `target`, never one coordinate
    alone and never both forms. `dx`/`dy` finite (default 0), not both 0;
    `scale` finite, above 0, not 1.
  - Aiming: a gesture line's `target` resolves with `aimAt` (`aim.ts:70`),
    including its frame-0 refusal, and its point is used for that message
    only. It does not go through `ScriptedPointer.msg`, which would store the
    point as the pointer (`pointer.ts:28`). Test: a mouse at `(10,10)`, a
    pinch aimed at a drawing elsewhere, then a coordinate-free mouse line
    lands at `(10,10)`.
  - The declaration check runs once, at `teaRun` entry
    (`gestureEventProblems(events, gestures)` in `gestures-decl.ts`), inside
    the existing `try` so the process-wide run guard is released
    (`runner.ts:352-354`), before the device opens, and throws an `EventScriptError` per undeclared gesture
    type ("pinch at frame 40: the sketch exports no gestures, so in a page
    this never reaches it; add export const gestures"). `cli run`,
    `examples:check` and `bbx figure run` report it as they report other run
    errors (exit 1; `run-one` lists it under `errors`). Keys warn instead
    because replay delivers an undeclared key to a sketch that can type
    `case "keydown"`; a gesture cannot be typed without the declaration, so
    delivering it would hand `update` a message its type excludes
    (`runner.ts:278` throws `UnhandledMsgError` when the switch returns
    nothing; a sketch with a `default` would take it silently).
  - `mouseup` lines accept `"cancelled": true` (read with the press details,
    `readDetails`, `tea-events.ts:134`); both runtimes pass it into the
    message, and the transcript adds ` cancelled`.
  - Headless: `#dispatchEvent` routes both as interactions; `#toMsg` builds
    them with the hit at their point. `describeInput`:
    `wheel (400,300) dy 120 on park`, `pinch (400,300) ×1.25 on park`.
  - Browser runtime: `Runtime.wheel({ x, y, dx, dy })` and
    `Runtime.pinch({ x, y, scale })` push one intent per call, logged and
    folded in order like every other input (`engine.ts:309-324`). No
    merging, and no rounding of `dx`, `dy` or `scale` (`x`, `y` are integers,
    as for the pointer, `canvas-dom.ts:96`): the logged line is the message
    `update` received. Both methods validate at enqueue, because a host can
    call them on the runtime that `attachSketch().ready` returns, past the DOM
    layer: the gesture must be declared, `x`, `y`, `dx`, `dy` finite, `dx`
    and `dy` not both 0, `scale` finite, above 0 and not 1. An undeclared
    gesture throws (a usage error naming the export); a degenerate sample is
    dropped. So every recorded line parses. The touch tracker also restarts
    its distance baseline after two touches meet, so it never computes a
    scale from a zero distance (`0 → 10` would be `Infinity`, which JSON
    writes as `null`).
  - Parity test: a browser-runtime run with a scripted sequence of wheel and
    pinch calls; its `eventsJSON()` goes through `parseTeaEvents` and
    `teaRun`, and the final models match.
- **Vocabulary lock-ins:** the line shapes above; `gestureEventProblems`.
- **Depends on:** `teaRun` is the shared entry for the three runners
  (`cli/main.ts:211`, `examples-check.ts`, `run-one.ts`, read) and a package
  export (`exports/headless.ts:15`, read); the runner's interaction dispatch
  (`runner.ts:241-251`, read); `#flushPending` logs each intent as pushed
  (`engine.ts:318-319`, read).
- **First chunk:** event parsing and `gestureEventProblems`, with tests.

### C. Browser: wheel and pinch wiring, engagement, touch

- **What:** the canvas listeners, the routing rules, the touch rule, and the
  engagement changes that let the wheel share the keys state.
- **Direction:**
  - New pure helpers in the `keys/` unit (one entry, `engage.ts`, imported
    only by `mount.ts`; `pnpm --dir beebox layout-check --explain
    canvas-loop/src/browser/keys`, run: "1 entries … engage.ts (imported by
    canvas-loop/src/browser/mount.ts) helpers: overlay.ts, state.ts"):
    `keys/wheel.ts` (a wheel event classified as pinch or scroll, with its
    logical-pixel deltas or scale), `keys/touch.ts` (the touch rule, and a
    pure tracker for a touch sequence: held press, tap, pinch, the lifts).
  - The controller runs when the sketch declares keys or the wheel.
    Pinch-only figures get the listeners and a running flag, no overlay and
    no tab stop.
  - Reducer: `initialKeyState` takes the engaging inputs; `cue` words: keys
    only "Click to use keys" (unchanged); wheel only "Click to scroll the
    figure"; both "Click to use keys and scroll"; "Tap" for "Click" when
    `(pointer: coarse)` matches. New event `leave` (blur). A wheel-only
    figure's `tabStop` effect sets `tabindex="-1"`: focusable by press, not a
    tab stop. A script that calls `canvas.focus()` engages it, as for keys;
    that is the host's choice.
  - Page start: `watchActed` and `onActed` count `wheel` as acting, so a
    reader who starts scrolling while a whole-page figure loads keeps the
    page's scroll. `attachSketch` installs the early watcher when the sketch
    declares keys or the wheel (today only keys, `mount.ts:118`).
  - `wheel` listener on the canvas and on the overlay (a wheel over the
    pill targets the overlay, a sibling of the canvas, `overlay.ts:71`),
    `{ passive: false }`, attached only when a gesture is declared. It
    classifies first:
    - `ctrlKey` set: a pinch. If `"pinch"` is declared and the figure runs:
      `preventDefault`, queue `pinch` at the pointer with `scale =
      2 ** (-dy * 0.02)` (dy in CSS pixels after line/page conversion).
      Otherwise return, whatever the engagement: the page zooms.
    - no `ctrlKey`: a scroll. If `"wheel"` is declared and the shown state
      is `engaged`: `preventDefault`, queue `wheel` with the deltas
      converted (line mode × 25 CSS px, page mode × the canvas's shown
      height, then CSS → logical pixels by the canvas's scale, the `coords`
      mapping, `canvas-dom.ts:90-97`). Otherwise return: the page scrolls.
  - Safari's `gesturestart`/`gesturechange` are not listened to (Prior art).
  - The touch rule, set on the canvas on every state change and removed at
    teardown. A figure that does not take pinch always allows `pinch-zoom`
    (the settled requirement), and a figure that is not running allows
    everything:

    | Figure | Not running | Running, not engaged | Engaged |
    |---|---|---|---|
    | declares no gestures | `auto` | `pinch-zoom` | `pinch-zoom` |
    | declares pinch only | `auto` | `none` | `none` |
    | declares wheel only | `auto` | `pan-x pan-y pinch-zoom` | `pinch-zoom` |
    | declares wheel and pinch | `auto` | `pan-x pan-y` | `none` |

    "Not engaged" includes a figure with no engaging inputs. A figure that
    declares no gestures changes from `none` to `pinch-zoom` at
    `canvas-dom.ts:26`; it keeps one-finger drags.
  - Touch input, owned by `wireInput` with the tracker, by figure and state:
    - **A wheel figure that is not engaged** (its touches may be page
      scrolls): nothing goes to the sketch on a touch's down or moves. A
      lift with no move past 4 CSS pixels, no cancel and no second touch is a
      tap: `mousedown` and `mouseup` are sent together, and the figure
      engages. A swipe or a cancel, before or after 4 px, sends nothing, so
      the sketch never sees half a click and never pans while the page
      scrolls. A second touch, if the figure takes pinch, starts a pinch.
    - **A pinch figure that is engaged, or takes pinch only** (`none`, so no
      browser cancels): a touch's `mousedown` is held until it moves past 4
      CSS pixels (then `mousedown` and the move are sent: a drag) or lifts
      (a tap). A second touch while it is held drops it: nothing is sent,
      and both touches become the pinch. A second touch during a drag ends
      the drag with `mouseup` carrying `cancelled: true`, then starts the
      pinch.
    - **Any other figure:** today's immediate `mousedown`.
    - While pinching, each move of either touch queues `pinch` with the
      distance ratio since the last move, about the midpoint. When either
      finger lifts, the pinch ends, and every touch of the sequence is
      ignored until the last one lifts, whichever lifts first.
    - A press the browser cancels (`pointercancel`, lost capture) also ends
      with `mouseup` carrying `cancelled: true`, for every figure; today it
      is a plain `mouseup` (`canvas-dom.ts:50-58`). A sketch that clicks on
      `mouseup` checks `msg.cancelled`.
  - Touch engagement (figures that declare the wheel): only a tap as above
    engages; a swipe or a pinch never does. Keys-only figures keep
    engagement on `pointerdown` (`engage.ts:152`).
  - The pill: while engaged it takes pointer input (`figure.css` gains the
    engaged pill in the `pointer-events: auto` rule), and a press on it sends
    `leave` and goes no further. On a coarse pointer it shows "Done" in place
    of the Esc keycap. On a wheel figure a touch on the pill, waiting or
    engaged, acts on a confirmed tap, not on `pointerdown` (`overlay.ts:64`),
    so a swipe that starts on the pill scrolls the page.
  - Hosts: unchanged options. `livePage` and the playground already pass
    `engage: "page"`, which now also engages a wheel figure at load
    (`state.ts:101-105` focuses quietly when in view and not `"all"`).
- **Vocabulary lock-ins:** the cue words, the 25 px line, the
  `2 ** (-dy * 0.02)` scale, the 4 px drag threshold, the touch rule table,
  `cancelled` on `mouseup`.
- **Depends on:**
  - The engaged state already leaves on blur, Esc, scroll-away and failure
    (`state.ts:72,80,84,90`, read) and the overlay shows it (`engage.ts:97-102`,
    read).
  - `touch-action` changes apply from the next gesture (MDN, Prior art).
  - Two touches under `pan-x pan-y` arrive as two pointers: UNVERIFIED
    (Prior art). The touch chunk (C4) starts only after a device check
    answers it. If the browser cancels them, the choice between "tap first,
    then pinch" and another rule is the boxholder's.
- **First chunk:** C1, `keys/wheel.ts` as pure functions with table tests
  (pixel, line and page modes; Ctrl as pinch whatever is declared; scale).

### D. Box

- `FigureView` (`view.tsx:44-45,144`) passes the module's named `gestures`
  export as `moduleGestures`; `FigureMount` hands it to the wrapper; the
  wrapper sets `module.gestures` from it, with the same mismatch rule as
  `keys` (`withKeys`, `figure-canvas-loop.ts:97-103`, generalized to one
  helper for both named exports).
- Activity: `figureActivityDetail` returns null for `wheel` and `pinch`: a
  camera move is a coordinate, which the module comment rules out (`:12`),
  and a pan is a message per wheel event.
- Chat tracker: `mark` for `wheel` skips a `defaultPrevented` event
  (`use-capture-anchor.ts:89`), as keys do (`:84`). A touch pinch in a chat
  figure still marks the chat as scrolled (it has no prevented event to
  read); outcome: the chat stops anchoring new captures to the top. Accepted.
- Instructions (`schemas/figure.ts`, beside the keys paragraph at `:137-141`):
  one paragraph with the `gestures` export and the `wheel` and `pinch`
  messages, and that the wheel needs a click first (revised: `Msg` holds
  them).
- `bbx figure run` reports the gesture error from B through `teaRun`.

### E. Example (acceptance sketch)

- `src/examples/pan-zoom-tea.ts` and `pan-zoom-tea-events.json`: a small
  map-like plate that pans by wheel and zooms by pinch about the pointer,
  clamped at its edges, with a named drawing to aim at. The events file sends
  wheel lines, a pinch by `target`, and ends with a snapshot. It shows what
  the docs do not: the zoom-about-a-point arithmetic and clamping. Registered
  in `src/browser/app/registry.ts`; `examples:check` exercises B.
- Revised: `pan-zoom-tea` is the acceptance sketch for the browser checks
  in this change. The map (`scratch/map/street-tea.ts`, untracked) migrates
  after this branch lands, outside this change, by the migration note. When
  it does, it keeps the pinch's sub-level intent in its model (multiplies
  incoming scales and changes level when the product crosses one), since
  its levels snap (`zoomCam`), and its click skips `msg.cancelled`.

## Could this be simpler?

- **Simplest:** the rejected page-script equivalent (Smallest fix). It traps
  every figure and breaks exhaustive switches.
- **Add `wheel` and `pinch` to `Msg`, as `mouseleave` was added:** one union,
  one fact. It breaks every exhaustive sketch, tracked and in boxes, and
  each must gain two `case` arms that do nothing, per the `mouseleave`
  precedent (commit `1aee5de46` touched 13 sketches). Keeping them out of
  `Msg` costs one exported type and two contract rules, and turns "reads
  wheel without declaring" into a type error in `cli run` and the box
  figure route. Kept separate; a boxholder decision below.
- **One message for both (`wheel` with a `zoom` field):** fewer names, but
  the two have different routing (engaged vs always), different
  declarations, and different transcript lines. Two messages keep each
  declaration one-to-one with its message.
- **Pinch only, no wheel engagement:** smaller, but the map needs the wheel
  to pan (the boxholder's ask).
- **Touch pinch without the held press:** smaller, but a pinch that starts
  with a finger on a building opens that building's card (the map's click
  rule, What already exists). The held press costs a 4 px or lift delay on
  the first `mousedown` of a touch, on pinch-declaring figures only. On an
  unengaged wheel figure the whole touch is held, because the browser may
  take it for a page scroll at any point; a drag starts only once the
  figure is engaged.
- **Two-finger pan in `pinch`:** dropped; an engaged one-finger drag already
  pans a map, and a two-finger drag on an unengaged figure is the browser's
  page pan under `pan-x pan-y`.
- Cut after review: moving `keys/` to `engage/`, merging gestures into one
  message a frame, and a CLI warning for an undeclared `update` type (the
  type rule replaces it).
- Not built: a built-in camera, inertia, rotation, a wheel flash hint,
  per-figure `touch-action` overrides.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Sketch types `case "wheel"` without widening | A1 check test | type error | clear |
| Sketch widens `update` without `gestures` (whole union or one variant) | A1 check tests | contract error naming the export | clear |
| Sketch declares gestures, types `msg: Msg` | A1 check test | contract error on `update` | clear |
| Both exports set `hint` | A1 test | `parseEngagement` error | clear |
| Events file sends an undeclared gesture, any runner | B1 test at `teaRun` | run fails, names the export | clear |
| Recorded browser events replayed headless | B2 parity test | one line per event, values unrounded | clear |
| Aimed gesture moves the replay pointer | B2 test | `aimAt` without `ScriptedPointer` | clear |
| Opposite wheel samples, or a zero sample | B2/C1 tests | separate lines; zero samples dropped at enqueue | clear |
| Touches meet (distance 0), then part | C4 tracker test | baseline restarted; no `Infinity` or 0 scale | clear |
| Host calls `runtime.pinch` for an undeclared gesture | B2 test | enqueue throws | clear |
| Line-mode wheel (Firefox mouse) | C1 table test | ×25 px | clear |
| Wheel over an unengaged wheel figure | C2 DOM test | not prevented | clear: page scrolls, pill visible |
| Ctrl-wheel over an engaged wheel-only figure | C2 DOM test | classified as pinch first, not prevented | clear: page zooms |
| Pinch over a failed figure | C2 DOM test | running flag; touch rule `auto` | clear: page zooms |
| Reader wheels while a whole-page figure starts (keys or wheel only) | C2 test, wheel before `wireKeys` exists | early watcher for keys or wheel; wheel cancels the page start | clear |
| Wheel over the engaged pill | C2 DOM test | overlay listener, same classifier | clear |
| Safari pinch reaches the map once, page holds | browser check | ctrl-wheel only | check |
| Swipe on an unengaged wheel figure, cancelled before or after 4 px | C4 tracker tests | whole touch held; nothing sent | clear |
| Swipe that starts on the pill | C4 tracker test | pill acts on a confirmed tap | clear |
| Drag of 4.1 CSS px, then a second finger | C4 tracker test | `mouseup` with `cancelled: true` | clear if the sketch reads it |
| Pinch starts with a finger on a building | C4 tracker test | held press dropped | clear |
| Either finger lifts first | C4 tracker test | sequence ignored to the last lift | clear |
| Two touches cancelled under `pan-x pan-y` | device check | decided before C4 | UNVERIFIED |
| Engaged on a phone, figure fills the screen | C5 browser check | engaged pill takes the tap, `leave` | clear |
| Wheel pans flood the activity log | D test | wrapper drops wheel/pinch | clear |
| Map re-rasters on each zoom step | none | the sketch's concern | slow, visible; out of scope |

> **Critical gap (revised):** with gestures in `Msg`, no type rule ties a
> `case "wheel"` to the `gestures` export. A sketch that handles the wheel
> without declaring it gets nothing in a page, silently; its events file
> fails the run (`gestureEventProblems` at `teaRun`), so a sketch with a
> scripted wheel line is caught. Accepted.

## Agent-flow / user-flow edge cases

Walks, hop by hop. New hops are marked (new).

1. **Reading an article and scrolling past a map figure** (box card): card
   page → `FigureView` imports the module (`view.tsx:99-101`) → passes
   `moduleGestures` (new, beside `:144`) → `FigureMount` → wrapper sets
   `module.gestures` and drops `engage` (`figure-canvas-loop.ts:146-149`) →
   `mountSketch` → `coerceModule` (`mount.ts:429-445`, gains `gestures`) →
   `attachSketch` parses it (`mount.ts:116`, new beside) → after frame 0,
   `wireKeys` (`mount.ts:174`) builds the overlay; the touch rule sets
   `pan-x pan-y` (new) → the reader's wheel over the canvas → `wheel`
   listener (new): no Ctrl, not engaged → returns → the browser scrolls the
   article. Way out: nothing to undo; the figure stays "wants".
2. **Clicking into the map and wheel-panning to its edge:** `pointerdown` on
   the canvas → `wireInput` sends `mousedown` (`canvas-dom.ts:35-43`; a mouse
   is never held) and the controller sends `press` (`engage.ts:152-153`) →
   `focus` effect (`state.ts:76`) → `focus` event → `engaged`
   (`state.ts:51`) → wheel event → classified as scroll, claimed,
   `preventDefault` → `Runtime.wheel` (new) → `#flushPending` logs and folds
   (`engine.ts:309-324`) → `update` gets `wheel` → the sketch clamps at the
   edge → the next wheel is still claimed: the page does not move. Way out:
   Esc (`engage.ts:130` → `state.ts:84` blur), a click elsewhere (blur),
   scrolling the article by keyboard or scrollbar until less than a third is
   visible (`state.ts:87-90`), a press on the engaged pill (new `leave`).
3. **Pinching on a trackpad:** the browser sends `wheel` with `ctrlKey` →
   listener (new): classified as pinch; `"pinch"` declared, running →
   `preventDefault` (no page zoom) → `Runtime.pinch` at the pointer with the
   scale → logged and folded → the map multiplies the scale into its
   pending zoom and changes level when it crosses one. No engagement needed
   or changed. Safari's gesture events are not touched, so its ctrl-wheel
   still arrives (browser check). Way out: lifting the fingers ends the
   events; no state is held by canvas-loop.
4. **A phone: one-finger scroll past, then two-finger pinch:** the canvas has
   `pan-x pan-y` (not engaged) → finger down on a building: the figure is
   an unengaged wheel figure, so the tracker holds the whole touch (new);
   nothing reaches the sketch → the finger moves, past 4 px or not; the
   browser scrolls the article and sends `pointercancel` → the touch is
   dropped: no `mousedown`, no `mouseup`, no pan, no selection, no
   engagement → the reader scrolls back and puts one finger on a building,
   then a second → the held touch is dropped (no card opens) and the pinch
   starts → each move queues `pinch` about the midpoint → the browser does
   not zoom the page (`pan-x pan-y` excludes pinch-zoom; UNVERIFIED that it
   also does not cancel the pointers) → the reader lifts the second finger
   first: the pinch ends; the first finger's later moves and lift are
   ignored → no engagement, so the next swipe scrolls the article. Way out:
   nothing held.
5. **A headless replay:** `cli run street-tea.ts --events e.json` →
   `toTeaModule` parses `gestures` (new beside `tea-load.ts:179`) →
   `parseTeaEvents` reads wheel and pinch lines (new) → `teaRun` checks them
   against the declaration (new, at `runner.ts:351`) → `#dispatchEvent`
   (`runner.ts:229`) → `#toMsg` builds the message, aiming a `target` with
   `aimAt` without moving the pointer (new) → `update` → the transcript reads
   `wheel (400,300) dy 120 on park` with its verdict. A file saved from the
   browser (`eventsJSON`, `engine.ts:237`) replays to the same model, one
   line per DOM event. Way out: an undeclared gesture line fails the run
   with the export to add.
6. **A box card figure:** walk 1, plus: the wrapper's mismatch rule rejects a
   factory literal whose `gestures` differ from the named export (new, as
   `figure-canvas-loop.ts:99-101`); the figure route's type check applies the
   two-way rule (`routes/figure.ts:97-99`); `bbx figure run` replays as walk
   5 and lists gesture errors under `errors`; activity skips wheel and pinch
   (new); the card never engages on load (`:146`).

- Wrong field: `"scroll"` for `"wheel"` in `use` — ADDRESSED (A1 error lists
  the two values).
- Stale ref: none; nothing stored.
- Two agents: none; a sketch file.
- Hand-edit drift: `scale: 0`, `dx` and `dy` both 0, or only `x` in an
  events file — ADDRESSED (B1 errors).
- Fabricated free-form value: the hint is the sketch's text.
- Validation error UX: each error names the export or line, the bad value
  and the fix.
- Partial migration: no tracked sketch changes. Figures that declare no
  gestures change in two ways: the page can pinch-zoom over them on touch,
  and a cancelled press's `mouseup` carries `cancelled: true`. The map's scratch page script is replaced by hand (track E).
- Stored state that never clears: engagement is in memory and clears as the
  keys plan lists, plus the pill's `leave`. A held press clears on move,
  lift, cancel or a second touch. A pinch clears on the first lift, and its
  sequence on the last lift or a cancel, and on teardown. The touch rule is
  removed at teardown.

## NOT in scope

- A built-in camera (the runtime owning zoom and pan), tiles, and data
  loading: the originating issue's other questions
  (`issues/closed/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md`).
  A sketch keeps its own camera in its model.
- Incremental re-raster on zoom: the same issue's third question.
- The page handle (`setParam`, `trigger` from page script), the param
  panel's `aria-label`, and fullscreen: the same issue and
  `issues/features/2026-11-24-figure-html-layer-around-canvas.md`.
- One-finger scrolling over figures that do not declare the wheel: they keep
  taking one-finger touches (`canvas-dom.ts:26`). Changing that is its own
  decision; to file as an issue at landing.
- Other figure runtimes (p5, three, d3):
  `issues/features/2026-11-24-figure-keys-other-figure-types.md`.
- Two-finger pan, rotation, inertia.
- Migrating box figures (courseware and others) and gitignored `scratch/`
  sketches to the new `Msg`: lazily, by an agent following the migration
  note when the type error appears.

## Open design questions

Boxholder decisions, each with a lean:

1. **Gesture messages outside `Msg`.** Decided 2026-11-27, revised the same
   day: no. `Msg` becomes one union by category (`pointer`, `key`, `wheel`,
   `pinch`, ...), a breaking change with a migration note; see "Message
   categories (revision)".
2. **`cancelled: true` on `mouseup`.** Lean: yes. Without it, a drag that
   a second finger turns into a pinch, or a touch the browser takes, ends
   in a plain `mouseup`, which a sketch like the map reads as a click (its
   move test is `> 4` logical pixels, so a 4.1 CSS-pixel move that rounds
   to 4 is "not moved"). Cost: one optional field on a message every sketch
   receives; the map, the example and the docs read it.
3. **Touch: on an unengaged wheel figure a swipe scrolls the page and does
   not reach the sketch at all; only a tap engages.** Lean: yes. Cost: an
   unengaged map cannot be dragged on a phone until tapped, and an engaged
   map holds every swipe on it until the person taps "Done", taps outside,
   or scrolls it away by the strip outside it.
4. **An undeclared gesture in an events file fails the run** (keys only
   warn). Lean: fail, at `teaRun`.
5. **The cue words** ("Click to scroll the figure", "Click to use keys and
   scroll", "Done"). Lean: as written; tune on the map.

Settled, not a decision: a figure that does not take pinch lets the page
pinch-zoom over it, every figure included (the boxholder's opt-in rule
applied to touch; it ends today's `touch-action: none` block on page pinch,
and the CHANGELOG names it). If the device check shows that an unengaged
wheel-and-pinch figure cannot both yield page swipes and receive two touch
pointers, that trade-off goes to the boxholder.

Settled in the plan: the 25 px line, the pinch scale formula, one message
per DOM event, no wheel flash, the 4 px held-press threshold, Safari's
gesture events left alone.

## Knowledge audits

New agent-facing concepts: the grouped `Msg` and the `gestures` export. One
box audit, `figure-gestures-export`, `knows_about` (as `figure-keys-export`,
`beebox/src/dev/knowledge-audits.yaml:1538`): "A canvas-loop figure shows a
map the learner should pan with the scroll wheel and zoom with a trackpad
pinch. What must the sketch export and how is `update` typed?" Expected:
`gestures = { use: ["wheel", "pinch"] }`, `case "wheel"` and `case "pinch"`
in `update`'s switch, the wheel works after a click. Run before landing on a throwaway box.

Docs, produced per `canvas-loop/facts/PRODUCE.md`:
- `input-messages.yaml` (revised): new topic facts `gesture-msgs` (the two
  message shapes, units and signs), `gestures-export` (the export, page
  routing, the hint written once), `gesture-events` (line shapes, aiming,
  the undeclared error), `msg-union-migrate` (the migration hint); new index
  fact `wheel-pinch-index`. `msg-union-mouse` gains the touch rule (a figure that
  declares the wheel lets a swipe scroll the page while not engaged; the
  page can pinch-zoom over a figure that does not take pinch; a pinch
  figure holds a touch's `mousedown` until it moves or lifts; an unengaged
  wheel figure gets a touch only as a tap) and `cancelled` on `mouseup`.
  Topic tier,
  because the type rule makes a forgotten export loud where agents work.
- `embed-html.yaml`: `embed-key-focus` rewritten for engagement covering the
  wheel (cue words, the engaged pill's leave, touch engagement by tap); its
  index line names `gestures`.
- `start.md` is 14,998 characters (`len()` of the file read as UTF-8), so
  the index additions need room: one core fact moves to `topic` with
  evidence in its `why` (PRODUCE.md step 3), chosen at production.
- README events section and CHANGELOG entry (the touch-action change for
  every figure is named there).

## What will hold this after it ships

- Pure tables: `parseGesturesDecl`/`parseEngagement`; `keys/wheel.ts`
  classification and conversions; `keys/touch.ts` (the touch rule table;
  touch sequences per figure state: tap, drag, a cancel before and after
  4 px, held press then second finger, drag then second finger, both lift
  orders, touches that meet); the reducer's cue and `leave`.
  Most risk is here, and it is cheap to test.
- `checkSketchTypes` tests for the contract cases (A1): wheel alone, pinch
  alone, the whole union, `msg: unknown`, each with and without the export.
- The B2 parity test: browser-recorded events replayed by `teaRun` reach the
  same model; and the aimed-pinch pointer test.
- `test/browser/mount.test.ts` with `FakeElement` for the listener rules:
  prevented or not per state and per Ctrl (the engaged wheel-only figure
  with Ctrl included), the touch rule per state, wheel cancelling a page
  start. `FakeElement` must dispatch `wheel` with `ctrlKey` and `deltaMode`;
  extend it if it does not.
- `examples:check` on `pan-zoom-tea` for replay.
- Browser checks on the map, not kept as tests: Chrome, Firefox and Safari
  on a Mac trackpad (a pinch zooms the map once per gesture and the page
  scale holds; a wheel-only figure leaves Ctrl-wheel to the page; Safari tab
  overview noted); an iPhone and an Android phone (walk 4 in both lift
  orders, the next swipe's destination, the engaged pill's "Done" at its
  rendered position followed by a swipe that scrolls the article, page
  pinch over a figure that does not take pinch), via `bin/browse` where it
  can and the field-probe skill where only a device can answer.

## Implementation order

1. A1: types, `parseGesturesDecl`, `parseEngagement`, loader and module
   threading; then the `Msg` regrouping, the migration note and hint, and
   the migration of every sketch in the repo; tests.
2. B1: events lines and aiming; B2: `gestureEventProblems` at `teaRun`,
   headless dispatch, transcript, `Runtime.wheel`/`pinch`, the parity test.
3. C1: `keys/wheel.ts`, with the ACKNOWLEDGEMENTS entry for d3-zoom.
4. C2: the wheel listener, engagement for wheel figures, cues,
   `tabindex="-1"`, wheel cancelling a page start; DOM tests.
5. C3: the touch rule (all figures), `cancelled` on `mouseup` (types,
   events lines, both runtimes), the engaged pill's `leave`, its pointer
   input and its wheel listener. Then run the desktop browser checks on
   `pan-zoom-tea`.
6. Device check for two touches under `pan-x pan-y`; then C4: `keys/touch.ts`,
   the held press and pinch tracking in `wireInput`, tap-only engagement for
   wheel figures; C5: "Done" on coarse pointers; the phone checks on
   `pan-zoom-tea`.
7. E: the example.
8. D: box threading, activity, chat tracker, instructions.
9. Docs: facts, produced files, fidelity pass; knowledge audit.

Before fixing paths: `pnpm --dir beebox layout-check` with stubs at
`keys/wheel.ts`, `keys/touch.ts` and `headless/gestures-decl.ts`.

## Rollout shape

Tests first per chunk, as listed. Revised: a breaking change to `Msg`.
Every sketch in this repo migrates in the change; box figures and scratch
sketches migrate lazily, when their type check fails with the hint (the box
card shows its "being updated" notice meanwhile). Events files and
recordings do not change. Other behaviour changes for existing figures: the
touch rule's page pinch and `cancelled` on a cancelled `mouseup`. Built pages in
`dev/canvas-loop-pages/` bundle their own canvas-loop and are unaffected until
rebuilt.

## Review record

Round 1, codex gpt-6.2-astra, plan mode: 11 findings, all accepted after
checking the cited code. Round 2 (verification and fresh findings), the
same engine: 7 fixes held, 4 partly; 7 fresh findings, all accepted.
Revision round (message categories), codex gpt-6.2-sol, plan mode: 7
findings, 6 accepted and 1 in part. See
`canvas-loop-wheel-and-pinch.review.md`.
