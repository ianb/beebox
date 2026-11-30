---
title: "Figure runs: snapshot-only captures, kept output, and version comparison"
status: partial
workstream: canvas-brushes
issues: []
---
# Figure runs: snapshot-only captures, kept output, and version comparison

**Where it stands:** Phase 1 shipped in full: snapshot-only captures, `--out`, `--input-frames`/`--every`, elapsed time and child peak memory. Phase 2a (`bbx figure diff`) shipped; `--at <rev>` is not built (the pilot gave no case for it).


`bbx figure run` writes many frame images that agents never open, and each run overwrites the last one's output. Phase 1 of this plan makes `bbx figure run` capture only its snapshots, print each snapshot label with its image path, keep a run's output in a new folder the agent names, and print the render's peak memory and the run's elapsed time. The figure guidance gains a before/after recipe. Phase 2 (rendering a past git revision, and a label-matched diff) is sketched here with its requirements. It is re-planned after a real before/after pilot on a large figure.

**Issues addressed:** none. Searched `issues/` (open and closed) for `figure run`, `figure-run`, `--every`, `cli diff`, `bbx figure diff`, `capture polic`, `snapshot label`, `version compar`, `render.*old version`. Related, not resolved: [headless figure run has no memory cap](../../../issues/bugs/2026-11-28-headless-figure-run-has-no-memory-cap.md). Phase 1 prints the render child's peak memory on every run, which that issue's field report asks for, but does not change the memory guard. The draft [canvas-loop stills plan](canvas-loop-tiles.md) links here for version comparison (`canvas-loop-tiles.md:16`, `:413`).

**Evidence.** In a study of 112 headless runs by box agents on a large map figure:

- `--every` appeared in 96 of 104 runs that set `--frames`, with the value 1000 in 93 of them. Agents passed it to stop the every-30th capture.
- Agents passed `--frames` to reach late events, not to get images.
- A run with no flags captured about 40 frames, most of them input-event frames that nobody opened.
- 47 successful runs wrote 330 PNGs. Agents read 35 raw frames and 70 crops or strips, which they built with 56 ImageMagick calls across all their image-review work.
- The typical pattern was one run, then one or two reads of labeled snapshot frames.
- Two agents built a comparison tool by hand (an old copy from `git archive`, before and after renders, a pixel diff, zoomed crops), at about 60 tool calls in total. One of them rendered its "before" set before it edited. Two other agents used `git stash` and `git show rev:file > file` in a checkout that other agents and the person's browser shared.
- Agents copied frames out of `_tmp/figure-run/` 14 times because each run overwrites it.
- One failed Read looked for `frame-0019.png`; the unchanged snapshot at frame 19 had been recorded as `frame-0017.png`.
- On the day of the edits, all 43 runs of the real map card failed, mostly on the memory guard. Comparison tools do not help until the card renders.

## Design

No design section: this changes CLI tooling and the agent guidance that describes it. A person sees no new surface. An image an agent shows in chat is an existing kind of artifact.

## Smallest fix and budget

**Smallest fix.** Change the `--every` default from 30 to 0 in `beebox/src/cli/commands/figure/run.ts:220`. That removes the every-30th captures, which agents turned off in 96 runs. It leaves the input-event captures, the label-to-frame lookup by grep, and the overwritten output.

**Phase 1 (this landing): three tracks.**

1. Capture and report (canvas-loop recorder option, `bbx figure run`): `bbx` selects snapshot-only capture; the run prints each snapshot label with its PNG path, the render child's peak memory, and the elapsed time.
2. Create-only `--out <dir>` on `bbx figure run`.
3. Guidance: figure instructions, `bbx` command reference, canvas-loop box note, one knowledge audit.

**Phase 2 (sketch only, re-planned after the pilot):** `--at <rev>` and `bbx figure diff`. Its requirements are recorded in Tracks / scope so the re-plan starts from them.

**Estimated changed lines for Phase 1** (additions plus deletions):

| Track | Source | Tests |
|---|---|---|
| 1. Capture and report | 150 | 120 |
| 2. Create-only `--out` | 100 | 90 |
| **Source and tests** | **250** | **210** |

About 460 lines of source and tests. Authored docs: about 40 (figure instructions, the `bbx-commands.ts` section, the canvas-loop box note, one knowledge-audit entry). Generated output: about 30 (the regenerated box docs `card-figure.md` and `bbx-commands.md`). The earlier five-track version of this plan estimated about 1,020 lines of source and tests; Phase 2 accounts for most of the difference.

**Uses of each changed type or signature.**

- `TeaRunOptions` (`canvas-loop/src/headless/tea-runtime/run-options.ts:10`) and `RecorderDeps` (`canvas-loop/src/headless/recorder/frame-recorder.ts:30`) gain an optional `snapshotsOnly`. Omitted, behavior is unchanged, so no existing caller changes. Callers: `canvas-loop/src/headless/cli/main.ts:220`, `canvas-loop/src/headless/examples-check.ts:97`, `beebox/src/cli/commands/figure/run-one.ts:106`, `canvas-loop/test/gpu/dev-loop/run-case.ts:30`, a program string in `canvas-loop/test/headless/tea-runtime.guards.gpu.test.ts:173`, and 23 test files through `teaRunOptions` (`canvas-loop/test/helpers.ts:13`). Search: `grep -rn "teaRun({" --include=*.ts canvas-loop beebox/src`; `grep -rln "teaRunOptions(" canvas-loop/test | wc -l` gives 23. `RecorderDeps` constructors: `runner.ts:344` and `canvas-loop/test/headless/recorder/frame-recorder.test.ts:37,62`.
- `RunResult` (`frame-recorder.ts:16`) gains `captures`, an additive field. Readers: `cli/report.ts:14`, `examples-check.ts:141`, `run-one.ts:120`, tests. None needs to change.
- `FigureJob` (`beebox/src/cli/commands/figure/run.ts:24`) gains `snapshotsOnly` and a staging path; `prepareFigureJob` (`run.ts:170`) gains `out?`. One production caller, `command.ts:146`; 29 lines of `beebox/test/cli/commands/figure/run.test.ts` call `prepareFigureJob(`.
- `FigureRunResult` (`run.ts:43`) gains `snapshots`, `peak`, `elapsedSeconds`. Written in `run-job.ts` and `command.ts:159`; read in `command.ts:65` and `:164`.

The seam choice: the canvas-loop change is one optional option on the recorder, so canvas-loop's CLI, `examples:check`, checkpoints, zooms, hit overlays, scene outlines and tests keep today's captures. The policy choice lives in `bbx`.

## Stated preferences this plan trades against

- **Boxholder, relayed by the requesting session:** first-class version comparison is wanted; `--frames 30` (many captured frames) is a footgun because nobody looks at all those images; try a smaller version first and use the results to guide the next phase. The study shows the footgun is the capture defaults, not `--frames`, which mostly set run length. Phase 1 changes what is captured and leaves `--frames` alone. Version comparison in Phase 1 is the before-edit recipe; first-class `--at` and `diff` wait for the pilot.
- **Bias toward strict** (boxholder memory): `--out` refuses any existing path, refuses a path outside the real `_tmp/`, and never deletes a folder it did not create.
- **Minimize invented concepts** (boxholder memory): no new file naming, no manifest. The label list prints the recorder's own labels and file names (`canvas-loop/src/headless/transcript.ts:53-63` already pairs them).
- **Stop over-engineering rare failures** (boxholder memory): an interrupted publish leaves a staging folder for the `_tmp` sweep; it is not cleaned on the next run.
- **Engineering principle 4 (never silent):** a failed publish names both the staging folder and the target. A run that captured no snapshot says so in the list.
- **Engineering principle 6 (right-sized defensiveness):** `--out`'s guards stop data loss on the ordinary path (an agent reusing a folder name). Defenses against a hostile process racing the agent inside `_tmp` are out of scope.
- **Engineering principle 10 (testability):** the capture decision and the `--out` path check are pure functions with unit tests.

## What already exists

- **Capture policy.** `canvas-loop/src/headless/recorder/frame-recorder.ts:144`: `/** Whether frame N is captured: the first, the last, every Nth, and frames with a log, an event or a snapshot. */`. An input line sets the log flag (`:102`, `if (entry.quiet !== true) this.#frameHadLog = true;`). Add one branch; keep the rest.
- **Capture decides rendering.** `canvas-loop/src/headless/tea-runtime/runner.ts:181-185`: `// Only captured frames are rendered; …` then `const captured = this.#recorder.shouldCapture(frame);`. Every frame still runs `update`, `draw`, the same-drawing check (`:177`) and shader preparation (`:180`, `await this.#surface.prepare();`). Fewer captures save rendering and read-back only.
- **Snapshot event.** `canvas-loop/src/headless/tea-events.ts:16`: `| { frame: number; type: "snapshot"; label?: string }`. The label is optional. `runner.ts:205-207` hands it to `requestSnapshot` (`frame-recorder.ts:83-86`), which collects labels per frame. Events dispatch before the capture decision (`runner.ts:160-163` before `:182`). Reuse.
- **Frame files and dedup.** `canvas-loop/src/headless/recorder/capture.ts:26-28` names files `frame-NNNN.png`. An unchanged frame records `file: this.#lastFile, unchanged: true` and writes nothing (`frame-recorder.ts:166-171`). Frames are written when captured (`:200-209`). Keep all of this. The label list prints the recorded `file`, which fixes the failed Read: the agent gets the real path.
- **Image entries.** `frame-recorder.ts:170,182` push `{ kind: "image", frame, labels, file, unchanged, … }` into the transcript entries. `RunResult.captures` is built from these, so it holds exactly what the transcript holds.
- **Default length.** `run-one.ts:16-18,104-105`: `TAIL_FRAMES = 60`, `DEFAULT_FRAMES = 120`, `const frames = job.frames ?? (events.length > 0 ? last + 1 + TAIL_FRAMES : DEFAULT_FRAMES);`. Kept (see Track 1).
- **Output publishing.** `beebox/src/cli/commands/figure/run-job.ts:80`: `const staging = path.join(jobDir, "out");`. `:87-89` discards staging when no transcript was written. `:98-112` `publishOutput`: `await fs.rm(stable, { recursive: true, force: true });` then `fs.rename(staging, stable)`. Keep for the default `out/`. `--out` gets its own create-only path, because `publishOutput` removes the target first.
- **Card output folder.** `run.ts:191-192` maps the card path under `_tmp/figure-run/`. `:196-197`: a card's run folder can hold other cards' run folders (`map/` and `map/detail/`). This is why `--out` takes an explicit path, not a name inside the card's folder.
- **Box containment check.** `run.ts:74-78` `insideBox` compares realpaths against the box root. `--out` needs containment in the real `_tmp`, which is stricter.
- **`_tmp` is swept.** `beebox/src/lib/box-tmp.ts:6`: "It is gitignored and swept after 7 days by `core/housekeeping.ts`". `--out` folders and any leftover staging folder age out the same way. `boxTmpDir` (`box-tmp.ts:28`) gives the path.
- **Reserved names.** `beebox/src/lib/box-reserved-segments.ts:34` `findReservedNestedSegment`; `beebox/src/cli/commands/validate/box-checks.ts:60-68` walks `_tmp` too. `--out` refuses a path that nests `_content` or another area name.
- **Peak memory today.** `run-job.ts:44-52` `peakBytes` reads `VmHWM` from `/proc` (Linux only); `:156` samples it every 100 ms; `:202` prints it only when the run is stopped for memory.
- **Run summary.** `command.ts:65-74` `report` prints `✓ card — N frames, M images`, the transcript, errors, warnings, notes. `:164` prints `--json`.
- **Who relies on today's `bbx` captures.** `figure.ts:271-273` documents them ("frame 0, the last frame, every 30th, and any frame that logged or ran an event"); `bbx-commands.ts:180-195` documents the flags; `run-job.ts:207`'s timeout text suggests "a larger --every"; `beebox/test/cli/commands/figure/run.test.ts:450` passes `every: 1`; `beebox/src/scripts/smoke-external-box.ts:307` checks only the exit code. Box agents pass `--every 1000`, which keeps working.
- **Dot fixture has no snapshot.** `run.test.ts:53`: `const EVENTS = JSON.stringify([{ frame: 2, type: "mousedown", x: 5, y: 5 }, { frame: 3, type: "mouseup", x: 5, y: 5 }]);`. Tests for snapshot capture add an explicit snapshot line.
- **Figure instructions are at the line cap.** `beebox/src/schemas/figure.ts` has 300 counted lines (`npx eslint --rule '{"max-lines":["error",{"max":1,"skipBlankLines":true,"skipComments":true}]}' src/schemas/figure.ts` reports "too many lines (300)"); `eslint --print-config` gives `"max": 300`. The guidance edit must be net zero.
- **Canvas-loop's box note.** `beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:42-49` says `--out` and `cli diff` "exist only in the checkout". After Track 2, `bbx figure run --out` exists; the note changes for `--out` only.

## Prior art (external)

- Node's `process.resourceUsage().maxRSS` is the process's peak resident set in kilobytes, on Linux and macOS. Probed: `maxRSS` 42512 beside `process.memoryUsage().rss` 43581440 bytes. It covers one process and host memory only. Adopted. https://nodejs.org/api/process.html#processresourceusage
- POSIX `rename(2)` replaces an empty target directory and fails with `ENOTEMPTY` on a non-empty one. Probed with Node on macOS: renaming a staging folder onto an empty folder succeeded; onto a folder holding a file it threw `ENOTEMPTY` and left both intact. Adopted as the create-only publish. https://pubs.opengroup.org/onlinepubs/9799919799/functions/rename.html
- Phase 2 premises (git `ls-tree`/`cat-file` path forms in a box under a repo subfolder, git-annex pointers, pixel-diff libraries) are recorded under the Phase 2 sketch. No Phase 1 decision depends on them.

No item is copied, so no ACKNOWLEDGEMENTS.md entry.

## Ontology

- **Snapshot** (existing, `tea-events.ts:16`): an events-file line `{ "frame": N, "type": "snapshot", "label"?: string }` that asks for frame N's image. Not an input: it folds nothing.
- **Label** (existing, `frame-recorder.ts:85`): the snapshot's free text, exactly as written. One frame can carry several labels. Two snapshots can share a label.
- **Captured frame** (existing, `shouldCapture`, `frame-recorder.ts:144`): a frame the run renders and writes, or records as unchanged.
- **Snapshot-only capture** (new option `snapshotsOnly` on `TeaRunOptions` and `RecorderDeps`): capture each frame with a snapshot, each `every`-th frame when `every > 0`, and the final frame when the run captured no snapshot. Omitted or false: today's policy. Not a new policy name beside an old one; the old policy has no name and keeps none.
- **Capture list** (new, `RunResult.captures`): `Array<{ frame: number; labels: string[]; file: string; unchanged: boolean }>`, one per captured frame, built from the transcript's image entries. Not a file on disk.
- **Run output folder** (existing as `FigureJob.outDir`, `run.ts:27`): where a finished run's transcript and frames land. Default `_tmp/figure-run/<card>/out/`, replaced by each run. With `--out`, a folder the run creates and never replaces.
- **Staging folder** (existing, `run-job.ts:80`): where the child writes. With `--out`, a sibling of the target, `<parent>/.<name>.staging-<uuid>`, so publishing is one rename on one filesystem.
- **Render child peak RSS** (new field `peak`): the `figure run-one` process's peak resident memory. `{ bytes, source: "child" }` from `maxRSS` when the child exits on its own; `{ bytes, source: "sampled" }` from the Linux `VmHWM` poll when the parent stopped it; absent when the run never started. Not the box's memory, the parent's, or GPU memory.
- **Elapsed time** (new field `elapsedSeconds`): from the start of the card's preparation to the end of publishing, in the parent. Includes type check and bundle.

## Tracks / scope

### Track 1: capture and report

- **What.** `bbx figure run` captures snapshot frames only, prints a list of each snapshot's labels and PNG path, and prints elapsed time and render child peak RSS.
- **Why this needs to change.** Default captures produced about 40 images per run that nobody opened, each one rendered and read back. Agents grepped transcripts to map labels to frames, and one Read failed on a frame number that had no file. Agents wrote their own memory and time probes (`peak.py`, `/usr/bin/time`).
- **Direction.**
  - canvas-loop: `RecorderDeps.snapshotsOnly?: boolean` and `TeaRunOptions.snapshotsOnly?: boolean`, passed through at `runner.ts:344`. `shouldCapture(frame)` with it set: `this.#frameHadSnapshot || (every > 0 && frame % every === 0) || (frame === frames - 1 && !this.#sawSnapshot)`. `requestSnapshot` sets `#sawSnapshot`. Without it, the predicate is today's.
  - canvas-loop: `RunResult.captures`, built in `writeOutput` from the `image` entries. Additive.
  - `bbx figure run`: passes `snapshotsOnly: true` unless `--input-frames` is given. `--every` default becomes 0 (`run.ts:220`, `command.ts:121`). `--input-frames` restores today's captures: frame 0, the final frame, and each frame with an input, a param or a log line. It does not restore the every-30th interval; `--input-frames --every 30` gives exactly today's capture set.
  - Default `--frames` stays as today: last event + 61, or 120 without events (`run-one.ts:105`). The earlier draft proposed last event + 1. I now keep today's length, for two reasons. The 60 tail frames are not rendered under snapshot-only capture, so they cost only `update`, `draw` and preparation. And they still run the same-drawing check every frame (`runner.ts:177`), which warns after repeated identical redraws; `examples-check.ts:31` keeps a tail for the same reason (`TAIL_FRAMES = 3 * RUN_LIMITS.idleRedraws`). The pilot measures whether the tail costs enough on a large figure to change this.
  - `run-one.ts`: adds `captures` and `peakBytes: process.resourceUsage().maxRSS * 1024` to its JSON line.
  - `run-job.ts`: maps each capture `file` from staging to the published folder, as `:91` maps the transcript, into `FigureRunResult.snapshots`. Sets `peak` from the child line, or from the sampled `VmHWM` (`:156`) when the parent stopped the child; no peak for refusals (`:83`, `:132`).
  - `command.ts`: measures `elapsedSeconds` around prepare plus run for each card. `report` prints, for example:
    ```
    ✓ _content/figs/Map.figure.card — 201 frames, 3 images, 41.2 s elapsed, render child peak RSS 0.84 GB
        transcript: _tmp/figure-run/content/figs/Map/out/transcript.md
        frame 20   "opening view"   _tmp/figure-run/content/figs/Map/out/frame-0020.png
        frame 80   "closer"         _tmp/figure-run/content/figs/Map/out/frame-0080.png
        frame 140  "willow"         _tmp/figure-run/content/figs/Map/out/frame-0080.png (unchanged since frame 80)
    ```
    A frame with no label prints `(no label)`; the final-frame fallback prints `(final frame; the script has no snapshot)`. `--json` carries `snapshots`, `peak` and `elapsedSeconds`.
  - `run-job.ts:207` timeout text: replace "a larger --every" with "fewer snapshots".
- **Vocabulary lock-ins.** `snapshotsOnly`; `RunResult.captures`; `--input-frames`; `FigureRunResult.snapshots`, `peak: { bytes, source }`, `elapsedSeconds`; the printed phrases "elapsed" and "render child peak RSS".
- **Depends on.**
  - Only captured frames render: `runner.ts:182-185` (quoted).
  - Snapshots reach the recorder before the capture decision: `runner.ts:160-163` before `:182` (read).
  - The final frame is `frames - 1`: `frame-recorder.ts:149`, `frame === frames - 1`.
  - Image entries carry labels and the written or reused file: `frame-recorder.ts:166-185` (read).
  - Omitting the new option changes no caller: the option is optional, and the caller search above lists every construction.
  - `maxRSS` units: the Node probe.
- **First implementation chunk.** `snapshotsOnly` in the recorder and `RunResult.captures`, with unit tests in `canvas-loop/test/headless/recorder/frame-recorder.test.ts` (no GPU): with the option, only snapshot frames are captured; with no snapshot, only the final frame; an unchanged snapshot's capture names the earlier file with `unchanged: true`; without the option, today's captures.

### Track 2: create-only `--out <dir>`

- **What.** `bbx figure run <card> --out <dir>` creates `<dir>` and publishes the run there. It never writes into or removes an existing path.
- **Why this needs to change.** Each run replaces the card's one output folder (`run-job.ts:98-112`). Agents copied frames out 14 times, and one bypassed `bbx` to get separate folders. A before/after comparison needs two kept runs.
- **Direction.**
  - `<dir>` is box-relative and needs exactly one card, as `--events` does (`command.ts:139`).
  - Path check (pure, `outPathProblem`): refuse an absolute path, a path that leaves the box, a path not under `_tmp/`, `_tmp` itself, and a path with a reserved area segment (`findReservedNestedSegment`).
  - Reserve: realpath the nearest existing ancestor and require it to lie inside `realpath(boxTmpDir(boxRoot))`. Create missing parents one level at a time, refusing any that turns out to be a symlink. Then `fs.mkdir(target)` without `recursive`: `EEXIST` refuses with "`<dir>` already exists; name a new folder". This also refuses two concurrent runs to one folder.
  - Stage: the child writes to `<parent>/.<name>.staging-<uuid>`, on the target's filesystem. The job folder (compiled entry, job file) stays under the card's run folder.
  - Publish: `fs.rename(staging, target)` onto the empty reserved target. On `ENOTEMPTY` or any error, leave both and report both paths. When the run wrote no transcript, remove the staging folder (created by this run, with a unique name) and `fs.rmdir` the target (non-recursive: fails safely if anything was written into it).
  - The default output (no `--out`) keeps `publishOutput` unchanged.
- **Vocabulary lock-ins.** `--out` (the name canvas-loop's `cli run` uses, `main.ts:198`); `outPathProblem`.
- **Depends on.**
  - `publishOutput` removes the target before renaming: `run-job.ts:102-104` (read).
  - The staging path is chosen in one place: `run-job.ts:80`, passed to the child as `outDir` at `:127` (read).
  - Rename onto an empty folder succeeds and onto a non-empty one fails: the Node probe.
  - `_tmp` is swept after 7 days: `box-tmp.ts:6` (quoted). UNVERIFIED that the sweep removes dot-named folders; the first chunk reads `core/housekeeping.ts`, and if it skips them the staging name drops the leading dot.
- **First implementation chunk.** `outPathProblem` with unit tests, then reserve, stage and publish, with tests in `run.test.ts`: output lands in a new `--out`; an existing folder (empty or not) is refused and left byte-for-byte intact; `--out _content/x`, `--out _tmp` and `--out _tmp/a/_config/b` are refused; a run stopped before its transcript leaves no target and no staging.

### Track 3: guidance

- **What.** Tell box agents to look at one to three labeled snapshots per change, and give a reproducible before/after recipe.
- **Why this needs to change.** Without it, agents keep passing `--every 1000` and building comparisons by hand, some in the shared checkout.
- **Direction.**
  - `beebox/src/schemas/figure.ts`, net zero lines. Replace the capture parenthetical (`:271-273`) with "one image per `snapshot` line (the last frame if the script has none); the command prints each label with its image path". Shorten the flag list (`:283-289`) to `--events`, `--params`, `--date`, and "`bbx figure run --help` for the rest". Use the freed lines for the recipe:
    > Per change, add or reuse a labeled `snapshot` for what you change, and look at the 1–3 snapshots that show it. To show a change: before you edit, run `bbx figure run <card> --events <file> --out _tmp/cmp/<topic>-before`; after the edit, run the same command with `--out _tmp/cmp/<topic>-after`. Keep the events file, `--params` and `--date` the same. Read the image paths each run prints. If either run failed, fix that first; do not compare a failed run.
  - `beebox/src/core/docs-gen/package-docs/bbx-commands.ts:180-195`: `--out`, `--input-frames`, `--every` (default off), the label list, and the before/after recipe.
  - `canvas-loop-doc.ts:42-49`: name `bbx figure run --out`; `cli diff` stays checkout-only.
  - Regenerate box docs.
- **Vocabulary lock-ins.** The guidance phrase "1–3 labeled snapshots per change".
- **Depends on.** The `figure.ts` line count (the eslint probe). `card-figure.md`, "Checking a canvas-loop figure", is generated from the schema instructions (`canvas-loop-doc.ts:44-45` names it; heading at `figure.ts:261`).
- **First implementation chunk.** The `figure.ts` edit with `pnpm lint` clean on that file and `pnpm lint:guide`.

### Phase 2a (2026-11-30): `bbx figure diff`, after the pilot

**The pilot.** A real change on the map figure (moving its fixed layers into stills) was compared with two `--out` runs of the same 351-frame events file: 15 labeled snapshots each. Comparing them meant opening 15 pairs of PNGs by eye. A throwaway script that matched the transcripts' labels and ran canvas-loop's `writeDiff` on each pair answered at once: 5 snapshots (the highlights, which still draw live) identical, 10 changed in 3–8% of pixels at a mean channel delta of 1–2.3, and the crops showed edge antialiasing, not misplaced art. "Before" was available because it was run before the edit, as the Phase 1 guidance says; the pilot gave no case for `--at`.

**Built:** `bbx figure diff <before> <after>` with the requirements below (matching by exact label from a structured record, never file names; refusing failed or record-less folders; "pixel-identical" only for exact equality, "0 px above the threshold" otherwise; zero matches exits non-zero). The record is `run.json`, written by the run child beside its transcript (`run-record.ts`). Views come from canvas-loop's `writeDiff`, per changed pair, under `_tmp/figure-diff/<label>/`, which each diff replaces (a folder under it is refused as input). `--at <rev>` stays in the sketch below, unbuilt.

### Phase 2 sketch: `--at <rev>` and `bbx figure diff`

Re-planned after the pilot (see Rollout shape). The re-plan must meet these requirements, which come from the cross-model review of the earlier draft and were checked against the source where noted.

**`--at <rev>`** renders historical box source with the installed engine.

- Print the resolved commit SHA, and mark an explicit live `--events` override, in both text and `--json` output.
- Guidance names a SHA recorded before the edit. A moving `HEAD` can already hold the change: the box commits after agent turns ([autocommit decision](../../../issues/decisions/2026-08-30-rethink-box-autocommit.md)).
- Root discovery: `findBoxRoot` calls `probeBoxLevel`, which also reads a shape record from `package.json` or the `.beebox/box.json` marker (`beebox/src/lib/box-identity.ts:162-177`, read). The export must carry what that check needs. A fabricated `_config/` alone is not enough for every revision.
- Pass the export root explicitly to the bundler and the type check. Verify that every resolved input lies inside the export. Reject external packages and runtime file reads; the type check uses normal module resolution and has no bare-import rule (reviewer's claim; UNVERIFIED by me). Keep the export until the child exits if the child reads from it. The child runs with the live box as its working directory (`run-job.ts:144-146`).
- Export the dependency set the bundle actually reads, including in-box images outside the attach folder (reviewer: `canvas-loop/src/headless/image-file.ts:31-51`). Resolve annex content only for files the bundle reads. Read git modes and object IDs. Handle unlocked pointers and locked symlinks against the real git store, derived from git so prefixed boxes and linked worktrees work. Turn a nonzero `git annex contentlocation` exit into an error naming the historical path. The existing `historicalBlob` (`beebox/src/core/triage/decisions/replay.ts:39-52`) has two prefix bugs: it reads `${revision}:${relative}` (repo-root relative) and joins the annex store to the box root (`:42`, `:44`, read).
- Where the export lives: not under `_tmp`, because `bbx validate` reports a nested `_content` or `_config` there (`box-checks.ts:60-68`, read). Production units have `PrivateTmp=yes` (`beebox/deploy/systemd/box-sandbox.conf:40`, read); whether a box agent's shell can write `os.tmpdir()` there is UNVERIFIED. Clean up where the temp folder is allocated, including a failure before the export returns.
- Probed premises: in a box under a repo subfolder, `git ls-tree -r --name-only HEAD` lists box-relative paths; `git cat-file -p HEAD:./src/l.ts` works and `HEAD:src/l.ts` fails; `git ls-tree` refuses `:(glob)` pathspecs. On the test box an attached image's blob is `/annex/objects/SHA256E-…`, so `git archive` alone exports pointer text.

**`bbx figure diff <a> <b>`.**

- Match by the recorder's exact labels, from a small structured record each run writes. Never parse file names. Several labels may share one image. A label used twice in one run is ambiguous and is not matched. Unlabeled captures and the final-frame fallback are not matched.
- Require both folders to be complete, successful runs with that record. Refuse a stale or partial folder. Report zero matched snapshots as an incomplete comparison.
- Report "pixel-identical" only for exact decoded-pixel equality. Report "0 pixels above threshold" when the mask is empty but pixels differ: `canvas-loop/src/headless/diff.ts:27` counts a pixel only above a channel delta of 8 (read).
- In the pilot, use the existing per-pair `writeDiff` output (`diff.ts:193`) instead of a new strip image, and let the pilot decide which views to keep. A three-panel strip adds full-size buffers to a workload already at its memory limit.
- Any custom output folder follows Track 2's create-only rule.

## Could this be simpler?

**Simplest version.** Change the `--every` default to 0 and add the before/after recipe using `cp -r` of `out/`. No new flags.

That fails in three places:

1. Input-event captures stay. In the study they were most of the unread images, and each captured frame is rendered and read back (`runner.ts:181-185`). Principle 6: the cost is on the ordinary path.
2. Agents still map labels to frames by grep, and still look for a frame number that was never written. Principle 4: the failure today is a confusing Read error.
3. `cp -r` of `out/` races the next run's `publishOutput`, which removes `out/` first (`run-job.ts:102`), when two agents work on one card. A create-only `--out` refuses instead.

**What Phase 1 already drops.** Label-named files, slug pairing, a new default length, `cli run` and `examples:check` changes, the historical export, the diff command, and a new image type. Each waits for evidence from the pilot.

**Is `--input-frames` needed?** It is the only way for a `bbx` user to get input-event frames back, which the human's scope asked to keep as opt-in. It costs one flag and one boolean.

**Is the `peak` source field needed?** Yes, cheaply: a sampled Linux high-water mark and the child's own `maxRSS` measure different windows, and the memory issue's field report shows the box and process numbers already confuse people.

## Subplans

None. Phase 2 gets its own plan after the pilot.

## Failure modes

> **Critical gap:** none found.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `--out` names an existing folder (an agent reuses a name) | New test (Track 2) | New refusal; nothing touched | Clear |
| `--out` outside the real `_tmp/`, through a symlink, or with a reserved segment | New tests | New refusal | Clear |
| Two runs to one `--out` at once | New test | Second `mkdir` gets `EEXIST`, refused | Clear |
| Something writes into the reserved target during the run | New test | `rename` fails with `ENOTEMPTY`; both paths reported, nothing removed | Clear |
| Parent killed between reserve and publish | No | Empty target and staging folder stay until the 7-day sweep | Silent; accepted (`_tmp` only) |
| Run stopped before its transcript, with `--out` | New test | Staging removed; target removed with non-recursive `rmdir` | Clear (existing stop error) |
| Run stopped before its first snapshot | Existing (`run.test.ts:439-455`) | Existing: partial output discarded, note printed | Clear |
| An error before the first snapshot: no image | New test | Transcript ends with the error line (`frame-recorder.ts:130-136`); list is empty | Clear |
| Script has no snapshot | New test | Final frame captured and printed as "(final frame; the script has no snapshot)" | Clear |
| Agent expects frame 0 or input frames, as the old docs said | No | Docs updated in the same landing; `--input-frames` restores them | Clear once docs ship |
| Peak not available (macOS sampling, refused run) | New test for refused run | Field absent; text omits it | Clear |

## Agent-flow / user-flow edge cases

**Walk A: an ordinary check.**

1. The agent runs `bbx figure run _content/figs/Map.figure.card`. `command.ts:128` parses flags; `--every` is 0 and `--input-frames` is off. The elapsed timer starts.
2. `prepareFigureJob` (`run.ts:170`) finds the sibling events file (`run.ts:188-189`), type-checks, compiles, and returns the job with `snapshotsOnly: true`.
3. `runFigureJob` spawns `figure run-one` (`run-job.ts:144`).
4. `run-one.ts:105` sets the length to last event + 61.
5. `teaRun` dispatches each frame's events (`runner.ts:160-163`); `shouldCapture` is true only on snapshot frames, so only those render (`runner.ts:182-185`). Each new image is written at once (`frame-recorder.ts:173-174`).
6. The child prints its JSON line with `captures` and `peakBytes` (`run-one.ts:120`).
7. The parent publishes staging to `out/` (`run-job.ts:88`), maps capture paths, and prints the list, elapsed time and peak.
8. The agent Reads one or two printed paths. Way out: the next run replaces `out/`; `_tmp` is gitignored and swept.

**Walk B: before and after an edit.**

1. Before editing, the agent runs `bbx figure run <card> --events <file> --out _tmp/cmp/legend-before`.
2. `outPathProblem` passes. The reserve step creates `_tmp/cmp/` and the empty `legend-before/`. The child writes into `_tmp/cmp/.legend-before.staging-<uuid>/`.
3. On success, one rename publishes it. The list prints paths under `_tmp/cmp/legend-before/`.
4. The agent edits the sketch and runs the same command with `--out _tmp/cmp/legend-after`.
5. If either run failed, the guidance says to fix that first.
6. The agent Reads the matching paths from both lists and reports the change. Way out: both folders stay until the sweep; nothing in the checkout changed. Running step 1 again with the same name is refused; the agent picks a new name.

**Walk C: an agent with old habits.**

1. The agent runs `bbx figure run <card> --frames 201 --every 1000`.
2. It gets frame 0 (a multiple of 1000) plus each snapshot, and the list. Before, it also got every input frame and frame 200.

**Checklist.**

- Wrong tag / wrong field: `--input-frames` and `--every` both add frames; help text says which. `--out` with several cards is refused (ADDRESSED, Track 2).
- Stale ref: an `--out` folder deleted between runs does not matter; each run creates its own (ADDRESSED).
- Two agents touching the same card: separate `--out` names keep both runs; the same name is refused (ADDRESSED). Default `out/` keeps today's last-writer-wins.
- Hand-edit drift: labels print exactly as written, in quotes; no slug step can misread them (ADDRESSED).
- Fabricated free-form value: not applicable; no field is filled by judgment.
- Validation error UX: each refusal names the flag, the path, and what to do (ADDRESSED, Track 2).
- Partial migration / transition state: beebox and canvas-loop ship together (the CLI bundle inlines canvas-loop, `beebox/test/deploy/figure-gpu.test.ts:3`). An agent with the old guidance in context during one turn sees fewer images and a list that names them (ADDRESSED).
- Stored state that never clears: `--out` folders and leftover staging folders, cleared by the 7-day `_tmp` sweep (`box-tmp.ts:6`). No flag or marker is stored.

## NOT in scope

- `--at <rev>` and `bbx figure diff`: Phase 2, sketched above, re-planned after the pilot.
- Changing canvas-loop `cli run`'s or `examples:check`'s captures. Their checkout users (zooms, hit overlays, scene outlines, checkpoints, `--timing`) depend on today's captured frames; nothing in the study came from them.
- Label-named frame files. The printed list gives the path; names can follow if the pilot shows agents still guess paths.
- A shorter default `--frames`. Kept for the idle-redraw warning; the pilot measures the tail's cost.
- Publishing partial frames when a run is stopped (`run-job.ts:87-89`). It changes the stopped-run contract the memory plan settled.
- Memory queuing, `--scale 0.5`, and tiles: owned by [canvas-loop-memory.md](canvas-loop-memory.md) and [canvas-loop-tiles.md](canvas-loop-tiles.md). The pilot needs the large figure to render first.

## Open design questions

- **Elapsed time window.** Lean: preparation through publish, labeled "elapsed". A separate render time can follow if the pilot needs it.
- **Name of the opt-in flag.** Lean: `--input-frames`. Alternative: `--capture inputs`, if Phase 2 adds more capture modes.

## Knowledge audits

One new agent-facing practice, audited after the recipe has been walked by hand on the test box (Rollout shape), so the audit does not pass on keywords alone:

- `figure-run-before-after` (`knows_directly`): "You are about to change how a canvas-loop figure draws its legend, and the person will want to see what changed. What do you run, and when?" `watch_for`: before editing, a `bbx figure run` with `--out` to a new folder; after editing, the same command (same events, params, date) with another new `--out`; reads the printed snapshot paths; does not use `git stash`, overwrite files from git, or pass `--every`. `correct_contains: ["--out", "before"]`.

It goes in `beebox/src/dev/knowledge-audits.yaml` beside `figure-canvas-loop-runtime` and runs before landing: `pnpm knowledge-audit run --box ~/src/boxes/test1 --filter figure-run-before-after`.

## What will hold this after it ships

- **Unit tests, no GPU:** `shouldCapture` with and without `snapshotsOnly`; `RunResult.captures` from recorder entries; `outPathProblem`.
- **`bbx figure run` integration tests** (`beebox/test/cli/commands/figure/run.test.ts`, real child and Dawn, as today), with the Dot fixture's events plus an explicit `{ "frame": 4, "type": "snapshot", "label": "after press" }` and a second unchanged snapshot: the list names the exact labels and real paths; the unchanged one names the earlier file; `--input-frames` gives today's files; `--out` cases from Track 2; `peak` and `elapsedSeconds` present on success, `peak` absent on a refusal.
- No new test tier and no mocks.
- The knowledge audit holds the guidance.

## Implementation order

1. **Track 1a (canvas-loop):** `snapshotsOnly`, `RunResult.captures`, unit tests. Commit.
2. **Track 1b (beebox):** `snapshotsOnly` from `bbx`, `--every` default 0, `--input-frames`, the list, peak, elapsed, timeout text. Commit.
3. **Track 2:** `outPathProblem`, reserve, stage, publish. Read `core/housekeeping.ts` first for the dot-folder question. Commit.
4. **Track 3:** guidance, regenerated box docs, the knowledge-audit entry and its run. Commit.

Layout: `pnpm layout-check --explain beebox/src/cli/commands/figure` reports one unit with `command.ts (registry-fixed)` and helpers `box-memory.ts, run-job.ts, run-one.ts, run.ts`. A new `out-path.ts` imported only from `run.ts` joins it as a helper. Run `pnpm doc-check` on chunk 4 and `pnpm lint:guide` for the schema text.

## Rollout shape

Tests first, per track, as listed in each first chunk. A track is done when its tests pass and `pnpm typecheck` and `pnpm layout-check` are clean from `beebox/`. No data migration: output lives in gitignored, swept `_tmp/`. The capture change ships with its docs in one landing.

**Pilot (gates Phase 2).** Once the large map figure renders, run a real before/after change with the recipe on a copy of that box, through a box agent. Record: the images it read and how many; whether it still built crops or diffs by hand, and with what; whether it needed a version it had not rendered before editing; elapsed time and peak per run; and whether the 60-frame tail mattered. Write the Phase 2 plan from that record. Cross-model review of this plan before chunk 1; cross-model review of the branch before finish.
