# Plan review record — canvas-loop wheel and pinch

Cross-model plan review of `canvas-loop-wheel-and-pinch.md`.

- **Round 1:** codex gpt-6.2-astra (`bin/cross-model-run --engine codex
  --hard`), plan mode. Prompt:
  `scratch/cross-model/canvas-loop-wheel-and-pinch.prompt.md`. 11 findings.
- **Round 2:** the same engine and model, verification plus fresh findings.
  Prompt: `scratch/cross-model/canvas-loop-wheel-and-pinch.r2.prompt.md`.
  Fixes 1, 4, 8 (merging and rounding), 9, 10 and 11 held, and 5 in intent;
  2, 3, 6 and 7 held only in part. 7 fresh findings.

Each finding was checked against the cited source before it was accepted.

## Round 1 adjudication

### 1. An engaged wheel-only figure claims Ctrl-wheel
**Verdict:** accepted. The draft's rule tested "pinch declared" and then
"wheel declared and engaged", so a Ctrl-wheel over an engaged wheel-only
figure fell into the second branch and was prevented. That contradicts the
settled opt-in rule. **Change:** the listener classifies Ctrl-wheel as pinch
first and returns when pinch is not declared, whatever the engagement
(track C); a DOM test covers the engaged case.

### 2. `touch-action` suppresses undeclared pinch and survives failure
**Verdict:** accepted. `pan-x pan-y` and `none` both exclude pinch-zoom
(MDN), and every figure has `none` today (`canvas-dom.ts:26`). **Change:** a
touch rule table derived from the declaration and the state: `pinch-zoom`
whenever the figure does not take pinch, `auto` while not running, removed at
teardown. Because this changes every figure, it is boxholder decision 2. The
fallback if two touches are cancelled under `pan-x pan-y` is left to the
boxholder rather than pre-chosen.

### 3. A phone pinch opens a card and can engage the map
**Verdict:** accepted. The map sets `moved: false` on `mousedown`
(`street-tea.ts:401`) and clicks on a still `mouseup` (`:420-424`); the
draft's synthetic `mouseup` on the second touch would open a card, a
successful pinch's primary lift would pass the tap rule, and lifting the
second finger first would let the first finger's moves through. **Change:**
pinch-declaring figures hold a touch's `mousedown` until it moves 4 px or
lifts; a second touch drops the held press; the whole sequence is ignored
until the last lift; only a tap engages a wheel figure. Tests cover both
lift orders.

### 4. Preventing Safari's gesture events suppresses the ctrl-wheel
**Verdict:** accepted on the reviewer's cited WebKit test (not re-read).
**Change:** the gesture events are not listened to; ctrl-wheel is the one
desktop pinch source; a Safari browser check confirms one zoom per pinch and
a steady page scale.

### 5. The map can receive every pinch and never zoom
**Verdict:** accepted. `zoomCam` snaps a small factor back to the current
level (`street-tea.ts:52-62`); the page script accumulates first
(`ui.js:111-117`). **Change:** the map is moved onto the messages after C3
and is the acceptance sketch; it multiplies scales in its model; its zoom
buttons keep the `zoom` command until the page-handle work, and the plan no
longer says those commands retire.

### 6. DOM focus alone, or a page start during scrolling, takes the wheel
**Verdict:** accepted in part. The page-start case is real: `watchActed`
counts `pointerdown`, `keydown` and `focusin` only (`engage.ts:62`), so a
reader wheeling during start-up could lose the rest of the scroll to
`focusQuietly`. **Change:** `wheel` counts as acting. Not changed: script
calls to `canvas.focus()` engage, as they do for keys; that is the host's
choice, and arming wheel-only figures would also stop `engage: "page"`.

### 7. The type contract catches one direction; `GesturesDecl` widens `use`
**Verdict:** accepted. Reproduced in the scratch `tsc` check: a widened
`update` without a declaration passes a plain contract, and method-typed
hosts enforce nothing. **Change:** the contract requires the whole
`Msg | GestureMsg` whenever any gesture is declared (so the annotated form
works), and adds the reverse rule (an `update` that accepts `GestureMsg`
requires the export). The CLI warning is dropped. The critical-gap note now
says the React figure and the playground skip the type check.

### 8. Merging changes a gesture's meaning and can record an unparsable line
**Verdict:** accepted. Merging pinches about different centres loses
movement, and opposite wheel deltas sum to a forbidden zero. **Change:** one
intent per DOM event, no rounding of `dx`, `dy`, `scale`; zero samples
dropped at the DOM; a parity test replays `eventsJSON()` through `teaRun`.

### 9. Mouse targeting moves the replay pointer
**Verdict:** accepted. `ScriptedPointer.msg` stores the aimed point
(`pointer.ts:28`). **Change:** gesture lines need both coordinates or a
target, and aim with `aimAt` without touching the pointer; a test covers the
sequence.

### 10. Checking at three call sites leaves `teaRun` unguarded
**Verdict:** accepted. `teaRun` is a package export (`exports/headless.ts:15`)
and already validates options at entry (`runner.ts:356`). **Change:** one
check at `teaRun` entry.

### 11. The engaged pill cannot take a tap
**Verdict:** accepted. Only the waiting pill has `pointer-events: auto`
(`figure.css:42`). **Change:** the engaged pill takes pointer input; the
phone check taps it at its rendered position.

## Round 2 adjudication

The partial verdicts on round-1 findings 2, 3, 6 and 7 are the same defects
as fresh findings 7, 2, 5 and 3 below, and are handled there.

### R2-1. An article swipe can act on an unengaged figure
**Verdict:** accepted. A wheel-only figure sent `mousedown` at once, and a
browser cancel became a `mouseup` (`canvas-dom.ts:50-58`): a click. A
wheel-and-pinch figure past 4 px could pan while the page scrolled.
**Change:** on an unengaged wheel figure the whole touch is held, and only a
confirmed tap reaches the sketch; a swipe or cancel sends nothing. Tests
cover a cancel before and after 4 px.

### R2-2. A short drag, then a second finger, still clicks
**Verdict:** accepted. A 4.1 CSS-pixel move rounds to 4 logical pixels and
the map's test is `> 4`, so its `mouseup` clicks. **Change:** `mouseup`
gains an optional `cancelled: true` for a pinch takeover and for a browser
cancel, recorded in events files; the map skips its click when it is set.
New boxholder decision 2.

### R2-3. The reverse type check misses one-variant handlers
**Verdict:** accepted. `Msg | WheelMsg` does not accept the whole union, so
an all-or-nothing test passes it. **Change:** each variant is tested on its
own; `unknown`/`any` parameters are skipped; fixtures cover each case. The
message names the export, since boundary errors carry no line
(`sketch-types.ts:221`).

### R2-4. Degenerate scales and direct runtime calls
**Verdict:** accepted. Distance `0 → 10` gives `Infinity`, written as
`null` by JSON. **Change:** `Runtime.wheel`/`pinch` validate at enqueue
(declared, finite, non-zero, positive non-unit scale), and the tracker
restarts its baseline after touches meet.

### R2-5. A wheel-only page misses the early scroll
**Verdict:** accepted. `attachSketch` installs the early watcher only for
keys (`mount.ts:118`). **Change:** it installs it for keys or the wheel; the
trust text now names a page script's focus as a host choice.

### R2-6. The pill breaks wheel routing and tap recognition
**Verdict:** accepted. A wheel over the engaged pill targets the overlay, a
sibling of the canvas (`overlay.ts:71`). **Change:** the overlay gets the
same wheel listener; on a wheel figure the pill acts on a confirmed tap.

### R2-7. The touch table reopened a settled rule; stopped figures
**Verdict:** accepted. **Change:** page pinch over a figure that does not
take pinch is stated as settled, not a decision; every row's not-running
value is `auto`. A boxholder decision is needed only if the device check
shows the unengaged wheel-and-pinch row cannot work.

Not changed: the reviewer's citation drift in the scratch map files comes
from another agent editing them; the plan now cites them by function name.

## Also changed after review

The reviewer suggested cutting the `keys/` → `engage/` move; cut. The new
helpers live in `keys/`.

## Revision round: message categories

Codex gpt-6.2-sol (`bin/cross-model-run --engine codex`), plan mode, on the
"Message categories (revision)" section. Prompt:
`scratch/cross-model/wheel-pinch-msg-categories.prompt.md`. 7 findings.

1. **The card hides the migration pointer.** Accepted in part. The hint's
   `was removed:` form makes the card show "This figure is being updated",
   as for a removed View call; that is the established path for a figure
   written for an earlier canvas-loop, and `bbx figure run` prints the
   line. **Change:** the figure instructions' "being updated" paragraph
   names the note, and a beebox test checks that an unmigrated figure's
   `removed` line names `canvas-loop-msg-categories.md (box-docs)`. Not
   changed: the learner's notice.
2. **The hint misses `Extract<Msg, {type: "mousedown"}>` and single
   quotes.** Accepted. **Change:** both quote styles; a source fallback for
   a file whose errors name no old type; a test of the `Extract` case.
3. **Keys replay contradicts "keys only if declared".** Accepted:
   the rule is the page's. **Change:** plan, note and `Msg` comment qualify
   it.
4. **`Extract` by key phase is `never`.** Accepted. **Change:** `KeyMsg` is
   two members.
5. **Translate after click counting; phase in diagnostics.** Accepted; the
   checkpoint already translates after `pointerDetails`, and the unhandled
   fold keys on kind and phase. **Change:** `UnhandledMsgError` names the
   phase.
6. **`default: return model` fails the lint.** Accepted. **Change:** the
   note and the plan say to name ignored kinds in grouped cases.
7. **Track E, order, rollout and audit still name the scratch map and the
   old types.** Accepted. **Change:** those sections revised.

## Residual risks for the boxholder

- Whether two touches under `pan-x pan-y` reach the page as two pointers on
  iOS Safari and Android Chrome: unverified; a device check gates the touch
  chunk.
- Safari behaviour rests on cited WebKit sources, not a device run yet.
- `cancelled` on `mouseup` is a small change to a message every sketch
  receives (decision 2 in the plan).
- Further rounds would be verification only, per the cross-model rules.
