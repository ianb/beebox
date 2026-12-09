---
title: "dapple fullscreen: a figure control and a full-view page mode"
status: superseded
workstream: canvas-brushes
issues:
  - ../../../issues/features/2026-11-24-box-fullscreen-container.md
---
# dapple fullscreen

Superseded on 2026-11-24 before implementation. The boxholder judged fullscreen a box feature: a container that can go fullscreen, whose children are responsive. See `issues/features/2026-11-24-box-fullscreen-container.md`. The letterbox design and the review findings below carry over to that work.

A dapple figure can be shown only inside its page today. This plan adds two ways to show just the sketch, as large as the screen allows: a fullscreen button on the figure (the browser's Fullscreen API), and a `?full` mode of the live page (`cli page`) and of exhibits built on it, where the sketch fills the window.

**Issues addressed:** none. Searched `issues/` for "fullscreen", "full screen" and "full-screen": the hits are iOS orientation, mobile modals, lightbox and capture items, none about figures.

## Design

No design section: this is a viewing affordance on dapple's own figure and dev page. With the default this plan takes (`fullscreen` off in `mountSketch`), it changes no box card, surface, record or agent behavior. Turning it on for box figures would add a button to every dapple box figure; that is a decision for the boxholder (Open design questions), and if taken it gets a bbx-design pass first.

## Smallest fix and budget

Smallest fix: the `?full` page mode alone (Track 3). It needs no browser permission and covers the boxholder's case (an exhibit shown full window).

Chosen design, three tracks:

1. An internal helper `fullscreenButton(figure, canvas)` in `canvas-dom.ts` and the CSS that letterboxes the stage when the figure (`.dapple-figure`) is the fullscreen element.
2. `mountSketch({ fullscreen })` and the React `<SketchFigure fullscreen>` prop use it, default off. The live page turns it on in its normal view. Box figures can turn it on through the existing option pass-through.
3. `?full` in `livePage`: no nav, no cost line, no panel; the stage fills the window.

Estimate (additions plus deletions): source and tests about 280 lines (helper and CSS 80, mount and React 40, live page 45, tests 115); authored docs about 40 lines (`dapple/docs/embed-html.md`, the live-page section of `dapple/README.md`); generated output none. Not a BIG CHANGE.

Spread of what changes: `MountSketchOptions` (`dapple/src/browser/mount.ts:190`) gains one optional field; its callers do not change. `buildShell` (`canvas-dom.ts:118`) keeps its signature. `livePage` keeps its signature.

## Stated preferences this plan trades against

- Boxholder, 2026-11-23: "Seems like we should have some fullscreen options built in too, to make that pattern easy."
- Memory "Minimize invented concepts; prefer primitives": use the Fullscreen API, the `:fullscreen` pseudo-class and a URL query flag. No new registry, attribute or sketch-contract field.
- Engineering principle 6 (right-sized defensiveness): a browser without the Fullscreen API gets no button. No fake-fullscreen fallback is built for it.
- Engineering principle 13 (a control shows the state the system is in): the button's label follows `fullscreenchange`, not the click, so Escape, the browser's own exit and a refused request all leave it true.

## What already exists

- **The stage.** `canvas-dom.ts:118` `buildShell` makes `.dapple-figure > .dapple-stage > canvas`. The stage width is set inline: `canvas-dom.ts:126` `stage.style.width = fillWidth(size);`, and `density.ts:47` `return \`min(100%, ${aspect * 90}svh)\`;`. The canvas keeps its shape by `canvas-dom.ts:130` `canvas.style.aspectRatio = \`${size.width} / ${size.height}\`;`. Reuse: the figure (`.dapple-figure`) is the fullscreen element, and the stage inside it is fitted and centered. The fullscreen element itself cannot be the fitted box: the Fullscreen standard's UA style sheet (https://fullscreen.spec.whatwg.org/#user-agent-level-style-sheet-defaults) gives it `width: 100% !important; height: 100% !important; margin: 0 !important`, which an author rule cannot beat. The stage holds the over-canvas inputs and the lost-device notice, so it must keep exactly the canvas's box.
- **Resize and pixel ratio.** `visibility.ts:62` `new ResizeObserver(onResize)` observes the canvas; after `RESIZE_SETTLE_MS = 150` (`visibility.ts:14`) it calls `resized`, which runs `start.ts:197` `const ratio = fitRatio({ size: opts.size, shown });` and redraws at the new ratio when it moved more than 2%. `fitRatio` caps at `MOST_PIXELS = 6_000_000` (`density.ts:20`) and `MOST_SIDE = 4096` (`density.ts:22`). Reuse as-is: entering fullscreen is a resize. Example: a 960×600 sketch on a 1728×1117 CSS-pixel screen at density 2 is shown about 1728 px wide, so it wants ratio 3.6; the 6 MP cap gives `sqrt(6e6 / 576000)` = 3.23. This is computed from the code, not measured. The Track 2 browser check runs at 1440×800×2, below the cap: it expects a 1280×800 stage and, after the 150 ms settle, a 2560×1600 backing store.
- **Input coordinates.** `canvas-dom.ts:101-102` `function coords(...)` / `const rect = canvas.getBoundingClientRect();` scales by the logical size over the shown rect. Reuse as-is, on one condition: the canvas box must be the letterboxed picture, not the whole screen. That is why neither the canvas nor the stage is the fullscreen element. A fullscreen `<canvas>` gets the UA style `object-fit: contain` over the whole screen, and its `getBoundingClientRect` would include the bars. A fullscreen stage would be forced to the whole screen and the canvas inside it, at its aspect ratio, would overflow: a 960×600 sketch on a 1440×800 viewport would get a 1440×900 canvas at y = −50, and a click at (400, 200) would map to logical (267, 167) instead of (240, 150). (Reviewer's trace, re-derived from `coords` and the UA rule.)
- **Over-canvas inputs.** `controls.ts:270` `const shownWidth = this.#stage.clientWidth;` scales the inputs from the stage width on each sync. A resize invalidates the runtime (`visibility.ts`, `runtime.invalidate()`), the redraw reports placements, and `mount.ts` `onPlace` calls `overlay.sync`. Reuse as-is.
- **Panel and transport.** `mount.ts:343` `shell.container.append(panelHost);` and the transport are children of `.dapple-figure`, beside the stage. In fullscreen the CSS hides every child of the figure except the stage. That is the lean in Open design questions; showing them later is a CSS change.
- **Box figures.** A box figure's sketch calls `lib.mountSketch(mount, opts)`. The beebox wrapper passes every option through except two: `beebox/src/frontend/src/lib/figure-dapple.ts:113` `const { inspect: _inspect, gpu: _gpu, ...sketchOpts } = opts;`. So a new `fullscreen` option reaches box figures with no beebox change when a box sketch passes it. The helper itself is not exported: exporting it would add it to the public browser API and to the `lib` object a box sketch receives (`FigureMount.tsx:81`, `const { attachSketch: _attachSketch, ...lib } = await import("@ianb/dapple/browser");`).
- **React.** `dapple/src/react/SketchFigure/figure/view.tsx` renders `<canvas className="dapple-canvas" style={display}>` straight inside `.dapple-figure`, with no stage; its width comes from `figure-internals.ts:45` `return { width: fillWidth(deps.canvas), height: "auto", aspectRatio };`. No DOM change: the React figure has no over-canvas inputs, so its canvas is the fitted box. The `.dapple-figure` div is the fullscreen element, and the CSS fits its direct `.dapple-canvas` child. Wrapping the canvas in a stage only when the prop is on would move the canvas to a new parent when the prop toggles; React would replace the node while the attach effect (`view.tsx:198`) still holds the old one. The beebox frontend uses `SketchFigure` only in a comment (`ThemeStudioHarness/specimens.tsx:41`); it is a published-package surface.
- **Live page.** `live-page.ts:20` `const query = new URLSearchParams(location.search);` already reads `?s=`, and the nav loop then mutates that same object (`query.set("s", entry.key);`), so after the loop it names the last sketch, not the chosen one; `live-page.ts:40` `document.body.append(nav, costs, errors, host);`; `live-page.ts:59` `panel: true,`. Its CSS is `page-build.ts:18` `LIVE_PAGE_CSS`, with `main { padding: 8px 16px 16px; }` (`page-build.ts:26`).
- **Fullscreen elsewhere.** Searched `dapple/src` and `beebox/src/frontend/src` for "fullscreen" (case-insensitive): dapple has none; beebox has `ModalDialog` `layout="fullscreen"` (a full-viewport dialog, not the Fullscreen API) and `allowFullScreen` on a video iframe. Nothing to reuse.

## Prior art (external)

- Fullscreen API: `Element.requestFullscreen()`, `document.exitFullscreen()`, `document.fullscreenElement`, `document.fullscreenEnabled`, the `fullscreenchange` event, and the `:fullscreen` pseudo-class. https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API. Evaluated-only. The browser exits on Escape itself; the page gets `fullscreenchange`.
- The fullscreen element is forced to the viewport by the UA style sheet with `!important` (standard §5.2, link above). Adopted as a constraint: the figure is the fullscreen element and the stage inside it is fitted.
- `:fullscreen` in a comma-separated selector list: a browser that cannot parse one selector drops the whole rule (Selectors Level 4, https://www.w3.org/TR/selectors-4/#forgiving-selector). Evaluated-only: the full-view rule is written separately.
- iPhone Safari does not support `requestFullscreen` on non-video elements; iPad Safari does (MDN compatibility table for `Element.requestFullscreen`). UNVERIFIED in a device for this plan. The design does not depend on it: no `fullscreenEnabled`, no button, and `?full` still works.
- WKWebView: element fullscreen is off unless the app sets `isElementFullscreenEnabled` (iOS 15.4+). UNVERIFIED for `ios-app/`; same consequence: no button.
- An iframe needs `allow="fullscreen"` for `requestFullscreen` to succeed. Box figures and exhibits are not in iframes today (searched `FigureView/*.tsx` for "iframe": none).

## Ontology

- **Fullscreen figure** — the figure's `.dapple-figure` element while it is `document.fullscreenElement`. Not the page, not the stage, not the canvas element.
- **Full view** — the live page loaded with the `full` query parameter (`?full`, any value). The window shows only the stage, letterboxed. Not the Fullscreen API: no permission, no Escape; leaving it means loading the page without `?full`.
- **Fullscreen button** — a `.dapple-btn` in the stage's corner that enters and leaves fullscreen. Exists only when the host asks for it and `document.fullscreenEnabled` is true.
- **Letterbox** — the fitted box (the stage, or the React canvas) centered on a dark ground, sized `min(100vw, aspect × 100vh)` wide (`100dvh` in full view), at the declared aspect ratio. The aspect comes from a `--dapple-aspect` custom property on `.dapple-figure`, set by `buildShell` and by the React view.
- Existing names reused: `.dapple-figure`, `.dapple-stage`, `.dapple-canvas`, `.dapple-btn` (`figure.css`), `fitRatio`, `fillWidth` (`density.ts`), `MountSketchOptions` (`mount.ts`).

## Tracks / scope

### Track 1 — the helper and the letterbox CSS

- **What.** `fullscreenButton(figure: HTMLElement, canvas: HTMLCanvasElement, at: HTMLElement): (() => void) | undefined` in `canvas-dom.ts`, not exported from the package. It returns undefined when `document.fullscreenEnabled` is false. Otherwise it appends a button to `at` (the stage, or the React figure) and returns a teardown. Click: `figure.requestFullscreen()`, or `document.exitFullscreen()` when the figure is the fullscreen element. On `fullscreenchange` it sets the label ("Full screen" / "Exit full screen") and, on entry, focuses the canvas (`preventScroll: true`) so keys reach the sketch. A rejected request (an iframe without `allow="fullscreen"`) disables the button, sets its label to "Full screen unavailable", and logs one `console.warn` with the reason. The teardown exits fullscreen when the figure is the fullscreen element, then removes the button and its listener. A request still pending at teardown is checked when it resolves: if the figure became fullscreen after teardown, the helper exits it.
- **Why.** Both the imperative and the React figure need the same behavior; principle 8.
- **Direction.** `buildShell` sets `container.style.setProperty("--dapple-aspect", String(width / height))`. `figure.css` adds three separate rules (separate, so one unparsed selector does not drop the others):
  - `.dapple-figure:fullscreen { display: flex; align-items: center; justify-content: center; background: #000; }` and `.dapple-figure:fullscreen > :not(.dapple-stage, .dapple-canvas, .dapple-fullscreen-btn, .dapple-error) { display: none; }` (hides the panel, transport and recorder; keeps the React figure's own button and its error alert, both positioned over the canvas).
  - `.dapple-figure:fullscreen > .dapple-stage, .dapple-figure:fullscreen > .dapple-canvas { width: min(100vw, calc(var(--dapple-aspect) * 100vh)) !important; height: auto !important; aspect-ratio: var(--dapple-aspect) !important; margin: 0; border-radius: 0; }`. `!important` beats the inline `fillWidth` width (`canvas-dom.ts:126`) and the React inline `display` size; these are author rules on a child of the fullscreen element, so the UA rule does not apply to them.
  - The button: absolute, top right of the stage, faded until the stage is hovered or the button has focus.
- **Vocabulary lock-ins.** `--dapple-aspect`, `.dapple-fullscreen-btn`.
- **Depends on.** `buildShell` sets the inline width (`canvas-dom.ts:126`, quoted above). The ResizeObserver sees the change: `visibility.ts:62` observes the canvas, whose content box changes with the stage width. The canvas can take focus: `buildShell` sets `canvas.tabIndex = 0;`.
- **First chunk.** The helper, the CSS, `--dapple-aspect` in `buildShell`, and a fake-DOM test in `test/browser/` (pattern of `mount.test.ts`, `FakeElement`): no button without `fullscreenEnabled`; a click calls `requestFullscreen` on the figure; the label changes only on `fullscreenchange`; with `fullscreenEnabled` true, a rejected request disables the button with the unavailable label; the teardown exits fullscreen, including after a request that resolves late. The fake DOM's rects are the backing store (`fake-dom.ts:92`), so geometry is not tested there; the browser check is in Track 2, once a caller exists.

### Track 2 — `mountSketch({ fullscreen })` and `<SketchFigure fullscreen>`

- **What.** `MountSketchOptions.fullscreen?: boolean`, default false, beside `panel` and `transport`. `mountSketch` calls `fullscreenButton(shell.container, shell.canvas, shell.stage)` after the figure runs and adds its teardown to `dispose`. `SketchFigure` takes the same prop; its `.dapple-figure` div gets `--dapple-aspect`, and an effect keyed on the prop calls the helper with the figure div, the canvas and the figure div. The canvas stays where it is, so toggling the prop does not remount it.
- **Why.** The boxholder asked for it built in. Default off, because on would add a button to every existing embed and box figure; the live page passes `fullscreen: true` in its normal view (Track 3).
- **Direction.** One optional field; `dispose` already tears down what the figure added (`mount.ts`, "Stop the loop, free the GPU resources, detach listeners and remove everything the figure added").
- **Vocabulary lock-ins.** The option and prop name `fullscreen`.
- **Depends on.** Box pass-through: `figure-dapple.ts:113`, quoted above; the only removed keys are `inspect` and `gpu`. Panel placement beside the stage: `mount.ts:343`, quoted above.
- **First chunk.** The option, its doc line, a `mount.test.ts` case (no button by default; a button with `fullscreen: true`; removed on `dispose`), and the React prop with a `react-client.test.tsx` case that toggles the prop and checks the canvas node and the running sketch are the same before and after. Then one `bin/browse` check at `set viewport 1440 800 2` on a small test page that calls `mountSketch(host, { module, fullscreen: true })` with a sketch that has a named off-center hit and one `v.control` (built with the `bundle.ts` helpers `cli page` uses, so it runs before Track 3): enter through `bin/browse click` on the button (a real user activation), read `document.fullscreenElement` and the exit label, read the canvas rect (expect 1280×800 at (80, 0)) and, after the settle, the backing store (2560×1600), read the control's rect against the canvas rect, click the named hit and read the sketch's message, press Escape, and read the normal layout back. The same for a React figure through the test page, entering and leaving by its button.

### Track 3 — full view of the live page

- **What.** `livePage` reads `query.has("full")` before the nav loop mutates `query`. In full view it adds class `dapple-full` to `<html>`, does not build the nav or the cost line, mounts with `panel: false` and `fullscreen: false` (full view is only the sketch), and still keeps the error list (errors stay on screen until reload, as now). In normal view it mounts with `fullscreen: true`, and the nav gets a "full view" link built from a fresh `new URLSearchParams(location.search)` plus `full`, so the link keeps the chosen sketch and every other parameter.
- **Why.** The boxholder's exhibit pattern: show just the piece, filling the window, with no permission prompt and on phones.
- **Direction.** `LIVE_PAGE_CSS` adds its own rules, separate from the `:fullscreen` ones: `html.dapple-full > :not(head, body) { display: none !important; }`, `html.dapple-full body { margin: 0; padding: 0 !important; background: #000; }`, `html.dapple-full body > :not(main, .errors) { display: none; }`, `html.dapple-full main { padding: 0; height: 100dvh; display: flex; align-items: center; justify-content: center; }`, and `html.dapple-full .dapple-stage { width: min(100vw, calc(var(--dapple-aspect) * 100dvh)) !important; }`. The fit uses the same `100dvh` as its host, so a phone in landscape with browser chrome showing does not overflow. `padding: 0 !important` removes a wrapper's reserved space (the Turns exhibit's `padding-bottom: 48px`, `scratch/turns/build.py`). `body > :not(main, .errors)` hides what an exhibit wrapper added to `<body>`. The exhibit control bar is a fixed element on `<html>` (`workstreams-app/src/frontend/exhibits/controls/mount.tsx:28`, `host.style.cssText = \`position:fixed;inset:auto 0 0 0;…\``; "On <html>, not <body>"), so `html.dapple-full > :not(head, body)` hides it without naming it; `!important` beats its inline `position`-only style. Without that it would cover at least the bottom 48 px of a canvas that reaches the bottom edge.
- **Vocabulary lock-ins.** The query flag `full`; the `<html>` class `dapple-full`.
- **Depends on.** `live-page.ts:20,40,59` and `page-build.ts:18,26`, quoted above. An exhibit keeps its query: the exhibit server exchanges `?token=` for a cookie and redirects with the remaining query (`workstreams-app/src/server/exhibits/app/auth.ts:85`, reviewer's citation; recheck in the chunk), so `?token=…&full` arrives as `?full`.
- **First chunk.** The flag, the CSS, the nav link, a test that the link built for `?s=alpha&debug=1` among `alpha` and `beta` is `?s=alpha&debug=1&full`, and a `bin/browse` check of the rebuilt Turns exhibit with `?full` at 1440×800×2, 390×844×3 (portrait phone) and 844×390×3 (landscape phone, height-limited): canvas centered, aspect kept, no scroll, no exhibit bar, and a click at the canvas's bottom edge reaches the sketch.

## Could this be simpler?

The simplest version is Track 3 alone: `?full` with one CSS rule. It fails the boxholder's second pattern, a figure on an ordinary page (a box figure, an embed) that a person wants larger without leaving the page; there is no URL to change for a box figure. Track 1's helper is the least that covers that.

Considered and rejected: fullscreen on the `<canvas>` element itself. It is one line, but the UA `object-fit: contain` makes the canvas box the whole screen, so `coords` (`canvas-dom.ts:101`) maps clicks into the letterbox bars wrongly, and the over-canvas inputs in the stage are not shown. Fullscreen on the stage fails the same way (the UA rule forces the stage to the screen; see What already exists).

Considered and rejected: a sketch-level `export const fullscreen = false`. No sketch so far has a reason to refuse it, and the sketch does not know its host. Hosts already decide `panel` and `transport` (`mount.ts:205,207`); `fullscreen` joins them.

## Subplans

None. No sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `requestFullscreen` rejects (permission policy in an iframe) | Track 1 fake-DOM test | Track 1: button disabled, label "Full screen unavailable", one `console.warn` | Clear |
| Browser without element fullscreen (iPhone Safari, WKWebView) | Track 1 fake-DOM test | No button | Clear by absence; `?full` still works |
| Fullscreen at a large screen makes every frame cost more pixels | Track 2 browser check reads the backing store | `fitRatio` caps at 6 MP | Clear: the live page's cost line and cost warnings report it |
| The figure is torn down while fullscreen (box card closed) | Track 1 teardown test, Track 2 dispose test | The helper's teardown calls `document.exitFullscreen()` when the figure is the fullscreen element, then removes the button | Clear |
| The full-view link names the wrong sketch (the nav loop mutates `query`) | Track 3 link test | Link built from a fresh `URLSearchParams` | Silent without the test |
| A sketch that uses the Escape key loses it in fullscreen (the browser takes it) | none | none | Documented in `embed-html.md` |

## Agent-flow / user-flow edge cases

**Walk 1, figure fullscreen (live page or box figure).**
1. `mountSketch` builds the shell (`canvas-dom.ts:118`) and, after the figure runs, adds the button when `fullscreen: true` (Track 2).
2. The person clicks it. `figure.requestFullscreen()` runs in the click's user activation.
3. `fullscreenchange`: the label becomes "Exit full screen"; the canvas takes focus.
4. The figure fills the screen (UA rule); the panel and transport are hidden; the stage is fitted and centered by the `:fullscreen` rules. The canvas's size changes; `visibility.ts:62` fires; after 150 ms `start.ts:197` computes the new ratio and the surface redraws at it.
5. A click on the canvas goes through `coords` (`canvas-dom.ts:101`) against the letterboxed rect: the same logical point as before.
6. Way out: Escape, the button, or the browser's own control. `fullscreenchange` restores the label; the stage returns to its inline `fillWidth` width and the panel shows again; the ResizeObserver brings the ratio back down.

**Walk 2, full view.**
1. The person opens `…/turns.html?full` (or the nav link).
2. `livePage` skips the nav and cost line, sets `dapple-full` on `<html>`, mounts with `panel: false` and `fullscreen: false`. Anything else on `<html>` or in `<body>` (an exhibit's header, stills and control bar) is hidden.
3. The stage fills the window by the shared rule; the first `resized` call passes the shown width at once (`visibility.ts`, "Its new size is passed on at once the first time").
4. Way out: the back button or the URL without `full`. Nothing is stored.

Edge cases:
- Wrong field: none; one boolean option and one query flag. ADDRESSED.
- Stale ref: none; nothing is stored. ADDRESSED.
- Two figures on one page: each has its own button; only one element is fullscreen at a time (browser rule). ADDRESSED.
- Hand-edit drift: `?full=0` still means full view (presence, like `?s=`). DEFERRED: say so in the README line.
- Validation error UX: a rejected request shows in the button title. ADDRESSED (Track 1).
- Partial rollout: Track 1 alone adds a helper nothing calls; Track 2 adds the button; Track 3 is independent. ADDRESSED.
- Stored state that never clears: none; the label comes from `document.fullscreenElement`. ADDRESSED.

## NOT in scope

- A canvas that changes its logical size to fill the screen (a sketch drawn at the window's shape). The sketch declares `canvas`; fullscreen only scales it. Would change the sketch contract.
- A fake fullscreen (fixed-position overlay) where the API is missing. `?full` covers phones; principle 6.
- Hiding the cursor after idle in fullscreen. A small later addition if asked.
- Keyboard shortcut (`f`) for fullscreen: it would take a key from sketches.
- `ios-app/` changes to enable element fullscreen in its WKWebView.

## Open design questions

- In figure fullscreen, show the param panel and the transport? Lean: no. Fullscreen is for viewing; a paused figure stays paused until Escape. A later "panel over the corner" can be added if asked.
- In an exhibit's full view, the exhibit control bar (Reply / Comment) is hidden with everything else (Track 3). Lean: hidden, as the brief asks for just the sketch; the normal view keeps it. Keeping it would mean a fitted height of `100dvh - 48px` and an exception in the hide rule.
- Box figures: turn the button on (a corner button on every dapple box figure, through the beebox wrapper defaulting `fullscreen: true`) or leave it to each sketch's `mountSketch` call. Lean: leave it off in this plan; turning it on is a box-surface change that gets a bbx-design pass.

## Knowledge audits

No new agent-facing concept for box agents. Sketch authors read `dapple/docs/embed-html.md`; the option is one line there. No audit entry.

## What will hold this after it ships

- Fake-DOM tests in `dapple/test/browser/` for the helper's decisions (Track 1) and the option (Track 2), in the existing tier (`fake-dom.ts`). The decision "show the button" is `document.fullscreenEnabled`, tested directly.
- `react-client.test.tsx` for the React prop.
- `page-build.test.ts` for the full-view CSS.
- No new test tier. The letterbox geometry and the hit mapping are checked once by `bin/browse` per track; the Fullscreen API is not available headless to a test runner without a real browser, so no automated test asserts the real fullscreen geometry.

## Implementation order

1. Track 1 (helper, CSS, `--dapple-aspect`, fake-DOM test).
2. Track 2 (mount option, React prop, tests, `embed-html.md` line, browser check).
3. Track 3 (live page `?full`, CSS, nav link, test, README line, browser check at desktop and phone sizes).

`pnpm layout-check` from `beebox/`: no new files outside existing dapple units; the helper lives in `canvas-dom.ts`.

## Rollout shape

Each track ships with its tests. No data shape changes and no migration. Rebuilding an exhibit with `cli page` picks up full view and the button; existing exhibit pages keep working without them.
