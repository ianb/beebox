---
title: "Update to December 2026 dapple and migrate box figures"
status: implemented
workstream: dapple-migration
issues:
  - ../../../issues/closed/code-quality/2026-11-28-dapple-tile-lowering-heap-churn.md
---
# Update to December 2026 dapple and migrate box figures

`dapple/` is a pinned copy of upstream dapple at `70ccbb87`. Upstream made
breaking changes on 12 to 14 December 2026: SVG names, degrees, one `group`
call, `symbol`/`use`, declared inputs (`accepts`), figure directories with a
manifest, and regions in place of stills. This plan moves the pin to
`ad08f88f` or a later commit, changes the host code that calls dapple, and
rewrites every box figure for the new API.

**Issues addressed:** the two in the frontmatter (tiles are removed; regions
cull a large drawing). Related and left open:
`issues/features/2026-11-22-dapple-idle-and-static-redraw.md` (declared time
changes its ground; reread it at finish),
`issues/features/2026-12-10-dapple-cli-run-cannot-write-one-chosen-frame.md`
(`captures.json` changes its ground),
`issues/code-quality/2026-12-01-dapple-sketch-module-built-field-by-field-in-each-loader.md`.
Searched `issues/` for `dapple`, `stills`, `tile`, `figure`.

## Design

No design section: a figure a person opens looks and behaves as before. Two
things are recorded here, not designed here. Figures that use the `bristle`
brush look different, because upstream redrew that brush. Upstream would
draw a figure that declares no time with SVG in the browser; this plan keeps
every box figure on the GPU renderer (Track 2), so that does not reach a
reader yet.

## Smallest fix and budget

The smallest fix is no fix: keep the pin at `70ccbb87`. The boxholder
rejected that on 14 December ("Yes, go on forward").

Tracks: (1) upstream fixes and the pin, (2) host code, (3) the figure
manifest in the host, (4) box guidance and docs, (5) local box figures,
(6) production figures, (7) retirement of old plans and audits.

**BIG CHANGE.** Estimated changed lines:

- Source and tests in `beebox/`, `bin/`, `site/`: about 3,000. Stills
  removal is about 1,300 of it (the six stills files alone are 818 lines).
  Renames in the runner, mount wrapper and tests are about 900. The
  manifest work is about 250. The docs generator is about 400.
- Authored documentation: about 600 (schema instructions, box docs,
  `docs/box-layout.md`, audits, retired plans moved).
- Generated output: the `dapple/` copy (1,100 files changed upstream),
  `doc-graph`, box docs.
- Box figures (outside this repository): 31 local figures, about 21,000
  lines of TypeScript touched mechanically, and 5 production figures.

Size is driven by deletion and by renames that have no aliases. The
boxholder approved the update and migration "through to completion" on 14
December; this plan treats that as approval of the scale and reports the
measured figures at each checkpoint.

Uses of changed signatures, counted by the type-check trial of 14 December
(copy of `ad08f88f`, then reverted): 8 backend errors, all in
`src/core/figure-stills-cache.ts`; 27 frontend errors in
`FigureMount.tsx`, `figure-dapple.ts`, `ThemeStudioHarness/figure.tsx` and
`figure-dapple.test.ts`; 5 errors inside `dapple/src/svg/`; `site/` clean.
Runtime-only breaks (option names, file names, regexes) are listed in Track 2.

## Stated preferences this plan trades against

- The boxholder, 13 December: "it's ok to make breaking changes, even big
  ones." No alias and no compatibility reader is added in the host.
- The boxholder, 13 December: "I want to be sure to purge those hints after
  we migrate everything. The ambiguity is a serious issue, so we should
  purge the past!" The host therefore adopts upstream's file names, and the
  host's own old words (`events`, `frame`, `trigger`, `activity`, `sketch`
  where upstream says `figure`) change in the same pass.
- The boxholder, 14 December, on file names: "Full dapple directory". A box
  figure becomes `figure.ts`, `inputs.json` and `dapple.json`. This costs a
  manifest writer and a stale-manifest state (Track 3). The cheaper options
  (keep names; rename without a manifest) were offered and not chosen.
- The boxholder, 14 December, on production: "I migrate them by hand". No
  registered migration is written. This trades away automatic handling of a
  box that this plan does not know about; the "being updated" notice and
  `bbx figure run` cover such a box.
- The boxholder, 14 December: the local Powderhorn box is the source for its
  two figures. Asked how that box reaches the server: "you can just do it
  locally, the box can handle the update." This plan writes nothing to the
  server's Powderhorn box.
- Root `AGENTS.md`: dapple changes go upstream, then `bin/dapple-update`.
- Engineering principle 6 (no handling for unreachable failures): no
  reader for old `events.json` names after the boxes are migrated.
- Precedent: `dapple-rename-2026-12` (`src/core/migrations.ts:200`), a
  scripted rename. It does not fit here: this rewrite needs judgment and
  pixel comparison.

## What already exists

- `bin/dapple-update.ts`: copies a commit's tree without `UPSTREAM_ONLY`
  entries (`bin/dapple-update.ts:34`), reinstalls, commits. Reuse. Its
  `<path>` form uses `copyFileSync` and failed on 14 December with
  `ENOTSUP … for-agents/skills/dapple` (a tracked symlink). Fix (Track 1).
- "Being updated" notice: `figure-sketch-check.ts:51`
  `const REMOVED_LINE = /^\s*(\S.* was (?:removed|added): .*)$/mu;`. Reuse;
  widen to upstream's `was renamed to` lines (Track 2).
- Headless run: `bbx figure run` (`src/cli/commands/figure/run.ts`,
  `run-one.ts`, `run-job.ts`) calls `teaRun` with a module object. Upstream's
  `teaRun` still takes a module object and any path (UNVERIFIED by me;
  reported from `src/headless/tea-runtime/runner.ts:58`). Reuse with renamed
  options.
- `bbx figure diff <before> <after>` compares two run directories by
  snapshot label. Reuse for the before/after comparison in Tracks 5 and 6.
- Box compiler with `@/` imports: `src/webapp/views/compiler/`, and the
  guarded child that imports its output (`run-one.ts`). Manifest facts come
  from that import. Dapple's own `figureManifest` does not fit: its
  `bundleEntry` does not resolve `@/` (`dapple/src/browser/bundle.ts`
  plugins: `sketchImports, tsResolve, imageBytesPlugin`).
- Docs generator: `src/core/docs-gen/package-docs/dapple-doc.ts` copies
  `docs/start.md` and a fixed topic list (`:27`, which names `draw-pictures`
  and `stills`, both gone). Rebuild the list from upstream's 32 files.
- Upstream migration hints: the type check and loader explain each retired
  name (`tea-load.ts:225-228`). Reuse as the per-figure worklist.

## Prior art (external)

No decision depends on an external premise beyond dapple itself. Upstream's
migration guides are the reference, evaluated and followed:
`dapple/history/2026-12-13-migration-{svg-vocabulary,group,names}.md` and
`2026-12-14-migration-{figure-directories,runs-and-wake,accepts}.md`. Two
statements in them are superseded at `ad08f88f` and must not be followed:
the "temporary legacy adapter" (gone; a module without `accepts` is a still)
and `export const inputs` (now `accepts`). `picture`/`place` are now
`symbol`/`use` (`CHANGELOG.md:84-88`).

## Ontology

- **Figure card** (exists, `src/schemas/figure.ts`): `<Name>.figure.card`.
  Its `entry` names the source. Not the source itself.
- **Figure directory** (upstream's noun; here it is the card's
  `<Name>.attach/`): holds `figure.ts`, optional `inputs.json`,
  `dapple.json`, images and helper modules. Identified by the card.
- **Entry**: `attach/figure.ts` for a dapple figure. Other runtimes keep any
  name.
- **Inputs file** (was "events file"): `inputs.json` beside the entry; a
  scripted sequence or timeline. Other `*.json` scripts are named by
  `--inputs`.
- **Manifest**: `dapple.json`. Authored fields (`title`, `description`,
  `moments`, `preview`, `renderers`, `presentation`) and generated fields
  (`inputVersion`, `accepts`, `size`, `images`, `sound`, `summary`; a box
  manifest has no `digest`). Not the card: the card keeps `runtime`, `entry`, `data` and
  embed `params`.
- **Moment** (upstream): a named point in a manifest: an inputs file, an
  optional tick, seed, clock, params. Bee Box validates moments and does
  not run them.
- **Tick, snapshot, button, summary, size, accepts**: upstream's words,
  replacing frame, captured frame, trigger, activity, canvas, and the
  separate `params`/`keys`/`gestures` exports. The host uses these words in
  options, output and guidance. No host synonym is kept.
- Removed nouns: stills, tiles, the stills cache, `bbx:stills`.

## Tracks / scope

### Track 1: upstream fixes and the pin

- **What.** Fix what the trial found upstream, push, pin the pushed commit.
- **Why.** The copy cannot be edited here, and the frontend compiles
  `dapple/src` under its own stricter options.
- **Direction.**
  1. `src/svg/brush.ts:174`, `defs.ts:114`, `lower.ts:254,256,279`: five
     `exactOptionalPropertyTypes` errors under the Bee Box frontend
     configuration. Fix the code; add that option to dapple's own
     `tsconfig.json` if it is absent, so upstream catches the next one.
  2. Export the derivation of a manifest's generated facts from an already
     loaded module: `manifestFacts(module: LoadedTeaModule)` returning
     `{ inputVersion, accepts, size, images, sound, summary }`, used by
     `figureManifest` itself. A host that loads figures its own way then
     writes the same fields. `figureManifest` is otherwise unchanged; Bee
     Box does not call it, because it bundles CommonJS with dapple's own
     resolver and executes outside Bee Box's guarded child.
  3. `src/headless/input-gate.ts:124` hardcodes `figure.ts`. With the "full
     directory" decision this is now correct for boxes; no change.
  4. `bin/dapple-update.ts` `updateToCheckout`: copy a symlink as a symlink
     (the commit form uses `git archive` and is unaffected).
  5. `UPSTREAM_ONLY` stays as it is. `history/`, `for-agents/` and
     `.claude-plugin/` are copied.
  6. `validateManifest` is exported from the light `sketch-check` entry, so
     the web server validates a manifest without loading the runner.
  7. Text the monorepo's commit checks refuse: nine British spellings outside
     `history/`, two backticked paths that do not exist, one plan citation.
- **Vocabulary lock-ins.** `manifestFacts` upstream.
- **Depends on.** The trial errors above (run by me). The commit guards'
  verdict on the copied tree, found by committing it:
  - The personal blocklist matched the English phrase "grace period" in a
    history document. The boxholder allowed that phrase (14 December).
  - The American-spelling check refused 73 added lines. The boxholder chose
    to exempt all of `dapple/history/` (14 December); the rest were fixed
    upstream (`bin/lib/british-spellings.ts`, `isExemptPath`).
  - The retired-name check crashed on the copy's one tracked symlink to a
    directory; it now skips one (`bin/retired-product-name-check.ts`).
  - The doc check's path rule treats `dapple/history/` and
    `dapple/EXPERIMENTS.md` as dated records (`scan-scope.ts`,
    `FILE_PATH_EXEMPT_PREFIXES`); `EXPERIMENTS.md` is the agent's extension
    of the boxholder's history decision.
  - The layout check had 41 findings in the copy. The boxholder chose to
    stop checking the pinned copy here (14 December): the default run skips
    it (`src/dev/layout/check/cli/main.ts`, `PINNED_COPIES`).
  - The pre-commit hook type-checks `beebox/` and runs the box-docs
    generator, so the pin cannot be committed apart from the host changes
    that make both pass.
- **First chunk.** Done: upstream commits through `8c35d677`.

### Track 2: host code

- **What.** Make `beebox/` build, pass tests and run figures on the new pin.
- **Why.** No old name has an alias.
- **Direction.**
  - *Stills removal*, per upstream's list
    (`dapple/history/2026-12-13-regions-plan.md`, "Bee Box, when it next
    updates"), corrected: delete `src/cli/commands/figure/{stills,stills-one}.ts`,
    `src/core/figure-stills-cache.ts`, `src/shared/figure-stills.ts`, their
    tests, the registrations in `command.ts:10,246-251`, `stillsExportFor`
    and `bbx:stills` in `src/webapp/routes/figure.ts`, `FigureStills` and
    `moduleStills` in the frontend. The list's "fingerprints in
    `compiler/{sources,compile}.ts`" is wrong: the fingerprint is in the
    cache file; `sources.ts` is a source-byte recorder whose only reader was
    stills. Delete the recorder if the search for other readers is empty.
    `housekeeping.ts:32` `PER_DIR_TMP_DIRS` becomes empty: delete the
    per-directory sweep, and remove existing `_tmp/figure-stills/`
    directories by hand in the boxes that have one (Tracks 5 and 6).
  - *Mount*: `mountSketch` → `mountFigure`, `attachSketch` → `attachFigure`
    (`FigureMount.tsx:81`), `MountedSketch` → `MountHandle`,
    `event.activity` → `event.summary` (`figure-dapple.ts:181`).
    `wrapDappleLib` stops injecting `keys`, `gestures`, `stills`
    (`figure-dapple.ts:187-193`): the loader now throws on those keys.
    `paramMismatches` reads `module.accepts.params`. The wrapper passes the
    figure's manifest as `manifest` (Track 3). The wrapper supplies the
    entry's named exports as `module` when the factory passes none: the
    headless run loads named exports (`run-one.ts:89`), so the ordinary
    figure is one module in both places. A factory that passes `module` is
    mounted with it. Five courseware figures build their module from the
    embed link (a size that grows with the rows shown, a select's options);
    the first draft of this plan ignored a factory's module and clipped
    them. Such a figure's link-dependent parts are not reached by
    `bbx figure run`; it is checked in the app.
  - *Factory*: the default export becomes
    `(dapple, { mount, figure }) => dapple.mountFigure(mount, { initialParams: figure.params })`,
    with no `module` key in the ordinary case.
    A factory that still calls `mountSketch` passes the type check (implicit
    `any`) and fails only in the browser. The type check gains one line that
    refuses `mountSketch(` in an entry with upstream-style wording, so the
    "being updated" notice and `bbx figure run` both catch it.
  - *Runner*: `frames`/`fps`/`events`/`eventsPath` →
    `ticks`/`tickRate`/`inputs`/`inputsPath`; `framesRun` → `ticksRun`;
    CLI flags `--events` → `--inputs`, `--frames` → `--ticks`. The default
    horizon in `run-one.ts:111-112` is deleted: `ticks` is passed only when
    the caller gives it, because an untimed figure rejects it
    (`run-options.ts:83`) and upstream has per-mode defaults. The sibling
    script is `inputs.json` (`run.ts:214`). Warnings and errors come from
    `RunResult`'s structured fields, not from the transcript regex at
    `run-job.ts:24`. The host's run record (`run-record.ts`, format 1) stays
    the comparison format and is filled from `RunResult.captures`, so
    `bbx figure diff` can pair an old-engine run with a new one. The child
    passes `clock` and `reducedMotion` from `parseTeaScript` through to
    `teaRun`, and reports `inputsRun` for an untimed run. Bee Box's private
    staging directory stays, because `teaRun` now empties its `outDir`.
  - *Notice*: `REMOVED_LINE` is rebuilt from the diagnostics the new
    checker really prints for the old smoke fixture, which include
    `the canvas export (renamed to size) does not fit the figure contract`,
    `… was renamed to …` and `move the "…" export into accepts`. The test
    runs the checker on a kept copy of the old fixture.
  - *Renderer*: the wrapper passes `renderer: "gpu"` unless the manifest
    names `renderers.preferred`. The acceptance rule compares GPU frames
    only, upstream's SVG omits some effects and brushwork, and the choice
    between them is made on the first drawing alone. Moving untimed figures
    to SVG is a separate decision (issue to file).
  - *Small*: `tsconfig.base.json` and `tsconfig.declarations.dapple.json`
    gain the `regions` helper path; `figure-controls.css` class renames
    (`.dapple-frame` → `.dapple-ticks`, `.dapple-trigger-btn` →
    `.dapple-param-button`); `starters.ts` dapple starter rewritten as a
    figure directory; the smoke fixture and theme-studio specimen migrated;
    `figure-gpu.test.ts:30-34` and `exports.dapple-images.test.ts` updated
    to upstream's dependency layout; `dev/devprocess-talk/figures/*.sketch.txt`
    left as history if nothing reads them.
- **Vocabulary lock-ins.** `--inputs`, `--ticks`, `inputs.json`,
  `attach/figure.ts`, `mountFigure` in every box factory.
- **Depends on.** Type errors: run by me. Loader throws on old keys:
  `dapple` `src/headless/tea-load.ts:225-228`, read by me. Untimed rejects
  ticks: `run-options.ts:83`, read by me. SVG default:
  `src/browser/scene/figure/start.ts:154-155`, read by me. Output file names,
  `captures.json` shape, option table: UNVERIFIED (agent report in the
  session scratch, `api/host-api.md` §1.4); the first chunk reads them from
  a real run.
- **First chunk.** Stills removal alone: it has no open question, and it
  clears all 8 backend errors. Tests: the deleted tests go; the remaining
  figure-route and housekeeping tests pass.

### Track 3: the manifest in the host

- **What.** Each dapple figure has a `dapple.json`. The host writes its
  generated fields on request, checks them on every run, and reads the file
  at mount.
- **Why.** The boxholder chose the full directory. It gives each figure a
  description (`aria-description`) and a renderer preference, and it lets a
  reader of the box see what a figure accepts without running it.
- **Direction.**
  - Generated fields are `manifestFacts(module)` from the guarded child's
    one import of the entry (`run-one.ts`). A box manifest carries no
    `digest`: upstream's digest hashes dapple's own bundle inputs, which the
    box compiler does not reproduce, and the facts already come from the
    loaded module. Upstream's `validateManifest` treats every field as
    optional.
  - `bbx figure run <card> --manifest` writes: the parent reads the current
    `dapple.json` (or `{}`), validates it, replaces the generated fields
    with the child's facts, and writes through a temporary file and rename.
    It writes only when the content changes.
  - Every other run compares the manifest's generated fields with the facts
    and prints `stale dapple.json: run bbx figure run <card> --manifest` as
    a warning, or `no dapple.json` for a figure without one.
  - The figure route resolves `dapple.json` beside the entry under the same
    box and card constraints as the source, validates it with upstream's
    `validateManifest`, and sends `description`, `presentation` and
    `renderers.preferred` with the module. An invalid manifest is a route
    error with upstream's message, not a mount failure. The live reload
    that watches the entry also watches the manifest.
  - The dapple starter (`bbx create <name>.figure.card runtime=dapple`,
    `templates.ts`, `starters.ts`) writes `figure.ts`, `inputs.json` and a
    `dapple.json` with `title` and generated fields, and no `description`
    (upstream rejects an empty one). `inputs.json` is optional for a figure
    that takes no input.
- **Vocabulary lock-ins.** `--manifest`; `dapple.json` in box layout docs.
- **Depends on.** `figureManifest` body and the facts it derives:
  `dapple/src/headless/manifest.ts:22-60`, read by me. The child imports the
  entry once: `run-one.ts:82-89` (reviewer's citation; read in the chunk).
  All manifest fields optional: `moments.ts:22-39`, read by me.
- **First chunk.** `--manifest` on the smoke fixture, tested: it writes the
  generated fields; a second run writes nothing; a changed `accepts` makes
  an ordinary run warn; authored fields survive.

### Track 4: guidance and docs

- **What.** Everything a box agent or a developer reads about figures.
- **Direction.** Rewrite the dapple part of the `figure` schema
  instructions (`src/schemas/figure.ts`) for `accepts`, `size`, `summary`,
  `figure.ts`/`inputs.json`/`dapple.json`, ticks, buttons, regions, and cut
  it: the copied `dapple.md` now opens with one complete example, so the
  schema text points there and keeps only what is Bee Box's (factory,
  `@/` imports, embed params, checking). Budget: the dapple section shrinks
  from about 190 lines to at most 110. Rebuild `dapple-doc.ts` on upstream's
  current file list, its example directories (`figure.ts` and
  `inputs.json` per example, where `dapple-doc.ts:102-136` reads flat
  `*-tea.ts` files) and the moved message-migration guide
  (`core.ts:166` reads `migrations/msg-categories.md`, now
  `history/2026-11-27-migration-msg-categories.md`) (drop `draw-pictures`, `stills`; add `draw-symbols`,
  `regions`, `callouts`; decide per file whether `svg`, `embed-html`,
  `perf`, `print-styles` are box-relevant, default: copy all, since a wrong
  omission leaves a dead link) and its changed `start.md` index format;
  rewrite upstream's `dapple <command> <figure-dir>` to
  `bbx figure run <card>` where a box has an equivalent, and drop the rest.
  Update `bbx-commands-figure`, `docs/box-layout.md`,
  `docs/box/agent-changes.md`, `dev/dapple.html` and
  `dev/dapple-examples.html` if generated (regenerate) or stale (fix).
  Fix `dapple/AGENTS.md` "Exports" upstream if it still names
  `src/react/SketchFigure/figure/view.tsx` and that path moved.
- **Depends on.** Upstream `docs/` listing: 32 files, listed by me.
  `dapple-doc.ts:27` topic list: read by me.
- **First chunk.** `dapple-doc.ts` and its test against the new tree.

### Track 5: local box figures

- **What.** Migrate 31 figures: 29 in the courseware box (1 in trash), 2 in
  the Powderhorn box. Names stay out of this
  repository; the worklist is in the session scratch and, if it must
  persist, in `private-issues/`.
- **Why.** Every one uses `canvas`, separate input exports and `frame`
  scripts; five also use message names retired on 27 November and do not
  type-check on the current pin.
- **Direction.**
  0. *Rehearsal.* Before handing figures to workers: one small courseware
     figure migrated by hand and compared across the two engines at every
     baseline capture (pixels) and every scripted input (verdict). Done: 13
     of 13 captures identical. The comparison is a script in the session
     scratch that reads both runs' `run.json` and transcripts.
  1. *Before frames, first, on the old pin.* For each figure, from the box
     directory, main's `beebox/bin/bbx figure run <card> --input-frames
     --out _tmp/dapple-migration/before/<figure>[--<script>]`, once per
     script file with an explicit `--events`. (`--out` must be a new folder
     under the box's `_tmp/`.) Each baseline's `run.json` records the entry,
     the horizon and each capture; the script is named by the folder, and
     params and date were the defaults. The engine revision is `70ccbb87`. Figures
     that fail to run get no "before" and go on the eye-check list.
  2. *Work on copies.* The local boxes are served by main's engine, which
     stays old until landing. Copy each box to the session scratch
     (`rsync`, excluding `node_modules`, `_tmp`), link the copy to this
     worktree's engine, migrate there. A reboot clears the scratch: commit
     progress in the copy's own git and push it to a bare repository under
     `~/src/boxes/backups/dapple-migration/` at each checkpoint.
  3. *Per figure*: `git mv` entry to `figure.ts` and the script to
     `inputs.json`; edit the card's `entry`; apply the six guides in one
     pass, following each type-check hint; declare `accepts` from what
     `update` reads (time `always` when every tick matters, `request` with
     `wake` when the figure settles, none otherwise; pointer kinds from the
     phases handled; `seed`, `clock`, `motion` as used); convert radians to
     degrees (33 `rotate`, 1 `skew`, 30 `arc` uses, mostly Powderhorn);
     `group` gains `isolate: true` where it was a `group`, `at` becomes
     `group`; write `title` and `description` in `dapple.json` and its
     generated fields with `--manifest`;
     run; `bbx figure diff` against "before".
  4. *Acceptance per figure*: type check clean; run clean; every capture
     of "before" has a pair in "after" at the same tick with identical
     pixels, with none missing, except documented differences (miter
     corners, self-crossing fills, the `bristle` brush, turned text, paper
     grain: the last two are upstream rendering changes found during the
     work); and each scripted input's verdict in the transcript (`handled`
     names, model changed or not) equals its verdict in "before". A timed
     figure runs with an explicit `--ticks` equal to the baseline's horizon.
     A figure that now declares no time has no ticks: its captures are
     paired with the baseline's by the input that produced them and by
     label. A figure
     whose script exercises no interaction it handles gets one added, with
     the resulting state checked by eye.
  5. *Eye-check list for the boxholder* (local exhibit, not committed):
     the two `bristle` figures, the five without a "before", and any
     figure with an accepted difference, each with before and after images.
  6. *Powderhorn.* The picture book tiles itself with `picture`/`place`
     grids. Keep that structure: the grids become `symbol`/`use`, so the
     same journey scripts must give the same pixels. Regions (as in
     upstream's gallery version) are a redesign with different zoom limits
     and detail; they are not part of this migration. Its site builder
     (`src/tricks/lib/site/` in that box) depends on dapple class names and
     host options (`engage`, `onEvent`, `inspect`, `setParam`) and resolves
     dapple through the engine link; migrate and run its build. The atlas
     plate imports the picture book's generated data; migrate the two
     together. The four event modules in other cards' attach directories
     import back into the picture book; their relative paths change with the
     rename.
  7. *Trash figure*: not migrated; it imports a module that no longer
     exists. It stays in trash.
  8. *Copy back at landing*: after main has the new engine, apply each
     scratch copy's changes to the real local box, file by file: only paths
     the migration changed, and only where the real box's file still equals
     the baseline the copy started from. A file edited in the box since then
     is not overwritten; it is reported. Commit in each box.
- **Depends on.** Counts and feature use: agent inventory in the session
  scratch (`inventory/figures.md`), UNVERIFIED by me except the box list and
  attach layouts, which I listed. "Same pixels on the same machine": upstream's
  claim (`2026-12-13-migration-svg-vocabulary.md`, "Checking a migrated
  sketch"); the first chunk tests it on one figure.
- **First chunk.** "Before" frames for all runnable figures (needs nothing
  from the other tracks), then one small courseware figure end to end after
  Track 2, as the test of the loop. Delegation: after that figure, workers
  take disjoint figures in the scratch copy, each with the guides, the
  worklist row and the acceptance rule; one GPU process at a time through
  `bin/with-gpu`; headless only.

### Track 6: production figures

- **What.** Three figures in two production boxes. The server's Powderhorn
  box also holds two dapple figures; they are migrated in the local box
  (Track 5) and the box's own update carries them to the server, so this
  track does not write them. They show the notice until that update.
- **Direction.** Before landing: copy the three figures' attach directories
  and cards to the session scratch over `deploy/prod-ssh` (read only), make
  "before" frames with main's engine in a throwaway box, migrate as in
  Track 5, and record a checksum of each server file as copied. After the
  deploy reports healthy, per box: upload the new files to a staging
  directory owned by the box's user; confirm the live files still match the
  recorded checksums (stop and ask if not); in one command, move the staged
  files into place, remove the old entry and script, and commit in the box.
  The box's git history is the way back: `git revert` of that commit
  restores the old files. Then `bbx figure run <card>` there and open each
  figure through `deploy/prod-browse` headless. The three figures import
  nothing outside their attach directories (checked by me). Remove
  `_tmp/figure-stills/` where present.
- **Depends on.** The figures and their entries: listed by me over
  `deploy/prod-ssh` on 14 December. All three already fail the type check of
  the engine deployed on 14 December (run by me in a throwaway box with
  main's engine), so they show the notice today, have no "before" frames,
  and the deploy cannot make them worse. The boxholder's permission to write:
  given 14 December for this action.
- **First chunk.** Read-only copy and "before" frames.

### Track 7: retirement

`dapple-tiles.md` and `dapple-tiles-phase2.subplan.md` are marked superseded
by this plan and moved to `unimplemented-plans/`; remove
the `figure-dapple-stills` audit (`knowledge-audits.yaml:1465-1483`) and its
`context-history.yaml` entry per that file's rules; reword the stills note in
`docs/box/agent-changes.md`; update the other `figure-dapple-*` audits whose
expected answers name old words. Regenerate `doc-graph`.

## Could this be simpler?

The simplest version: pin, fix the 40 type errors, delete stills, leave the
host's own words (`--events`, `frame`) and the box file names, and let each
box agent fix figures on demand through the "being updated" notice. It fails
on three counts. The copied docs would name files and flags a box does not
have, which is the ambiguity the boxholder asked to purge. Upstream will
delete the migration hints once the boxes are done, so on-demand migration
later has no hints. And the boxholder chose the full directory.

Cut after review (codex gpt-6.2-sol, 14 December): automatic manifest
writes on every run, the digest, `--moment`, the Powderhorn region rewrite,
and the SVG default.

## Subplans

None. Powderhorn's region rewrite follows an upstream worked example; if the
first attempt shows it needs its own design, it becomes
`dapple-december-migration.subplan.md` before more work on it.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A box figure not migrated when the engine deploys | figure-route test for the notice (to extend for `renamed to`) | notice in place of the figure | clear |
| A migrated factory still calls `mountSketch` | new type-check line, tested | run fails; notice shows | clear |
| `accepts` omits something the figure uses (time, a pointer kind) | per figure: run fails on an undeclared scripted input; an unscripted input is not caught | none beyond the script | **silent for unscripted inputs** |
| Radian value left unconverted | pixel comparison | none | clear when a snapshot shows the rotated part; silent otherwise |
| `group` without `isolate` changes blending | pixel comparison | none | same as above |
| Manifest missing | run test | run warns; mount proceeds without it | clear to the agent |
| Manifest invalid | route test | route error with upstream's message | clear |
| Manifest generated fields stale | run test | run warns | clear to the agent; the browser uses the module's real `accepts` |
| A factory-built module differs from the named exports | wrapper test for which one mounts | the loader's own errors at mount (a missing `wake` throws) | clear for contract errors; a drawing difference shows only in the app |
| Production write lands partial (SSH drops) | none | box git: `git status` shows it; rewrite | clear |
| Scratch copy lost on reboot | none | bare repository checkpoints | clear |
| Commit guard refuses the copied tree | hook output | fix upstream or ask | clear |

> **Critical gap:** an input a figure uses but does not declare, on a path no
> script exercises, or a param that changes without `notify` and so sends
> no message. The figure runs clean and ignores the input in the browser.
> Reduced by Track 5's acceptance rule (verdict equality per scripted input,
> a script for each handled interaction) and by opening each interactive
> figure live once for the eye-check exhibit.

## Agent-flow / user-flow edge cases

Walk 1, a reader opens a migrated figure: card route
(`src/webapp/routes/figure.ts`) compiles `attach/figure.ts` → type check
(`figure-sketch-check.ts`) finds no retired name → module and validated
manifest fields go to the browser → `FigureMount.tsx` imports
`@ianb/dapple/browser`, the wrapper calls `mountFigure` with the entry's
exports, `manifest` and the GPU renderer. Way out:
unmount calls `dispose` on the `MountHandle` (same call as today).

Walk 2, a reader opens an unmigrated figure after the deploy: type check
reports `the canvas export (renamed to size)` → `REMOVED_LINE` (widened)
matches → the notice shows. Way out: the figure's source is rewritten; the
next compile is clean; nothing is stored, so nothing needs clearing.

Walk 3, a box agent edits a figure: edits `figure.ts` → `bbx figure run
<card>` → type check, run with `inputs.json`, stale-manifest warning if
`accepts` changed → `--manifest` to rewrite → reads `transcript.md` and
snapshots. Way out: none needed; `_tmp/figure-run/` is
swept by existing housekeeping.

Each walk is re-run against the real code in the track that builds its hops;
the file:line for the new hops is recorded then.

- Wrong tag / wrong field: ADDRESSED. `--events`, `"frame"`, `"trigger"`
  give upstream's hint until the purge; after it, a plain type or parse error.
- Stale ref: ADDRESSED. A card whose `entry` still names the old file fails
  with the existing `no entry`/missing-file error.
- Two agents on one card: no new state; unchanged.
- Hand-edit drift: a hand-edited `dapple.json` with an unknown field fails
  upstream's `validateManifest` on the next run, with the field named.
- Fabricated free-form value: `description` in the manifest is free text;
  the eye-check exhibit shows it beside the figure.
- Validation error UX: upstream messages say `figure.ts` and `accepts`,
  which now match a box's files.
- Partial migration: Walk 2. Local boxes are never half-migrated in place:
  work happens on copies and is copied back whole after landing.
- Stored state that never clears: `_tmp/figure-stills/` loses its sweep;
  removed by hand in Tracks 5 and 6. A manifest's generated fields go
  stale when `accepts` changes; every run warns until `--manifest` is run.

## NOT in scope

- Purging migration hints upstream: follows this plan; the boxholder is told
  when the boxes are done.
- A registered or agent-applied migration for unknown boxes: the boxholder
  chose hand migration.
- Running manifest moments from `bbx figure run` (`--moment`, a default
  `preview`): `inputs.json` is the standing script; moments in a box
  manifest are optional authored data until something reads them.
- Powderhorn regions, and SVG as the renderer for untimed box figures: both
  change what a reader sees; each needs its own decision.
- Rendering preview images from moments in the app (card thumbnails): the
  manifest makes it possible; nobody asked.
- `<DappleFigure>` in views: the host does not import `@ianb/dapple/react`.
- p5, three and d3 figures: untouched.
- The 22 dapple cards under boxes' `_tmp/` scratch: scratch, not figures.
- The failed deploy run of 14 December 05:01 UTC seen in `bin/deploy-status`:
  unrelated; reported to the boxholder.

## Open design questions

None open. Settled by the agent after review: every migrated figure gets a
`title` and a `description` (it is the accessible description); no moments.

## Knowledge audits

Changed concepts, each an existing `knows_directly` entry to update and run
before landing: `figure-dapple-runtime`, `figure-dapple-import-rule`,
`figure-dapple-examples`, `figure-dapple-check`, `figure-dapple-api-docs`,
`figure-dapple-docs-start`. New concept, one new entry:
`figure-dapple-directory` (a dapple figure is `figure.ts`, `inputs.json`,
`dapple.json`; `bbx figure run <card> --manifest` rewrites the manifest's
generated fields). Removed:
`figure-dapple-stills`.

## What will hold this after it ships

- Unit tier: runner option mapping and transcript-line parsing as pure
  functions with tests; the notice regex against upstream's real messages
  (taken from the pinned copy's source in the test, so a rewording upstream
  fails here at the next pin).
- Existing tiers: `figure-gpu.test.ts` and the smoke fixture
  (`pnpm --dir beebox release && pnpm --dir beebox smoke`) run a migrated
  figure through the packed CLI.
- The starter is run by a test (`bbx figure new` then `bbx figure run`), so a
  pin that breaks the starter fails.
- Box figures are held by their own `inputs.json` and the whole-box
  `bbx figure run`. No new test tier.

## Implementation order

As carried out; the order differs from the first draft because the pin
cannot be committed without the host changes (Track 1, Depends on).

1. "Before" frames on the old pin for local and production figures.
2. Upstream commits, pushed.
3. Guard changes, committed alone.
4. Stills removal, committed on the old pin (it type-checks there).
5. One commit: the pin, the box-docs generator, mount and route, runner and
   manifest, starter and fixture, schema instructions, audits.
6. Track 7 moves; `pnpm doc-graph`.
7. Track 5: one figure by hand as the rehearsal (13 of 13 captures
   identical across engines), then the rest by workers on disjoint figure
   sets, Powderhorn in its own copy.
8. Re-pin to the last upstream commit; cross-model review of the branch;
   eye-check exhibit to the boxholder.
9. Landing (the boxholder's ask): merge, deploy, copy the local figures
   back, the Track 6 write, then tell the boxholder the boxes are done so
   the hint purge can start upstream.

## Rollout shape

Tests first per track, named above; done-when is those tests passing,
`pnpm typecheck` clean, the change-selected suite, release and smoke, and
every figure meeting Track 5's acceptance rule or sitting on the eye-check
list. Data migration is by hand on copies; after the deploy the changed
files are applied to each real box (Track 5, step 8); the transition state
between deploy and that step is the notice.

Review of the branch (codex gpt-6.2-sol, 14 December), adjudicated by the
agent. Fixed: the schema text's gesture declaration, the box guide's command
recipe, the starter under reduced motion, a comment tripping the
`mountSketch` scan, the manifest's export name (`bbxFigureManifest`), every
manifest refusal shown as a figure error, the no-adapter test's expected
warnings, the fallback label after `rest`, the retired-name check reading a
symlink's target text. Not changed: an entry or manifest that is a symlink
into another figure, a read-only attach directory at `--manifest`, and a
timeout in the instant between the transcript and the run record; none is
reachable in an ordinary box. The production write is authorized: the
boxholder chose the option whose text said so.

Carried out on 14 December 2026 after the merge (`539e491d2`) and deploy:
the migrated files were applied to the local boxes (no file had
changed since the baseline; every figure runs clean on main's engine) and
committed in each; the three production figures were written to their two
boxes, run clean there with each box's engine, and committed. The Powderhorn
box's two figures reach the server by that box's own update. A Mac `tar`
stream carries `._*` sidecar files: the production write staged them and the
box's commit hook refused a staging folder named `_content` under `_tmp/`;
both were removed by explicit path before the commit. Use
`COPYFILE_DISABLE=1 tar` and a staging folder with another name.

The host's own `mountSketch was renamed to mountFigure` line
(`figure-sketch-check.ts`) is a migration hint too; it goes when upstream's
hints are purged.
