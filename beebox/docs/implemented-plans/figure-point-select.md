---
title: "Select a point in a figure, with the figure's state"
status: implemented
workstream: figure-point-select
issues:
  - ../../../issues/closed/features/2026-11-24-comment-on-a-figure-with-its-state.md
---
# Select a point in a figure, with the figure's state

A person turns on select, clicks inside a dapple figure, and the chat message
carries the figure, its state at the press, the point, and the named drawings
under the point. The agent that reads the message runs one command to get a
picture of that state with the point marked. codapple already works this way;
this plan brings the behavior into Bee Box.

**Issues addressed:**
[comment on a figure with its state](../../../issues/closed/features/2026-11-24-comment-on-a-figure-with-its-state.md).
Read and left open:
[figure card features](../../../issues/features/2026-12-20-dapple-features-the-figure-card-could-surface.md)
(this plan uses `recording()` but adds no transport and no embed at a moment),
[a view cannot drive a figure](../../../issues/features/2026-11-28-view-cannot-drive-an-embedded-figure.md),
[one chosen frame from `cli run`](../../../issues/closed/features/2026-12-10-dapple-cli-run-cannot-write-one-chosen-frame.md),
[a visual crop with a selection](../../../issues/features/2026-11-06-selection-visual-sharing-mode.md)
(a figure no longer needs it; charts, images and layout still do).
Searched `issues/` for "figure", "selection", "recording", "replay".

## Design

### Situations

- When Juni is on a lesson card and a moon in the orbit figure passes behind
  the planet, they want to ask "why is it dark here?" by pressing on the moon,
  so the answer is about that moon at that moment and not the figure at rest.
- When Priya has set a tray figure to three sugars and a label overlaps a cup,
  they want to press the overlap and say "fix this", so the agent sees the
  overlap without Priya describing how to reach it.
- When Tomas dictates on a phone while looking at a figure in a chat reply,
  they want to tap a spot and keep talking, so "this bit" has a referent.
- When Wren is playing with a figure and has not turned on select, a press is
  play. Nothing is attached and nothing about it changes.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Asking about a moment | show | the existing Select button; a pill in the composer | none beyond the press |
| Reporting a defect | show | the same pill, then the sent message | none |
| Tapping on a phone | show | one tap attaches, as a click does | none |
| Playing | quiet | the figure | none |

There is no new control. The pill reads "Point in Orbit, on moon". Opening it
shows the card, the point, the state in plain terms, and the host card.

### Spirit

- **Serves:** *You should be able to see the gears.* The pill shows the person
  the same state line that the agent gets.
- **Risks:** *Feedback is everywhere, and it's not all commands.* A state line
  beside the person's words could read as something they said. The guard: it is
  in attributes of the selection element, and the agent is told that the page
  recorded it.

### Trust

Shows only. The box takes no action on a point; the person still sends the
message.

### When it goes wrong or does nothing

- The inputs are over the limit: the point still attaches, with no render
  command. Its state line says why.
- The save fails: the point is already attached. The page says "The figure's
  state could not be saved", and the render command says that no file is there.
- The figure is p5, three.js or d3: the point attaches with "state not
  recorded (three figure)".
- The figure has not started or has failed: the point attaches with "state not
  recorded (the figure was not running)".
- The installed iOS app is older than this change: the page says "Update the
  Bee Box app to point at a spot in a figure." Nothing attaches.

### Walkthrough

Juni reads `/_content/courses/Tides.doc.card`, which embeds
`![Orbit](/_content/figures/Orbit.figure.card?speed=2)`. They press Select, then
press the moon. The figure does not react. The composer shows "Point in Orbit,
on moon". They type "why is it dark here?" and send. The agent reads the
message below, runs the command, opens the image, and answers.

```
<typed user="Juni"><user-selection ref="/_content/figures/Orbit.figure.card"
 pos="point 300,200 in a 640×400 figure; on moon, inside planets" embed="speed=2"
 host="/_content/courses/Tides.doc.card" host-pos="body; heading: Eclipses (#eclipses); ~line 12"
 state="tick 240, playing; speed=2; seed 42"
 render="bbx figure run --at _tmp/chat/0b6c…/figure-state.json">Point in Orbit, on moon</user-selection> why is it dark here?</typed>
```

What is left behind: the message in the transcript, and a file under `_tmp/`
that the weekly sweep removes.

## Smallest fix and budget

The smallest fix: read `aria-description`, add the coordinates to the `pos`
string, and stop. The agent would then know where but not when, and could not
render it. That fails the request ("the agent should be well aware how to make
a screenshot of that state").

| Part | Source and tests | Authored docs | Generated |
|---|---|---|---|
| dapple: `pointAt`, `mark` | 150 | 25 | 20 |
| Web capture, store, message | 700 | 0 | 0 |
| `bbx figure run --at` | 300 | 0 | 0 |
| iOS | 200 | 0 | 0 |
| Agent guidance, contract, audit, stale docs | 0 | 200 | 40 |
| **Total** | **1,350** | **225** | **60** |

Under 2,000. Spread: `AddSelectionInput` is built at 5 places and
`SelectionItem` at 3; the new field is optional on both, so text selections
do not change.

## Stated preferences this plan trades against

- The boxholder: "If I click select, and click in a dapple figure, it should
  share the figure and its state (and the agent should be well aware how to
  make a screenshot of that state). Oh and of course the coordinates where I
  clicked."
- "Note if the figure is embedded in a card, the agent should get both the
  figure and the information on where it was embedded."
- "We'll just do single point selection in beebox."
- "You can update the ios app." The data goes in real fields.
- "it would be cool to include named drawing information, yes."
- "you can modify dapple as well (codapple shouldn't be affected)". Every
  dapple change is an addition; codapple's own checks run against it before
  the push.
- Bias toward strict: the server validates the state file on write, and the
  CLI validates it again on read.
- Minimal invented concepts: a figure point is a selection, not a new kind of
  attachment.

## What already exists

- **Select mode**, `beebox/src/frontend/src/components/SelectionCapture.tsx`:
  the innermost capture owns a click (`ownsSelection`), a mouse click attaches,
  a touch tap confirmed. Reused, without the confirmation.
- **The mount handle**, `dapple/src/browser/mount-handle.ts`:
  `recording: () => FigureRecording | undefined`, `paused`, `params`, `tick`.
  Reused.
- **Replay from a recipe**, `momentPlan` in
  `dapple/src/headless/moment-plan.ts`, exported from
  `dapple/src/exports/headless.ts`. Reused; this is what
  `dapple run --moment` runs.
- **Hit testing**, `HitScenes.at` in
  `dapple/src/browser/runtime/hit-scene.ts`. Internal; exposed by track 1.
- **An overlay recorder** for `--outline` and `--hits` in
  `dapple/src/headless/scene/surface.ts`. The mark draws through it.
- **The upload area** `_tmp/chat/<batch>/`, swept whole a week after its
  newest file (`beebox/src/core/housekeeping.ts`, `sweepWholeDirs`). Reused, so
  the sweep needs no change.
- **codapple** (`~/src/codapple`): the state shape, the 2 MB limit and the
  wording. Modelled on, not shared: its server, journal and marks differ.

## Prior art (external)

codapple is the boxholder's own project, so it needs no acknowledgement entry.
One external premise: React 17 and later attach capture listeners at the root
container, so a React capture handler runs before a native capture listener on
a descendant element. Track 2 depends on this order; its first test proves it.

## Ontology

- **Selection** (`SelectionItem`, `serialize.ts`): what the person attached.
  Existing. It gains an optional `figure`.
- **Figure point** (`FigurePoint`, new, `beebox/src/shared/figure-point.ts`):
  the `figure` field of a selection. Where in a figure, what was under it,
  where the figure was embedded, and the state in words. It is small and
  crosses the iOS bridge. It is not the recording.
- **Figure state file** (new): the full replay recipe and the point, one JSON
  file. Identified by its box path. A figure point refers to it by
  `stateFile`. It is not a card and not storage.
- **Recording** (`FigureRecording`, dapple): existing. The state file holds one.
- **Host**: the card or chat the figure is embedded in. The figure card itself
  is never its own host.

```ts
interface FigurePoint {
  x: number; y: number;            // the figure's own units; CSS pixels for a non-dapple figure
  width: number; height: number;   // of the figure, in the same units
  targets: string[];               // named drawings under the point, innermost first
  embed: string;                   // the embed's query string, "" for none
  host: { ref: string | null; position: string } | null;  // ref null: a chat reply
  state: string;                   // "tick 240, playing; speed=2; seed 42", or why there is none
  stateFile: string | null;
}
interface FigureStateFile {
  version: 1; card: string; embed: string; savedAt: string;
  point: { x: number; y: number };
  recording: { seed: number; at: number; exact: boolean; params: Scalars; inputs: InputLine[] };
}
```

## Tracks / scope

### Track 1. dapple: what is at this event, and a mark on the image

- **What.** `MountHandle.pointAt(event)` returns `{ x, y, width, height,
  targets }`, or `undefined` before the figure runs or when the event is
  outside the canvas. `teaRun` takes `mark: Vec2`. The mark is an open ring
  with four ticks, white under red, so the thing pointed at stays visible in
  the middle. There is no CLI flag: Bee Box calls `teaRun`.
- **Why.** Without it Bee Box would copy the coordinate conversion and could
  not reach the hit test at all.
- **Direction.** Coordinates are whole units, as the figure's own `mousedown`
  gets them (`coords` in `canvas-dom.ts` rounds), so the names under the point
  are the names that a press there would hit. codapple's 0.1 is not used.
- **Vocabulary lock-ins.** `pointAt`, `mark`.
- **Depends on.** `HitScenes.at(point: Vec2): Hit` returns `{ target, targets }`
  for "the scene of the state at the end of tick N−1" (`hit-scene.ts` header).
  Read. `capture` appends overlay nodes to the scene that it renders
  (`surface.ts`, `const drawn: Scene = { ...rec.scene, children: [...] }`).
  Read.
- **First chunk.** `pointAt`, its test, `mark`, its GPU test, facts and
  changelog, in a separate worktree of `~/src/dapple`. codapple's typecheck and
  unit tests run against that worktree. Then push and `bin/dapple-update`.

### Track 2. Web: capture the point

- **What.** `FigureMount` registers its mount element with the card, the embed
  params, and the dapple handle once there is one. `SelectionCapture` looks up
  the figure around a pressed element.
- **Direction.**
  - Registry: `lib/figure-point/registry.ts`, a `WeakMap<Element, …>`. The
    dapple handle comes from `wrapDappleLib`, which already sees the return
    value of `mountFigure`, so a factory that returns nothing still works.
  - **The press is the moment.** `onPointerDownCapture` reads
    `pointAt` and `recording()` and holds them. The click uses what was
    held. The state is read once and never
    again at send.
  - **The drawing does not hear it.** React's capture handlers run at the root
    container, before the canvas's own listeners. The capture that owns the
    press stops `pointerdown`, `pointermove` and `pointerup` there when they
    land on a figure's drawing, and prevents the default of `mousedown` so
    that the canvas is not focused (focus engages its keys).
  - **Only the drawing captures.** A press on a control that the figure puts
    outside its canvas (sliders, Play) goes through and works as it does with
    select off. A button or card that lies over the canvas is part of the
    picture.
  - **Host.** `FileView` provides its path and its parent's path in a React
    context. The figure's host is the path of the view that embeds it, through
    any number of nested cards. An embed with no parent view is in a chat
    reply, and its `ref` is null. A figure on its own page has no host. The
    position in the host comes from the capture that belongs to that host; a
    nested card without its own capture gives an empty position.
  - One tap attaches, as a click does; there is no confirmation in select mode
    (boxholder, 2026-12-21). A tap is less exact than a mouse, so the point
    carries `tapError`, half a fingertip in the figure's units, and `pos` says so.
  - A cancelled press, a new press or a remounted figure drops the held state.
- **Non-dapple figures.** The point is in CSS pixels of the mount, with its
  size, and the state line says that no state is recorded.
- **First chunk.** The registry, the press capture and the shield, with the
  DOM tests below.

### Track 3. Web and server: keep the state, write the message

- **What.** The page picks the file's id, attaches the selection at once with
  the path, and saves behind it. tRPC `figurePoint.save` takes the id and a
  `FigureStateFile` without `savedAt`, validates it, and writes
  `_tmp/chat/<id>/figure-state.json`. Attaching after the save would let the
  point land in the next message or at another place in the dictation.
- **Limit: 2 MB** of serialized inputs, as in codapple. Over it the page saves
  nothing and gives no render command, and the state line says "the recording
  of what was done to the figure is too long to keep (2,400 KB)". A replay
  without the inputs would show some other state. The server refuses a body
  over the limit.
- **A figure built by its factory.** When the factory passes its own module,
  the state line says that the render may differ, since the CLI runs the
  entry's named exports.
- **Kept a week**, like every chat attachment. After that the message still
  says the tick, params and seed, and the command says that the file was
  swept.
- **Message.** `renderSelection` writes `embed`, `host`, `host-pos`, `state`
  and `render`. A state that is one tick late says so in `state`. Param values
  are put on one line and cut at 80 characters. The existing pill and
  session-text parsers accept unknown attributes
  (`user-message-text.tsx`: `<user-selection\b([^>]*)>`; `session-text.ts`:
  `<user-selection\b[^>]*>`), and `escapeAttr` escapes `>`.
- **Pills.** The composer popover and the sent pill's title show the state and
  the host. The label has no quotation marks, since it is not a quote.

### Track 4. `bbx figure run --at <file>`

- **What.** Renders the state in a state file with the point marked, and
  prints the image path.
- **Direction.** The card comes from the file. The child builds a recipe and
  passes it to `momentPlan`, which supplies seed, params, clock, motion, inputs
  and length. It adds one `snapshot` at the end, labeled `point`, and prints
  only that image. A figure can ask for snapshots of its own; those stay in the
  transcript. The card's `inputs.json` and param defaults are
  not used: `recording.params` already holds what the figure started with.
  `--at` refuses a card argument, `--inputs`, `--ticks`, `--params`, `--date` and
  `--every`. `--out` works,
  so an agent can render the same point before and after an edit and run
  `bbx figure diff`.
- **Time.** Replay cost 2.2 ms per tick for `dapple/src/examples/creature`
  (20,000 ticks in 44 s on the dev machine). A figure left playing for 10
  minutes is 36,000 ticks and would pass the 60 s default. With `--at` the
  default becomes 60 s or 10 ms per tick, whichever is longer, up to 10
  minutes. `--timeout` still wins.
- **Output notes.** Up to one tick late when `exact` is false, and that the render uses
  the figure's code as it is now.

### Track 5. iOS

- **What.** A new V2 command kind, `add-figure-selection`, whose payload is the
  selection with a required `figure`. `DraftSelection` and
  `NativeEmissionSelection` gain an optional `figure`.
- **Why a new kind.** Installed builds decode `add-selection` in V1 and V2 and
  would drop an unknown `figure` field and still accept. An unknown kind fails
  the whole decode and gives a rejection (`ChatWebView.swift`,
  `receiveComposerCommand`: `"The native composer command was malformed."`).
  The page turns that rejection into the update message.
- Text selections stay on V1.
- An old draft has no `figure` key and decodes to nil. The web parser reads an
  absent `figure` as none and refuses a malformed one. Swift leaves out nil
  fields, so an absent `host` or `stateFile` reads as null.
- Accepted: if the web app is rolled back while a figure point waits in a
  native draft, the old page drops `figure`. The label and the card ref remain.

### Track 6. What the agent is told

- The Selections section of `prompts.ts` gets a short paragraph and the
  example. It covers: the page recorded `state`; run `render` before acting on
  "this", "here" or "now"; `paused` means that the person stopped on that
  picture; and what `host` is.
- The figure instructions and the `bbx figure` reference get `--at` and its
  three limits: current code; one tick late; a factory that builds its own
  module can differ.
- A knowledge audit, `chat-figure-point-selection`.

### Track 7. Docs left stale by dapple's move

The boxholder asked for these mid-work. dapple left the monorepo and changed
its renderer and doc names. Live docs still said otherwise (fixed in 33c09e13e): root `AGENTS.md`
called it a "Canvas2D sandbox" with a "gallery loop"; open issues cite
`dapple/TEA.md`, `dapple/BRUSHES.md`, `frame-recorder.ts` and `shared-gpu.ts`; a
knowledge audit cites a topic file that is gone. Fix the live ones. Dated
records stay as written.

## Could this be simpler?

- **Save the frame's pixels at the press.** The plan review proposed this as the
  source of truth, since a WebGPU frame can lag the state by one frame.
  Declined: it adds a canvas readback and a second artifact, and codapple works
  without it.
- **Send the figure's pixels instead.** A PNG at the press needs no replay, no
  CLI change and no dapple change. It fails on "the figure and its state": the
  agent could look but could not step, re-render after an edit, or see what
  reached that state.
- **Put the recording in the message.** No store and no route. One drag is
  hundreds of lines, and the message is read by a model every turn.
- **Omit `embed` and `host` from the message** and keep them in the file. The
  boxholder asked for the host by name, and the agent often needs it without
  rendering.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The press reaches the figure and changes its state | planned | shield | silent without the test |
| The figure plays on between press and click | planned | state held at press | silent without the test |
| Saving fails or hangs | planned | attached already; notice; the command says no file | clear |
| Recording over 2 MB | planned | no render command, say so | clear |
| The factory mounts another module | planned | said in the state line | clear |
| The figure takes snapshots of its own | planned | only `point` is printed | clear |
| State file swept | planned | the command names the sweep | clear |
| Figure code changed since | no: any edit does this | stated in output and guidance | clear |
| The edited figure refuses a recorded input | planned | dapple's error is printed | clear |
| Old iOS app | planned | new kind is refused | clear |
| The card moved after the message | planned | "no such card" names the path | clear |
| A param value holds markup or newlines | planned | escaped, one line, cut | clear |

No critical gap.

## Agent-flow / user-flow edge cases

Walk in: Select (`nav.tsx` `PointSelectionButton`) → press
(`SelectionCapture`, `onPointerDownCapture`) → click (`choosePoint`) →
`figurePoint.save` → `onAddSelection` (`FileView/view.tsx` `handleCapture`, or
`TranscriptSelection`) → the sink (`use-companion-selection.ts`) → the web
draft (`selections.ts`) or the native command → send (`chat-assemble.ts` →
`applySelections`) → the agent → `bbx figure run --at`. Voice uses the same
sink. Way out: removing the pill drops the reference, and the sweep removes the
file.

- **Wrong tag / wrong field:** ADDRESSED. `ref` is always the figure; `host` is
  the page around it.
- **Stale ref:** ADDRESSED, in the failure table.
- **Two agents touching the same card:** not reached; nothing writes a card.
- **Hand-edit drift:** the CLI validates the file.
- **Fabricated free-form value:** ADDRESSED. The page writes the state line; the
  agent is told whose record it is.
- **Validation error UX:** ADDRESSED. Refusals name the file and the field.
- **Partial migration:** ADDRESSED. New web with old app is refused with a
  message; old web with new app never sends the kind.
- **Stored state that never clears:** ADDRESSED. The sweep clears it.

## NOT in scope

- Arrows, areas, paint, labels, several points in one press: the boxholder
  chose single points.
- A link in the sent message that puts the live figure back at that state:
  codapple has it; not asked for here.
- Pausing the figure while select mode is on: it would change what the person
  is pointing at. The press fixes the moment.
- State for p5, three.js and d3 figures: they have no replayable run.
- Showing the point on the live figure after it is attached.
- The conversation strip above the chat: it has no selection today.

## Open design questions

None block a chunk. One lean to revisit after use: a week of retention. If
people return to older messages, keep small recordings longer.

## Knowledge audits

`chat-figure-point-selection`: given the message above, say what was pointed
at, how to see it, and that the state is the page's record.

## What will hold this after it ships

- DOM tests on `SelectionCapture` with a registered fake figure.
- Pure tests on the shared schema, the state line and `applySelections`.
- A `run-one` test that a recording with a param change and a press replays to
  the same model, read through `summary`.
- Shared fixtures for the bridge, read by the web tests and by XCTest.
- One browser check of the whole path, kept as an exhibit, not as a tier.

## Implementation order

1. Stale docs (track 7).
2. dapple `pointAt` and `mark`; codapple check; push; `bin/dapple-update`.
3. Shared schema, `bbx figure run --at`.
4. Save route and store.
5. Web capture and shield; message; pills.
6. iOS, fixtures, contract doc.
7. Agent guidance and audit.
8. Browser and simulator checks, the exhibit, cross-model review.

## Rollout shape

Tests are written with each chunk; done means they pass. There is no data
migration. The box deploy and the app build can ship in either order.

## Review of the build

codex gpt-6.2-sol reviewed the diff. These findings changed the work:

- `pointAt` tests the image on screen. A paused figure redraws for a param
  change before the tick its input hits use.
- The host position skips the headings and paragraphs of other cards embedded
  in the host.
- Letting go over a control beside the drawing cancels the selection.
- The hover check reads the handle's seed, not a copy of the recording.
- The sent pill's tooltip names the host.

Two were not changed:

- A message can reach the agent before the state file is saved. The CLI's error
  says to try once more. Holding the send would delay every message for a gap
  that a new turn normally covers.
- A figure hears the pointer leave its canvas in select mode. The pointer did
  leave, so the figure's hover state stays right.
