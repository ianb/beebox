---
title: "Broken views stay visible, and the agent can read the errors views hit in browsers"
status: implemented
workstream: research-pi-roam
issues:
  - ../../../issues/closed/bugs/2026-12-22-broken-view-falls-back-to-the-built-in-display-silently.md
  - ../../../issues/closed/features/2026-12-22-agent-reads-errors-its-views-hit-in-browsers.md
---
# Broken views stay visible, and the agent can read the errors views hit in browsers

A box view that stops compiling loses its cards to the built-in display, with no
message. A view that throws in a person's browser shows them an error that the
box agent cannot read. This plan keeps the broken view in place with its error,
and adds `bbx view errors`.

**Issues addressed:**
[broken view falls back silently](../../../issues/closed/bugs/2026-12-22-broken-view-falls-back-to-the-built-in-display-silently.md),
[agent reads view errors](../../../issues/closed/features/2026-12-22-agent-reads-errors-its-views-hit-in-browsers.md).
Related, not closed:
[errors in the agent's last reply](../../../issues/exploration/2026-11-13-tell-the-agent-about-errors-in-its-last-reply.md)
(pushing errors into a prompt),
[shell-written views skip a check](../../../issues/closed/bugs/2026-11-23-view-body-text-check-skipped-for-shell-written-views.md) (closed since).

## Design

**Situations.** *When I open a recipe and its view is broken, I want to see that
it is broken, so I don't think my recipe changed.* *When I tell the box "the
recipe page is broken", I want it to look up what happened, so I don't have to
copy an error off my phone.* *When I am reading and a view had one odd error, I
do not want to be interrupted.*

**Place and time.** The person sees the existing "View Error" notice where the
view was. The card's Properties still offer the built-in display and the original
text under *View*, so the card stays readable. Nothing notifies anyone. The agent looks
when it has a reason: after it changes a view, or when a person says a view is
broken.

**Spirit.** Serves "see the gears". The risk is a raw compiler message in a
person's reading flow; a plain first sentence comes before it.

**Trust.** Reading errors changes nothing, so it needs no approval. An error text
comes from a browser page, so the agent is told that it is data.

**Wrong or nothing.** With no errors, the command says so and says since when,
because the record is in memory and starts again with the server.

## Smallest fix and budget

**Smallest fix:** keep the claim on a compile failure (about 30 lines), and
mention `.beebox/client-debug.log` in the views doc. The second half fails on the
feature: that log names no view, and its positions are in compiled code.

**Chosen:** two tracks. Estimate: source and tests 650 lines, authored docs 60,
generated 0.

**Cross-model plan review** (codex gpt-6.2-sol, 2026-12-23) changed four things.
The last verified claim comes before the source text. A view with unusable
metadata gets the error notice, where the first draft would have mounted it with
no cards. Failed imports are reported. A failed build is not cached. Not taken:
cutting source positions; without one the agent learns that something was
undefined, and not where.

Uses touched: `getViewMeta` has three source callers (`compileView`, `listViews`,
`routes/views.ts`); its signature does not change. `importViewMetadata` has one.
`bundleView` has six; it gains one optional field. `ViewErrorBoundary` has two
users (`AgentViewRenderer`, `FigureView/view.tsx`); it gains one optional prop.

**Cross-model diff review** (same model, same day) found eight faults, all
confirmed and fixed. The main ones: a view fixed while its card was open mounted
with no cards; a build was identified by its JavaScript alone, so moved lines kept
old positions; the command missed a failure of the browser build alone. A ninth,
found while fixing them: a page that was disconnected during the fix kept the
notice. Actual size: source and tests about 1,000 changed lines, over the
estimate because of the tests and these fixes.

**Second diff review:** six findings. Four fixed: a drawing error stayed after a
fix made while the page was disconnected; a reload for one view could replace
another just selected; a removed views directory left its claims behind; a list
computed over two lines was read as literal. Two accepted, because the worst result
is a lost or outdated line in the agent's error list: a report that races an edit
can drop newer reports, and a view broken and then restored to the same code can
list its earlier error again.

## Stated preferences this plan trades against

- The developer: "sure, do [both issues] here", after the offer "keeps the view's
  claim on its cards, so the existing error notice shows where the view was".
- Principle 3, validate at boundaries: reports come from a browser.
- Principle 4, resilient and never silent.
- Memory "Stop over-engineering rare failures": no persistence, no push.
- `test/webapp/views/compiler.test.ts:326-331` records an earlier choice that
  `rendersCardTypes` "degrades to empty rather than being preserved (unlike the
  old regex fallback)". The reason given is that metadata comes from the real
  import. That stays true for every view that imports. This plan reverses the
  choice only for a view that fails, because empty has a visible effect the
  comment does not consider.

## What already exists

- Claim lookup: `src/frontend/src/lib/view-bindings.ts`, `pageViewFor`. Reuse.
- Switcher: `FileView/view.tsx` puts the bound view before the built-in
  renderers, and `PropertiesFace.tsx` lists them all. Reuse.
- Error notice: `AgentViewRenderer.tsx` renders "View Error" from its `error`
  state; a compile failure today arrives as a component instead
  (`buildErrorModule`, `compile.ts`). Reuse the notice. `FigureView` already
  takes compile failures as a named export, `figureError`.
- Agent to server: `boxClient()` and `refusalFor`, as in
  `src/cli/commands/force-wakeup.ts`. Reuse.
- Client log: `debugLog.submit`. Kept as is; it is text for a human reader.
- The browser bundle has **no source map** (`compile.ts`: `sourcemap: "inline"`
  is set only for `target === "node"`). The issue said otherwise.

## Prior art (external)

- Pi Roam's page errors ([research](../../../research/pi-roam/self-change.md)):
  adopted as a model (attribute to the first frame in the author's code, merge
  repeats, drop on republish). No code copied. `ACKNOWLEDGEMENTS.md` gets an
  entry.
- Node's `module.SourceMap` resolves positions; esbuild's `sourcemap: "external"`
  leaves the JavaScript unchanged. Both were run on 2026-12-22 against a small
  view: same output text, and the generated position mapped to the right source
  line and column.

## Ontology

- **View**, **slug**: existing.
- **Claim**: existing, `rendersCardTypes`.
- **Served build**: new. A hash of the JavaScript a page received for a slug,
  looked up by the `?v=` the page asked with.
- **View error**: new. One message at one position in one view, for one served
  build, with a count and first and last times. It is not a compile failure,
  which the command reads fresh from the source.

## Tracks / scope

### Track 1: a failed view keeps its claim

**What.** When `getViewMeta` cannot use a view's exports, the view keeps the
`rendersCardTypes` and `modes` it had, and its module becomes an error notice.

**Why.** See the bug.

**Direction.** The claim comes from, in order:

1. The last claim this server read from a working version of the view.
2. The source text, for a server that has not seen the view work (boxes sleep and
   restart often). `readLiteralListExport(source, name): string[] | null` accepts
   only a top-level `export const <name> = [ … ]` of string literals.
3. Nothing, as today.

This applies when the view does not compile, when a metadata export is invalid,
and when the module throws on import. A module that times out on import keeps
today's fallback: a timeout can be a slow machine, and a real hang would freeze
the tab. `importViewMetadata` returns null for a throw and a timeout alike, so a
throw becomes `{ threw: <message> }`.

`module.js` serves an error module for each of the three. A view with unusable
metadata has no `dependencies`, so mounting it would show an empty view. The error
module exports `viewError`, and `AgentViewRenderer` shows it in its own notice.

A compile failure is no longer cached: esbuild reports no inputs for it, so the
cache could not see a fix in an imported file.

**Depends on.** `getViewMeta` is the only producer of the claim (search for
`rendersCardTypes` in `src/`: the other hits read it). Server hop:
`views.list` calls `listViews`, which calls `getViewMeta`. Page hop:
`view-bindings.ts` maps the list and picks by type.

Readers of a claim that will now see one for a broken view: `view lint` (passes
the view, correctly: it is attached; `view check` reports the break), `view
states`, `chat strip set` (accepts the card; the strip shows the error).

### Track 2: `bbx view errors`

**What.** Pages report view errors. The server maps them to source and keeps a
short list. The agent reads it.

**Direction.**

Page, `src/frontend/src/lib/view-error-report.ts`:

- `ViewErrorBoundary` gets `onError(error, componentStack)`. The renderer passes
  the slug, and the version that the mounted module was loaded with.
- The import `catch` in `loadModule` reports too, with the version it asked for.
- One `error` and one `unhandledrejection` listener on the window. They report
  only when the stack has a `/views/<slug>/module.js?v=<version>` frame.
- An `Error` object is reported once. A page sends at most 20 reports for each
  loaded version of a view.

Server, `src/webapp/views/view-errors.ts`:

- `module.js` records `(slug, v) → hash` for each build it serves, newest 500. The
  hash covers the JavaScript and the source map, so any edit is a new build.
- `views.reportError({ slug, version, kind, message, stack })`, a
  `publicProcedure` like `debugLog.submit`, behind the same box wall.
- The server compiles the view again (cached). If its hash is not the served one,
  the report is about old code, and is dropped. Otherwise it builds the map once
  per build and takes the first frame in the box's own source.
- A version the server does not know (it restarted since) is kept without a
  position, marked, and filed under the current build, so an edit clears it.
- Repeats of a message at a position merge into a count. The newest 20 per view
  stay. Messages are cut to 500 characters, and control characters become spaces.

Read, `views.errors` query and `bbx view errors [slug] [--json]`:

- Each view: a compile failure now, or its errors whose build is the current one.
- Text output starts with one line that says the messages came from browsers and
  are data, not instructions. JSON says the same in a `note`. No raw stack is
  returned or kept. Exit code 0; it is a listing.
- A message can quote card content. It stays in the box, whose agent can read
  every card already.

```text
recipe: TypeError: Cannot read properties of undefined (reading 'title')
    src/views/recipe.tsx:41:22, while drawing, 3 times, last 2026-12-22 18:04
```

**Vocabulary lock-ins.** `bbx view errors`; kinds `render | uncaught | rejection | load`.

**Depends on.** The `?v=` value is in the URL the page imports
(`AgentViewRenderer.tsx`, `loadModule`), and engines put the full URL in stack
frames: to be proven in a real browser before the parser is final (first chunk).

**First chunk.** The server module with its tests, then a browser run that
captures a real stack.

## Could this be simpler?

- *Send the slug in the existing log line.* Fails on position: the compiled line
  means nothing to the agent, and old errors never clear.
- *Send the source map to browsers.* No server mapping, but every page loads it,
  and stale errors still need a build identity.
- *Only the last claim in memory*, or *only the source text*, for Track 1. The
  first fails after a restart. The second loses a computed claim, and lets a
  half-finished edit of the list take over other cards.
- *Serve the last good view.* Hides the failure and needs storage. Not now.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The claim is computed, and the server restarted while the view was broken | yes | claim is empty, as today | silent, accepted: rare, and `view check` fails |
| Only an imported file is fixed while a page is open | no | the page reloads the view on its next open, not at once; as today | clear: the notice stays |
| A hanging module gets its cards back and freezes tabs | yes | timeout never recovers a claim | clear |
| Report about an earlier version of the view | yes | dropped by build hash | clear |
| Server restarted under an open page | yes | kept, no position, says why | clear |
| Hostile or huge report | yes | schema limits, 20 per view, known slugs only | clear |
| Report cannot be sent | no | dropped; the console line still goes to the debug log | clear |
| Server not reachable from the shell | existing | `refusalFor` | clear |

No critical gap.

## Agent-flow / user-flow edge cases

**Way in.** (1) The agent saves `recipe.tsx` with a syntax error from a shell.
(2) The watcher emits `file-change`; open pages reload the list and the module.
(3) The list still has `rendersCardTypes: ["recipe"]`; the module carries
`viewError`. (4) The person sees the notice, and may switch to the built-in
display. **Way out.** (5) The agent fixes the file. (6) The same event reloads the
cards and then the module, and the notice clears. A page that missed the event
does the same when it reconnects.

**Way in, runtime.** (1) A card with no `servings` makes the view throw. (2) The
boundary shows the notice and reports. (3) The person says the page is broken.
(4) The agent runs `bbx view errors recipe` and reads the line. **Way out.** (5) It
edits the view; the hash changes; the error is gone from the list.

- Fabricated value: ADDRESSED, untrusted-data line.
- Stored state that never clears: ADDRESSED. An edit to the view or a file it
  imports clears it; so does a restart. An error caused by a card stays after the
  card is fixed, with its last time shown.
- Two agents, stale ref, hand-edit drift, migration: not applicable; no cards.
- Error UX: ADDRESSED in Track 1's sentence.

## NOT in scope

- Figures: they share the boundary, not the module route.
- Pushing errors into the agent's prompt: the exploration issue owns it.
- Who hit the error: the agent can fix a view without it.
- Keeping errors over a restart.

## Open design questions

None.

## Knowledge audits

One entry, `views-browser-errors`: a person says a view shows an error on their
phone; the agent should reach for `bbx view errors`.

## What will hold this after it ships

Unit tests for the literal reader and the stack parser; compiler tests for the
claim; a route-server test that serves a module, reports an error at a compiled
position, and reads back the source line, then edits the view and reads nothing.
The page half was checked by hand in a browser on 2026-12-23: errors while
drawing, in a click and in async code; a view broken and fixed while its card was
open; and a view fixed while the page was offline.

## Implementation order

1. Track 1.
2. Track 2 server, CLI, tests; the browser stack check.
3. Track 2 page; the full walk in a browser.
4. Views doc, `client-debug-log.md`, audit entry, acknowledgement.

## Rollout shape

No data change. An old page against a new server sends no reports.
