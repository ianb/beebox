# Working in dapple

Use dapple to see what a program draws (sketches, simulations, generative
figures, interactive canvas toys, `SketchFigure` embeds) without a live
browser. Commands here run from the root of this repository. In the Bee Box
monorepo, where dapple is the `dapple/` directory, see the last section.

Before writing a sketch, read [docs/start.md](docs/start.md) whole; its index
names the topic file in `docs/` for each feature. [USING.md](USING.md) covers
running, events, capture and `<SketchFigure>`; the
[examples](USING.md#examples) show how the pieces fit. For work on the
renderer: [RENDERER.md](RENDERER.md).

## The loop

1. Write the sketch. It can live anywhere; give the commands absolute paths
   when it is outside this repository, since they run from here.
2. Render it: `pnpm cli run <sketch.ts> --events <events.json> --out out [--seed 42] [--frames 120]`.
   Each run empties `--out` first. `run` type-checks the sketch first. A type
   or run error exits 1, listed in the transcript; warnings exit 0 with a
   closing count: read them, each names a fix.
3. Read `out/transcript.md`; its inline frame images render in tools that
   show Markdown images. `pnpm cli sheet out` lays chosen frames side by side
   in one PNG.
4. Fix and re-run. A re-run reproduces the exact pixels.

If `DAPPLE_CHECKPOINTS` is set, each render is saved as a checkpoint; add
`--note "what you changed and why"` to each `run` so the record reads as a story.

Script interactions as events: one events file is a test, a reproduction, and a
demo. Name what a click should land on and aim at it with `"target"`; for an
unnamed spot, compute coordinates from the sketch's own position math (events
for frame N dispatch before frame N's `draw`). Pin a frame the capture policy
would skip with `{ "frame": 40, "type": "snapshot", "label": "peak" }`.

Use determinism to verify. Add params that land frames on round instants (a
`timeScale`) or draw a readout of the model's belief, then spot-check chosen
frames against the closed form. Only aesthetic targets need many iterations.

## Live page

`pnpm cli page <sketch.ts>… --out page.html` builds one self-contained page
with the sketch's controls, frames per second and picture costs; it opens
from `file://` in a browser with WebGPU. To measure jank, `cli perf`
([docs/perf.md](docs/perf.md#measuring-in-a-browser)).

## GPU

One heavy GPU process at a time on a machine: several at once have crashed the
GPU driver. The package's `cli`, `examples:check` and GPU tests run through
`src/headless/with-gpu.sh`, which execs the command under the executable that
`DAPPLE_GPU_WRAPPER` names, if any (a machine-wide lock). Use the same
wrapper for other GPU work.

## Audit norms

- Verify by frames, not logs. Logs state what the code believes; render-only
  bugs (stale labels, ghosting, phantom shapes) show only in the PNGs.
- Report only what a stranger would see in the image. Self-grades of a final
  frame drift from the pixels; ask for independent eyes on aesthetic results.

## Changing dapple itself

- **Docs** are produced from [facts/](facts/PRODUCE.md): edit the facts, not
  `docs/`.
- **Examples.** Add one only when it shows what the docs do not: one sketch,
  `src/examples/<name>-tea.ts`, with no sibling helpers, and one events file,
  `<name>-tea-events.json`, whose last frame holds a snapshot. Its header
  comment opens with its one point and names the doc section that links it.
  Add it to `src/browser/app/registry.ts`, then run `pnpm run examples:check`:
  it fails on a warning and on a scripted input that reads `(unhandled)`. Do
  not commit PNGs or transcripts.
- **Exports.** The package paths a sketch may import are one list,
  `src/core/helper-modules.ts`; its header names the readers. A module's
  fields are picked in `toTeaModule` (`src/headless/tea-load.ts`),
  `coerceModule` (`src/browser/coerce-module.ts`) and
  `src/react/SketchFigure/figure/view.tsx`; the static check is
  `src/headless/sketch-types.ts`. A new runtime export from a helper subpath
  goes in that subpath's list in `test/exports/motion.test.ts` once it keeps
  no state and needs no capability.
- **GPU tests** go in `*.gpu.test.ts` files; `pnpm test` runs those one at a
  time, after the rest. `pnpm run test:cpu` runs the others.
- **The site.** `pnpm site --out <dir>` builds ianb.github.io/dapple: the front
  page, the gallery and the examples playground; a push to `main` publishes
  it. A gallery piece is a finished sketch in `gallery/<slug>/`:
  `sketch-tea.ts`, its sibling files, `piece.json` with `title`,
  `description` (the card's one line), the still's `frame` and optional
  `events`, `page` (a full-page piece's script) and `fill` (the map covers
  the page and hears the shown part as its `viewport` param), and `about.md`: what the piece uses in dapple, how it was made,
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
- A module imported from outside its directory is an entry, and the
  pre-commit layout check places tests and helpers by it. Before a plan names
  a path, run `pnpm --dir beebox layout-check --explain dapple/src/<dir>`.
- A box figure's default-export factory (`beebox/src/schemas/figure.ts`) and
  `bbx figure run` also read a sketch's exports. To exercise the shipped
  declarations and helper bundles, run
  `pnpm --dir beebox release && pnpm --dir beebox smoke`.
- `cli page` without `--out` writes to the monorepo's `dev/dapple-pages/`
  and prints its dev-router URL. A one-off probe goes in the root `scratch/`
  (ignored; `dapple/scratch/` is not), kept 14 days by the worktree cull.
