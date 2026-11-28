---
title: "canvas-loop page handle: setParam and trigger for a cli page's own script"
status: implemented
workstream: canvas-brushes
issues: []   # the originating issue has other open parts; see "Issues addressed"
---
# canvas-loop page handle: setParam and trigger for a cli page's own script

A `cli page` page mounts its figure and drops the handle `mountSketch` returns,
so script added to the page could drive the figure only by faking input events
on the param panel's inputs. This small API change keeps that handle on the
figure's element. The full template is trimmed to the sections that apply.

**Issues addressed:** `issues/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md`,
the "supported page-side handle" question. That issue stays open for its other
parts (panel `aria-label`s, fullscreen from the sketch, re-raster on zoom).

## Design

No design section: a developer-facing page API; no box surface changes.

## What already exists

- `mountSketch` returns `MountedSketch` with `setParam`, `trigger` and
  `dispose` (`canvas-loop/src/browser/mount.ts:256-271`). Its `setParam`
  refuses a value off a whole-number step at once, then queues the call until
  the figure runs (`mount.ts:398-409`); `Runtime.setParam` refuses an unknown
  name or a mismatched value, and clamps a number, when the call reaches it
  (`engine.ts:198-206`, `sanitizeParamChange`). Its `trigger` refuses an
  undeclared trigger at once (`mount.ts:410-418`).
- `livePage` called `mountSketch(host, {…})` and dropped the result
  (`canvas-loop/src/browser/live-page.ts`, before this change).
- `Runtime.setParam` and `Runtime.trigger` push onto the same pending queue as
  pointer and key input (`src/browser/runtime/engine.ts:198-210`);
  `#flushPending` records each as a `{ frame, type, … }` log entry and streams
  it to `onEvent` (`engine.ts:310-323`). So a host call that passes those
  checks is recorded as a panel edit is: a `param` or `trigger` line stamped
  with the frame it applied on, which the events-file parser accepts
  unchanged. A refused call records nothing.

## Decision

- Only the live page exposes the handle. Other hosts call `mountSketch`
  themselves and already hold its result (a box figure's default export).
  `<SketchFigure>` calls `attachSketch`, not `mountSketch`, and takes params
  through its `params` prop.
- Shape: the `.cl-figure` element gets a non-writable `figure` property, a
  frozen `{ setParam, trigger }` (type `PageFigure`, `live-page.ts`). `dispose`
  is left out: the page owns the figure's lifetime.
- The element then dispatches a bubbling `cl-figure-ready` `CustomEvent` whose
  `detail` is the same object. Both happen as the figure mounts, before it
  runs; calls made then wait, as `mountSketch`'s own handle does. A script that
  runs earlier listens for the event; one that runs later reads the property.
  The event says the handle exists, not that the figure runs: the figure can
  still fail to start (no WebGPU), and calls then do nothing.
- Recording and replay: unchanged and stated in the doc. A host call that
  passes its checks is a `param` or `trigger` event like a panel edit.

`livePage` itself has no unit test (it reads `location`, `document.body` and
timers); its wiring was checked once in a real browser on a `cli page` build
of the orbit example: `.cl-figure`'s `figure` had exactly `setParam` and
`trigger` and was frozen.

## Could this be simpler?

A `window` global would also work, but would not say which figure it drives.
The property on the element plus one event is the smallest shape that serves
a script running either before or after the page's module script.

## What will hold this after it ships

`canvas-loop/test/browser/live-page.test.ts` mounts a figure in the fake DOM,
exposes the handle, checks the bubbling event and the frozen two-method
object, and checks that a page `setParam` and `trigger` reach `onEvent` as
`param` and `trigger` entries. The fact `live-page-handle`
(`canvas-loop/facts/embed-html.yaml`) is the doc.

## NOT in scope

- An `aria-label` on panel inputs: a separate gap in the same issue.
- A ready signal for "frame 0 is on screen": no caller needs it yet.
