# Working in dapple

Use dapple to see what a program draws (figures, simulations, generative
figures, interactive canvas toys, `DappleFigure` embeds) without a live
browser. Commands here run from the root of this repository. In the Bee Box
monorepo, where dapple is the `dapple/` directory, see the last section.

Before writing a figure, read [docs/start.md](docs/start.md) whole; its index
names the topic file in `docs/` for each feature. [USING.md](USING.md) covers
running, inputs, capture and `<DappleFigure>`; the
[examples](USING.md#examples) show how the pieces fit. For work on the
renderer, see `RENDERER.md` in the repository.
Search docs/ and USING.md for figure guidance and src/examples/ for working code.

For character motion, projected bodies, clothing or animated sprites, read
[the character guide](for-agents/character-animation.md). It covers pose comparisons and
optional Three.js authoring. If a local workshop is present, read its
README under experiments. Keep its source and raw assets out of Dapple.

For paper cutouts and generated poses, see [Animate a drawing from paper](for-agents/hand-drawn-animation.md).
Dapple ships separate commands for local cutout and Codex image editing.
For a requested image edit of a hand drawing, delegate a pose to Codex with
`node for-agents/art.mjs pose <drawing.png> "<pose>" --out <result.png>` and
inspect the result. Background removal alone uses `node for-agents/art.mjs frames`.

## The loop

1. Write `figure.ts` in its own directory. Declare the inputs it needs in
   `accepts` and run `pnpm cli manifest <figure-dir>` to generate or refresh
   `dapple.json`. It can live anywhere; give the commands absolute paths
   when it is outside this repository, since they run from here.
2. Render it: `pnpm cli run <figure-dir> --inputs <inputs.json> --out out [--seed 42] [--ticks 120]`.
   Give it a dedicated output directory. Each run empties `--out` before
   type-checking the figure. Setup, type and figure errors exit 1 and go in
   the transcript. Warnings alone exit 0 with a closing count. Read them
   and inspect the snapshots even on a clean run.
3. Read `out/transcript.md`; its inline snapshots render in tools that
   show Markdown images. `pnpm cli sheet out` lays snapshots side by side
   in one PNG. It defaults to eight evenly spaced ticks for timed runs
   and all captures for untimed runs.
4. Fix and re-run with the same inputs to compare snapshots.

If `DAPPLE_CHECKPOINTS` is set, each recorded run (including sibling images) is saved as a checkpoint. Setup failures are skipped. Add
`--note "what you changed and why"` to each `run` so the record reads as a story.

Script interactions as inputs: one inputs file is a test, a reproduction, and a
demo. Name what a click should land on and aim at it with `"target"`; for an
unnamed spot, compute coordinates from the figure's own position math (inputs
for tick N arrive before its `tick` message). Pin a tick the capture policy
would skip with `{ "tick": 40, "type": "snapshot", "label": "peak" }`.

Use determinism to verify. Add params that land ticks on round instants (a
`timeScale`) or draw a readout of the model's belief, then spot-check chosen
ticks against the closed form. Only aesthetic targets need many iterations.

## Live page

`pnpm cli page <figure-dir>… --out page.html` builds one self-contained page
with the figure's controls, frames per second and symbol costs; it opens
from `file://` with automatic renderer selection or an override such as `?renderer=svg`. Without `--out`
it writes `dapple-pages/<name>.html` under the working directory outside Bee Box. To measure jank, `cli perf`
([docs/perf.md](docs/perf.md#measuring-in-a-browser)).

## GPU

One heavy GPU process at a time on a machine: several at once have crashed the
GPU driver. The package's `cli`, `examples:check` and GPU tests run through
`src/headless/with-gpu.sh`, which execs the command under the executable that
`DAPPLE_GPU_WRAPPER` names, if any (a machine-wide lock). Use the same
wrapper for other GPU work.

## Audit norms

- Verify by snapshots, not logs. Logs state what the code believes; render-only
  bugs (stale labels, ghosting, phantom shapes) show only in the PNGs.
- Report only what a stranger would see in the image. Self-grades of a final
  image drift from the pixels; ask for independent eyes on aesthetic results.

## Changing dapple itself

- **Docs** are produced from `facts/` (see `facts/PRODUCE.md` in the repository). Edit the facts, not
  `docs/`.
- **Lint.** The repository's two-parameter rule exempts examples, gallery
  figures and GPU fixtures.
- **Examples.** Add one only when it shows what the docs do not: one directory,
  `src/examples/<name>/`, with `figure.ts`, `dapple.json` and `inputs.json`.
  End a sequence with a snapshot. On a timeline, make a snapshot the
  last entry at the final tick. The figure's header comment opens with
  its one point and names the doc section that links it.
  Add it to `src/browser/app/registry.ts`, then run `pnpm run examples:check`:
  it fails on a warning and on a scripted input that reads `(unhandled)`. Do
  not commit PNGs or transcripts. The one render kept in the repository is
  `docs/brush-samples.jpg`, which the owner allowed on 15 December 2026
  ("You can commit this one png. It should be small."; it became a JPEG the
  same day, at the owner's suggestion, because it is smaller); when a brush changes,
  `pnpm run brush-samples:build` renders the `brush-samples` example and
  writes the picture again.
- **Exports.** The package paths a figure may import are one list,
  `src/core/helper-modules.ts`; its header names the readers. A module's
  fields are picked in `toTeaModule` (`src/headless/tea-load.ts`),
  `coerceModule` (`src/browser/coerce-module.ts`) and
  `src/react/SketchFigure/figure/view.tsx`; the static check is
  `src/headless/sketch-types.ts`. A new runtime export from a helper subpath
  goes in that subpath's list in `test/exports/motion.test.ts` once it keeps
  no state and needs no capability.
- **Experiments.** The owner asked that experiments be written down, kept
  or not; `EXPERIMENTS.md` in the repository quotes the request and holds
  the entries. Add an entry for each measured experiment. For illustration
  and animation research, [the working queue](research/README.md) links
  open questions to earlier studies. Update the relevant entry with the
  result and the next decision. Register a new technique as
  `uninvestigated` in [technique decisions](research/techniques.md) before
  the trial. Update its tag in place with evidence, including when discarded.
  Record sources in [credits](research/credits.md) and keep attribution with
  reused material. Run `node research/check.mjs` to check the tags.
- **History.** A document that records the past (a finished plan, the
  reasoning behind a change, a migration guide) goes in
  [history/](history/README.md) under a name that starts with its date.
  Write a new dated file rather than revising an old one.
- **The owner's words.** Where a document records the owner's
  instructions or decisions, quote them with their date, and label
  anything an agent inferred or chose as the agent's, so a later reader
  does not take it for something the owner approved. The owner asked for
  this on 13 December 2026 (quoted in EXPERIMENTS.md).
- **GPU tests** go in `*.gpu.test.ts` files; `pnpm test` runs those one at a
  time, after the rest. `pnpm run test:cpu` runs the others.
- **The site.** `pnpm site --out <dir>` builds dappledraw.dev: the front
  page, the gallery and the examples playground; a push to `main` publishes
  it. `/codapple/` comes from the codapple repository's `site` branch, added
  at deploy (`.github/workflows/pages.yml`). A finished gallery figure lives in `gallery/<slug>/`:
  `figure.ts`, its siblings, `dapple.json` with `title`, `description`,
  a `preview` naming a moment in `moments`, optional `hosts.gallery.page`
  for a full-page script and `hosts.gallery.fill` for a map that hears the
  viewport, and `about.md` describing what the figure uses in dapple, how it was made,
  what the agent got right on its own and what took pushback, with each
  technical term defined. The repository is public: commit only what the
  owner approved for publication.

## In the Bee Box monorepo

There dapple is a pinned copy at `dapple/` of a commit of this repository
(`dapple/UPSTREAM`), without `site/` and `gallery/`. Change it here, push,
then run `bin/dapple-update <commit>` in the monorepo; its pre-commit check
refuses edits made to the copy.

- Commands run from the monorepo root as `pnpm --dir dapple …`, so their
  paths are relative to `dapple/`.
- `src/headless/with-gpu.sh` uses the monorepo's `bin/with-gpu` lock; wrap
  other GPU work, including a `bin/browse` visit to a live page, in it.
- Bee Box's commit checks read the copy: American spelling outside
  `history/`, backticked file paths that must exist (outside `history/` and
  `EXPERIMENTS.md`), and its type check compiles `src/` without
  `exactOptionalPropertyTypes`. Its file-layout check does not cover the copy.
- A box figure is a figure directory (`figure.ts`, `inputs.json`,
  `dapple.json`) in a card's attach folder. Bee Box mounts it with the
  entry's named exports as the module, and `bbx figure run` loads the same
  exports and writes the manifest's generated fields with `manifestFacts`
  (`beebox/src/schemas/figure.ts` has the box's rules). To exercise the shipped
  declarations and helper bundles, run
  `pnpm --dir beebox release && pnpm --dir beebox smoke`.
- `cli page` without `--out` writes to the monorepo's `dev/dapple-pages/`
  and prints its dev-router URL. A one-off probe goes in the root `scratch/`
  (ignored; `dapple/scratch/` is not), kept 14 days by the worktree cull.
