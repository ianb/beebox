---
title: "Pin dapple to upstream main (December 20) and adapt the host"
status: draft
workstream: dapple-update-dec20
issues: []
---
# Pin dapple to upstream main (December 20) and adapt the host

The monorepo's copy of dapple moves from upstream `023bb652` to `347f014c`
(upstream main `637db30a` plus two small fixes the copy's checks needed).
That range removes the `today` inputs line and every hint for a retired
name. This plan adapts Bee Box's code that used them.

**Issues addressed:** none. Searched `issues/` and `private-issues/` for
`dapple`, `RemovedCallError`, `outdated`, `msg-categories`, `today line`:
the only hit is the closed `2026-11-29-figure-has-no-sanctioned-way-to-know-todays-date.md`,
whose `u.today` upstream now removes (a figure reads `u.clock.date`).

## Design

No design section: the work removes one notice whose trigger upstream
deleted. A figure that still uses a retired name now shows the existing
"Figure error" notice with its technical line, as any other broken figure
does. No new surface.

## Smallest fix and budget

Smallest fix: make the two type errors compile (`runToday(job.date)`;
drop the `RemovedCallError` branch) and leave the rest. That leaves the
`outdated` machinery dead: dapple no longer prints a `was removed` or
`was renamed to` line, so `retiredSpelling` never matches, and the box doc
`dapple-msg-categories.md` is reached from no error. The chosen fix removes
the dead path in one track.

Estimate: about 250 changed lines of source and tests, mostly deletions;
about 15 lines of authored docs (schema instructions, CLI help); no
generated output beyond the engine box-docs directory, which is built at
run time and not tracked.

## Stated preferences this plan trades against

- The boxholder, 14 December 2026, in upstream's CHANGELOG: "the migration
  has finished and we can do the hint purge here". Bee Box follows: it
  keeps no host-side list of retired names.
- beebox/AGENTS.md, "no features beyond the task": new upstream features
  (text `suggestions`, `moment` mounts, `run --param`) are not adopted.

## What already exists

- `bin/dapple-update.ts` moves the pin and commits it. Reused: commit
  `2ae7186cd dapple: update to 347f014c23b6`.
- dapple's `mountFigure` reads a figure's `size` itself
  (`figureSize`). Bee Box's wrapper passes `module` through
  (`src/frontend/src/lib/figure-dapple.ts:151` `module,`) and never reads
  `size`. The manifest writer copies dapple's `manifestFacts` fields
  (`src/cli/commands/figure/manifest.ts:23`
  `const GENERATED = ["inputVersion", "accepts", "size", …]`), so
  `fromParams` rides along. Search: `git grep -nE 'module\.size|size\??\.(width|height)|fromParams'`
  over `beebox/src`: no figure hit.
- `Runtime.restart`: search for `.restart(` in `beebox/src`: hits are chat
  sessions only (`core/chat/session/run/core.ts:385`,
  `webapp/trpc/routers/chat/control-procedures.ts:292`). The ThemeStudio
  harness uses dapple's own transport (`transport: true`). No change.
- The mount's `today` option stays upstream ("the mount's `today`, `clock`
  and `zone` options"); `figure-dapple.test.ts:231` keeps it.

## Prior art (external)

No decision depends on an external premise beyond upstream's CHANGELOG
for the range, read in `~/src/dapple` (`git diff 023bb652..637db30a -- CHANGELOG.md`).

## Ontology

No new nouns. One is removed: the figure notice kind `outdated`
(`figure-dapple.ts:168`) and its carriers, `FigureSketchCheck.removed`
(`core/figure-sketch-check.ts:95`) and the module export `figureOutdated`
(`webapp/routes/figure.ts:56`).

## Tracks / scope

### Track 1: the `today` inputs line

- **What:** `runOptions` takes the date from `--date` alone.
- **Why:** `parseTeaScript` returns no `today` and `runToday` takes one
  string (`dapple/src/headless/inputs-file.ts:47`
  `export function runToday(date: string | undefined): string`). The
  backend type check fails at `src/cli/commands/figure/run-one.ts:67`.
- **Direction:** `{ today: runToday(job.date) }`. The `--date` help in
  `cli/commands/figure/command.ts:160` drops "the inputs file's today
  line". `test/cli/commands/figure/run.test.ts:117` replays a recorded
  `{ type: "today" }`; it now asserts that the run fails on that line and
  keeps the `--date` and bad-date checks. `run-one.test.ts` loses the
  `today` field of its expected options only where the type demands.
- **Depends on:** the two type errors (`pnpm typecheck:backend` output).

### Track 2: remove the outdated-figure path

- **What:** remove Bee Box's detection of retired names and the notice
  it drives.
- **Why:** dapple no longer emits the lines it matched
  (`RETIRED_LINE`, `core/figure-sketch-check.ts:56`), `RemovedCallError`
  no longer exists, and the `migrationDoc` option is gone. Four tests now
  fail on the missing hint text (baseline run: figure-sketch-check 2,
  webapp figure route 1, frontend figure-dapple 1).
- **Direction:**
  - `core/figure-sketch-check.ts`: drop `RETIRED_LINE`, `RENAMED_EXPORT`,
    `retiredSpelling`, `removed`, `DAPPLE_MSG_MIGRATION_DOC` and the
    `migrationDoc` option. Keep the `mountSketch` scan as an ordinary
    error line (`mountSketch is not in the dapple library: call
    dapple.mountFigure`): the factory's parameters are implicit `any`, so
    without it `bbx figure run` passes a figure the browser cannot mount
    (cross-model review, finding 2).
  - `webapp/routes/figure.ts`: `figureErrorModule(message)` only.
  - frontend: `FigureNotice.kind` loses `outdated`; `figureNotice` loses
    the `RemovedCallError` branch; `view.tsx` loses `figureOutdated` and
    its console warning; `FigureLayout.tsx` loses the warning text.
  - docs-gen: drop the `dapple-msg-categories.md` entry and
    `generateDappleMsgMigrationDoc`.
  - `schemas/figure.ts:220`: drop the "This figure is being updated"
    bullet.
  - Tests: drop the cases that assert a retired name's hint; keep one that
    an old figure fails the check with a plain type error. Also:
    the `MountHandle` fake in `src/frontend/test/lib/figure-dapple.test.ts:24`
    gains the transport members; `FigureLayout.notice-slot.test.ts:18`
    uses an `error` notice; `test/core/docs-gen/package-docs.test.ts:20`
    drops the constant; `test/cli/commands/figure/run.test.ts:207` and
    `test/webapp/routes/figure.test.ts:435` keep the plain `d.cache` type
    error and drop the replacement hint.
- **Vocabulary lock-ins:** none added.
- **Depends on:** the uses listed come from
  `git grep -nE 'migrationDoc|MSG_MIGRATION|RemovedCallError|figureOutdated|"outdated"|being updated|retiredSpelling|mountSketch'`
  over `beebox/src` and `beebox/test`; every hit is in the list above.
  The engine docs directory is rewritten whole (`ensurePackageDocsUncontended`
  writes a temp dir and swaps it in; `replaceDirContents` removes names
  not in the new set), so the removed doc leaves every box's view.
- **First chunk:** Tracks 1 and 2 in one commit each.

### Track 3: replayed inputs are not learner activity

- **What:** the activity reporter skips an event dapple marks `replayed`.
- **Why:** after a seek back, dapple plays recorded inputs again and emits
  each through `onEvent` with `replayed: true`
  (`dapple/src/browser/runtime/engine-types.ts:49` "Play reached an input
  recorded earlier (the figure was sought back) and folded it again").
  `wrapDappleLib`'s `onEvent` reports every event with a detail
  (`src/frontend/src/lib/figure-dapple.ts:144`), so a replay would log a
  second `explored` entry the learner did not make.
- **Direction:** `figureActivityDetail` returns null for
  `event.replayed === true`; the figure's own `onEvent` still hears it.
  One test case in `figure-dapple.test.ts`.
- **Depends on:** the `EmittedEvent` field above, read in the pinned copy.

### Track 4: dapple's brush picture reaches the box docs

- **What:** ship `dapple/docs/brush-samples.jpg` into the engine docs
  directory as `dapple-brush-samples.jpg`, and point the box docs' links
  at it.
- **Why:** found while running the docs-gen tests on the new pin
  (`package-docs.dapple.test.ts`, "every link lands on a box doc").
  Upstream's `docs/brush-strokes.md:55` shows the picture and says "Open
  the picture before choosing a brush"; `docs/start.md:136` says "first
  open [brush-samples.jpg](brush-samples.jpg)". The engine docs were text
  only, so a box agent was sent to a file that does not exist.
- **Direction:** `DAPPLE_DOC_IMAGES` and `generateDappleDocImages()` in
  `dapple-doc.ts` (a test checks the constant against `docs/`);
  `boxNames` renames a listed picture as it renames a doc;
  `engineDocImages()` in `package-docs/core.ts`, written by
  `ensurePackageDocsUncontended`, hashed into `docsFingerprint`, and listed
  by `engineDocFilenames`. The public site export
  (`src/scripts/export-box-docs.ts`) does not carry pictures; a follow-up
  issue records it.
- **Also:** the example list in `package-docs.dapple.test.ts` gains
  upstream's new `brush-samples` example.

## Could this be simpler?

The simplest version is the smallest fix above. It fails on dead code
that a reader takes as live: a schema instruction tells the box agent
that "This figure is being updated" names a retired name, which can no
longer happen, and a box doc nobody reaches stays in every box.

## Subplans

None: no sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A box figure still uses a retired name | figure-sketch-check test keeps an old-figure case | type check fails; card shows "Figure error" with the line | clear |
| A figure's inputs file has a `today` line | dapple's own inputs-file tests | dapple refuses an unknown input type | clear |
| A box agent follows a stale reference to `dapple-msg-categories.md` | none | file is absent from box-docs | clear (missing file) |
| A figure exports only the retired `canvas` (or `activity`) | none | dapple ignores an unknown export; the transcript header says the figure exports no `size` and runs at 400x300 | clear in the transcript, silent on the card |
| A saved inputs file has a `{ "type": "today" }` line | `run.test.ts` | the run fails on the unknown input type | clear |
| A seek back replays a recorded param change | `figure-dapple.test.ts` (Track 3) | replayed events are not reported | clear |

## Agent-flow / user-flow edge cases

Walk, a person opens a figure card whose source still calls `d.cache`:
1. The card asks the figure route for the module (`webapp/routes/figure.ts`).
2. `checkFigureSketch` returns `{ ok: false, lines }` with
   `Property 'cache' does not exist on type 'DrawTools'`.
3. The route returns `figureErrorModule(message)`.
4. `view.tsx` `moduleNotice` gives `{ kind: "error" }`; the card shows
   "Figure error" and the line. Way out: the agent runs
   `bbx figure run <card>`, sees the same line, fixes the source.

- Wrong tag / wrong field: not reachable, no new field.
- Stale ref: ADDRESSED, the removed box doc is named nowhere after Track 2.
- Two agents: not reachable.
- Hand-edit drift: ADDRESSED by the type check.
- Fabricated value: not reachable.
- Validation error UX: the plain type error, as upstream chose.
- Partial migration: production box figures were not checked from here;
  `bbx figure run` with no card on each box is the check (report).
- Stored state: none.

## NOT in scope

- Adopting text `suggestions`, `moment` mounts, the mount transport or
  `run --param`: additive upstream features; a follow-up issue records them.
- Checking figures in production boxes: not reachable from the dev repo.

## Open design questions

None.

## Knowledge audits

No new concept. The removed schema bullet described a notice that no
longer appears.

## What will hold this after it ships

Existing tiers: `test/core/figure-sketch-check.test.ts`,
`test/webapp/routes/figure.test.ts`, `test/cli/commands/figure/*`,
`src/frontend/test/lib/figure-dapple.test.ts`,
`src/frontend/test/components/FigureView/*`, `test/core/docs-gen/*`,
`test/deploy/figure-gpu.test.ts`. No new tier.

## Implementation order

1. Pin commit (done: `2ae7186cd`).
2. Track 1.
3. Tracks 2 to 4.
4. Change-selected tests, typecheck, layout-check, doc-check, one look at
   a figure in the app.

## Rollout shape

No data shape change. Figures in boxes keep their source; one that uses a
retired name in a typed position already failed its type check and did
not draw; it now shows "Figure error" in place of "This figure is being
updated". A retired export (`canvas`, `activity`) used to fail and now
passes with dapple's defaults, as upstream chose. The check for a box is
`bbx figure run` with no card, read for errors and for the transcript's
"exports no size" note, then a look at any figure that note names.
