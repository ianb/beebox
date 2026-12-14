---
title: "Update to December 2026 dapple and migrate box figures"
status: draft
workstream: dapple-migration
issues:
  - ../../../issues/code-quality/2026-11-28-dapple-tile-lowering-heap-churn.md
  - ../../../issues/features/2026-11-27-dapple-large-picture-pan-cost.md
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
visible effects follow from upstream and are recorded here, not designed
here. A figure that declares no time draws with SVG in the browser, so it
also works on a device without WebGPU. Figures that use the `bristle` brush
look different, because upstream redrew that brush.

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
  manifest command is about 350. The docs generator is about 400.
- Authored documentation: about 600 (schema instructions, box docs,
  `docs/box-layout.md`, audits, retired plans moved).
- Generated output: the `dapple/` copy (1,100 files changed upstream),
  `doc-graph`, box docs.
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
  manifest command and a stale-manifest state (Track 3). The cheaper options
  (keep names; rename without a manifest) were offered and not chosen.
- The boxholder, 14 December, on production: "I migrate them by hand". No
  registered migration is written. This trades away automatic handling of a
  box that this plan does not know about; the "being updated" notice and
  `bbx figure run` cover such a box.
- The boxholder, 14 December: the local Powderhorn box is the source for its
  two figures; the server's copies are replaced.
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
- Box compiler with `@/` imports: `src/webapp/views/compiler/`. The manifest
  command must bundle through it, not through dapple's `bundleEntry`, which
  does not resolve `@/` (`dapple/src/browser/bundle.ts` plugins:
  `sketchImports, tsResolve, imageBytesPlugin`).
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
  scripted sequence or timeline. Other `*.json` scripts are named by a
  manifest moment or by `--inputs`.
- **Manifest**: `dapple.json`. Authored fields (`title`, `description`,
  `moments`, `preview`, `renderers`, `presentation`) and generated fields
  (`inputVersion`, `accepts`, `size`, `images`, `sound`, `summary`,
  `digest`). Not the card: the card keeps `runtime`, `entry`, `data` and
  embed `params`.
- **Moment** (upstream): a named point in a manifest: an inputs file, an
  optional tick, seed, clock, params.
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
  2. `figureManifest` takes an optional bundler, so a host with its own
     import resolution can produce the same generated fields and digest:
     `figureManifest(entry, { out?, check?, bundle? })`, where `bundle` has
     `bundleEntry`'s signature. Default unchanged.
  3. `src/headless/input-gate.ts:124` hardcodes `figure.ts`. With the "full
     directory" decision this is now correct for boxes; no change.
  4. `bin/dapple-update.ts` `updateToCheckout`: copy a symlink as a symlink.
  5. `UPSTREAM_ONLY` stays as it is. Nothing in the copied tree imports
     `gallery/` or `site/` (UNVERIFIED by me; agent search). `history/`,
     `for-agents/` and `.claude-plugin/` are copied.
- **Vocabulary lock-ins.** `bundle` option name upstream.
- **Depends on.** The trial errors above (run by me, output in the session
  scratch). Whether commit guards accept `history/` (68 files),
  `for-agents/` and the symlink: not yet run; the first chunk runs
  `bin/dapple-update <commit>` and reads the hook output. A guard refusal is
  fixed upstream when it is about content and in the guard's kept-literal
  list when it is a false match; a guard is not weakened without asking.
- **First chunk.** Upstream commit with items 1 and 2 and its tests; push;
  `bin/dapple-update <that commit>`; commit. The tree does not type-check
  after this commit; Track 2 follows directly.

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
    figure's manifest as `manifest` (Track 3).
  - *Factory*: the default export becomes
    `(dapple, { mount, figure }) => dapple.mountFigure(mount, { module: { accepts, size, init, update, draw }, initialParams: figure.params })`.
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
    script is `inputs.json` (`run.ts:214`). `run-job.ts:24` matches
    `[tick N]` and `[input N]`. Run records and `bbx figure diff` read
    `captures.json` in place of parsing file names.
  - *Notice*: `REMOVED_LINE` also matches `was renamed to` and
    `move the "…" export into accepts`.
  - *Renderer*: the host passes no `renderer`; upstream's default stands
    (SVG for an untimed figure, GPU retry on unsupported features). The
    `svg:not([viewBox])` patch and `[&_svg]:!h-auto` (`FigureMount.tsx:169-173,208`)
    apply to d3 figures; scope them so they skip `.dapple-figure` if the
    browser check in the first chunk shows distortion.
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
  generated fields and reads it at mount.
- **Why.** The boxholder chose the full directory. It gives each figure a
  description (`aria-description`), a renderer preference, and named moments.
- **Direction.**
  - `bbx figure run <card>` refreshes the generated fields of
    `attach/dapple.json` on a clean type check, through
    `figureManifest(entry, { bundle: <box compiler> })`, before it renders.
    A separate `bbx figure manifest` command is not added: one command
    keeps the manifest current, and a figure that was run is never stale.
  - `bbx figure run <card> --moment <name>` runs a manifest moment
    (`momentRun`); with no script argument and no `inputs.json`, the
    `preview` moment runs when the manifest names one.
  - The whole-box form (`bbx figure run` with no card) does not write; it
    reports `stale dapple.json` as a warning per figure.
  - The figure route serves the manifest with the module; the mount wrapper
    passes it. A missing or unparsable manifest mounts without it and logs
    one console warning. A stale digest is not checked in the browser.
  - `bbx figure new` (the starter) writes `figure.ts`, `inputs.json` and a
    `dapple.json` with `title` and an empty `description`.
- **Vocabulary lock-ins.** `--moment`; `dapple.json` in box layout docs.
- **Depends on.** `figureManifest` body: `dapple/src/headless/manifest.ts:22-60`,
  read by me; it uses `bundleEntry` and so needs Track 1 item 2. Whether the
  box compiler can return the dependency list the digest needs: the source
  recorder in `compiler/sources.ts` does this today (UNVERIFIED; read it in
  the chunk, and keep it instead of deleting it in Track 2 if so).
- **First chunk.** `figureManifest` call with the box bundler behind
  `bbx figure run <card>`, with a test on the smoke fixture: run writes the
  generated fields, a second run writes nothing, an edit changes the digest.

### Track 4: guidance and docs

- **What.** Everything a box agent or a developer reads about figures.
- **Direction.** Rewrite the dapple part of the `figure` schema
  instructions (`src/schemas/figure.ts`) for `accepts`, `size`, `summary`,
  `figure.ts`/`inputs.json`/`dapple.json`, ticks, buttons, regions, and cut
  it: the copied `dapple.md` now opens with one complete example, so the
  schema text points there and keeps only what is Bee Box's (factory,
  `@/` imports, embed params, checking). Budget: the dapple section shrinks
  from about 190 lines to at most 110. Rebuild `dapple-doc.ts` on upstream's
  current file list (drop `draw-pictures`, `stills`; add `draw-symbols`,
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

  repository; the worklist is in the session scratch and, if it must
  persist, in `private-issues/`.
- **Why.** Every one uses `canvas`, separate input exports and `frame`
  type-check on the current pin.
- **Direction.**
  1. *Before frames, first, on the old pin.* For each figure,
     `bbx figure run <card> --out <scratch>/before/<figure>` with main's
     engine, each scripted file in turn. Six figures cannot run; they get no
     "before" and go on the eye-check list.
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
     `group`; write `description` and one `preview` moment in `dapple.json`;
     run; `bbx figure diff` against "before".
  4. *Acceptance per figure*: type check clean, run clean (no error, no
     `(unhandled)` scripted input), and every labeled snapshot identical to
     "before", except documented differences: miter corners, self-crossing
     fills, and the three figures that use `bristle`. A timed figure moved
     to `request` time is compared at the same ticks with `--ticks`.
  5. *Eye-check list for the boxholder* (local exhibit, not committed):
     figure with an accepted difference, each with before and after images.
  6. *Powderhorn.* The picture book tiles itself with `picture`/`place`
     grids. Follow upstream's migrated gallery version: subjects become
     regions with `cullBox` and detail by zoom. This is a rewrite of its
     layering, not a rename, so pixels will differ; it goes on the eye-check
     list with the same journey script. Its site builder
     (`src/tricks/lib/site/` in that box) depends on dapple class names and
     host options (`engage`, `onEvent`, `inspect`, `setParam`) and resolves
     dapple through the engine link; migrate and run its build. The atlas
     plate imports the picture book's generated data; migrate the two
     together. The four event modules in other cards' attach directories
     import back into the picture book; their relative paths change with the
     rename.
  7. *Trash figure*: not migrated; it imports a module that no longer
     exists. It stays in trash.
  8. *Copy back at landing*: after main has the new engine, copy the
     migrated files into the real local boxes and commit in each box.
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

- **What.** Five figures in three production boxes: two are Powderhorn's
  (replaced by the local migrated files), three are in two other boxes.
- **Direction.** Before landing: copy the three figures' attach directories
  and cards to the session scratch over `deploy/prod-ssh` (read only), make
  "before" frames with main's engine in a throwaway box, migrate as in
  Track 5. After the deploy reports healthy: write the files back as each
  box's user, `bbx figure run <card>` there, commit in the box, and open
  each figure through `deploy/prod-browse` headless. For Powderhorn, write
  the local box's `_content/map/` figure files and whatever they import;
  list the file set and show it to the boxholder before writing, because the
  server copy is two days older and the write replaces it. Remove
  `_tmp/figure-stills/` where present.
- **Depends on.** The five figures and their entries: listed by me over
  `deploy/prod-ssh` on 14 December. The boxholder's permission to write:
  given 14 December for this action. How the Powderhorn box normally moves
  between this machine and the server: unknown; see Open design questions.
- **First chunk.** Read-only copy and "before" frames.

### Track 7: retirement

Move `docs/plans/dapple-tiles.md` and `dapple-tiles-phase2.subplan.md` to
`unimplemented-plans/` or `implemented-plans/` by their real status; remove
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

What could still shrink: the manifest could be written only by upstream's
generator with no `--moment` in the host. `--moment` stays because a
manifest whose moments nothing in a box can run is dead data; it is one
option on an existing command.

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
| Manifest missing or unparsable at mount | frontend test | mount without it, console warning | clear to a developer, invisible to a reader (figure still works) |
| Manifest stale | run rewrites it; whole-box run warns | none in browser | stale `description` or renderer preference only |
| Production write lands partial (SSH drops) | none | box git: `git status` shows it; rewrite | clear |
| Scratch copy lost on reboot | none | bare repository checkpoints | clear |
| Commit guard refuses the copied tree | hook output | fix upstream or ask | clear |

> **Critical gap:** an input a figure uses but does not declare, on a path no
> script exercises. The figure runs clean and ignores the input in the
> browser. Reduce it in the plan: each migrated figure's `inputs.json` must
> exercise every pointer kind, key and button its `update` handles (the
> acceptance rule gains "no handled message kind without a scripted input"),
> and the eye-check exhibit opens each interactive figure live once.

## Agent-flow / user-flow edge cases

Walk 1, a reader opens a migrated figure: card route
(`src/webapp/routes/figure.ts`) compiles `attach/figure.ts` → type check
(`figure-sketch-check.ts`) finds no retired name → module and manifest go to
the browser → `FigureMount.tsx` imports `@ianb/dapple/browser`, the wrapper
calls `mountFigure` with `manifest` → SVG or GPU by declaration. Way out:
unmount calls `dispose` on the `MountHandle` (same call as today).

Walk 2, a reader opens an unmigrated figure after the deploy: type check
reports `the canvas export (renamed to size)` → `REMOVED_LINE` (widened)
matches → the notice shows. Way out: the figure's source is rewritten; the
next compile is clean; nothing is stored, so nothing needs clearing.

Walk 3, a box agent edits a figure: edits `figure.ts` → `bbx figure run
<card>` → type check, manifest refresh, run with `inputs.json` → reads
`transcript.md` and snapshots. Way out: none needed; `_tmp/figure-run/` is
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
  removed by hand in Tracks 5 and 6. `dapple.json` `digest` is rewritten by
  each run.

## NOT in scope

- Purging migration hints upstream: follows this plan; the boxholder is told
  when the boxes are done.
- A registered or agent-applied migration for unknown boxes: the boxholder
  chose hand migration.
- Rendering preview images from moments in the app (card thumbnails): the
  manifest makes it possible; nobody asked.
- `<DappleFigure>` in views: the host does not import `@ianb/dapple/react`.
- p5, three and d3 figures: untouched.
- The 22 dapple cards under boxes' `_tmp/` scratch: scratch, not figures.
- The failed deploy run of 14 December 05:01 UTC seen in `bin/deploy-status`:
  unrelated; reported to the boxholder.

## Open design questions

1. Should `bbx figure run <card>` write `dapple.json`, as planned, or
   should a check command never write into `_content`? Lean: write. The
   alternative is a second command and a stale state between them.
2. How does the Powderhorn box normally move between this machine and the
   server (its GitHub remote, or by hand)? The Track 6 write follows that
   path if one exists. Not inside a first chunk; asked of the boxholder
   before Track 6's write.
3. Whether the courseware box's 28 live figures all need a `preview`
   moment and `description`, or only `title`. Lean: `description` for all
   (it is the accessible description), `preview` only where a script exists.

## Knowledge audits

Changed concepts, each an existing `knows_directly` entry to update and run
before landing: `figure-dapple-runtime`, `figure-dapple-import-rule`,
`figure-dapple-examples`, `figure-dapple-check`, `figure-dapple-api-docs`,
`figure-dapple-docs-start`. New concept, one new entry:
`figure-dapple-directory` (a dapple figure is `figure.ts`, `inputs.json`,
`dapple.json`; `bbx figure run` keeps the manifest current). Removed:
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

1. Track 5 step 1 and Track 6 first chunk: "before" frames on the old pin.
2. Track 1: upstream commit, push, pin.
3. Track 2 first chunk (stills removal), then mount, runner, notice, small.
4. Track 3.
5. Track 4, Track 7. `pnpm doc-check`, `pnpm lint:guide`, layout check with
   the new and deleted paths.
6. Track 5 steps 2 to 7: one figure, then the rest, Powderhorn last.
7. Cross-model review of the branch; eye-check exhibit to the boxholder.
8. Landing (the boxholder's ask): merge, deploy, Track 5 step 8, Track 6
   write, then tell the boxholder the boxes are done so the hint purge can
   start upstream.

## Rollout shape

Tests first per track, named above; done-when is those tests passing,
`pnpm typecheck` clean, the change-selected suite, release and smoke, and
every figure meeting Track 5's acceptance rule or sitting on the eye-check
list. Data migration is by hand on copies, whole-box copy back after the
deploy; the transition state between deploy and copy back is the notice.
