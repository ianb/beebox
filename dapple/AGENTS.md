# Working in dapple

Use dapple to see what a program draws (sketches, simulations, generative
figures, interactive canvas toys, `SketchFigure` embeds) without a live
browser. Real DOM or CSS app UI stays with the browse skill.

Before writing a sketch, read [docs/start.md](docs/start.md) whole; its index
names the topic file in `docs/` for each feature. [README.md](README.md) covers
running, events, capture and `<SketchFigure>`; the
[examples](README.md#examples) show how the pieces fit. The docs are produced
from [facts/](facts/PRODUCE.md): edit the facts, not `docs/`. For work on the
renderer: [RENDERER.md](RENDERER.md).

## The loop

1. Write the sketch.
2. Render it from the repo root: `pnpm --dir dapple run cli run <sketch.ts> --events <events.json> --out out [--seed 42] [--frames 120]`.
   `--dir` runs the command in `dapple/`, so the paths are relative to it. Each run empties `--out` first.
   `run` type-checks the sketch first. A type or run error exits 1, listed in the transcript; warnings exit 0 with a closing count: read them, each names a fix.
3. `Read out/transcript.md`; its inline frame images render in `Read`.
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

## Examples

Add an example only when it shows what the docs do not. An example is one
sketch, `src/examples/<name>-tea.ts`, with no sibling helpers, and one events
file, `<name>-tea-events.json`, whose last frame holds a snapshot. Its header
comment opens with its one point and names the doc section that links it.
`draw` returns lists (`.map`, `&&`, components), and a pointer hits by name.
Add it to `src/browser/app/registry.ts`, then run
`pnpm --dir dapple run examples:check` before commit: it fails on a
warning and on a scripted input that reads `(unhandled)`. Do not commit PNGs
or transcripts.

## Before a commit that adds or moves a module

The pre-commit layout check refuses a test or helper in the wrong directory.
A module imported from outside its directory is an entry. An entry with at
least one helper only it reaches is a unit; beside another entry, the unit
moves to `<subject>/` with the prefix dropped and the entry not named after
the directory (a registry-fixed entry stays put). A library file near the
300-line cap has no room, and the extraction it needs can create such a unit.
Before a plan names a path, run
`pnpm --dir beebox layout-check --explain dapple/src/<dir>` on the
destination with the new importer in mind.

## Changing what a sketch exports or imports

The dapple package paths a sketch may import are one list,
`src/core/helper-modules.ts`; its header names the main readers, Bee Box's
figure check and bundlers included. At run time the module's fields are picked
in `toTeaModule` (`src/headless/tea-load.ts`: CLI, `examples:check`,
`bbx figure run`), `coerceModule` (`src/browser/coerce-module.ts`),
`src/react/SketchFigure/figure/view.tsx`, and a box figure's default-export
factory (`beebox/src/schemas/figure.ts`); the static check is
`src/headless/sketch-types.ts`. A new runtime export from a helper subpath goes
in that subpath's list in `test/exports/motion.test.ts` once it keeps no state and needs no capability. To exercise the shipped declarations and
helper bundles, run `pnpm --dir beebox release && pnpm --dir beebox smoke`.

## GPU

- One heavy GPU process at a time on a machine: several at once have crashed
  the GPU driver. The package's `cli`, `examples:check` and GPU tests take the
  machine-wide lock themselves through `src/headless/with-gpu.sh`: the
  monorepo's `bin/with-gpu` inside beebox, or the executable
  `DAPPLE_GPU_WRAPPER` names (a second one waits and says who holds it). Wrap any other GPU work in it: `bin/with-gpu <cmd…>`,
  including a `bin/browse` visit to a live page.
- A test that opens a GPU device goes in a `*.gpu.test.ts` file. `pnpm test`
  runs those one at a time, after the rest.
- A one-off probe or renderer prototype goes in the root `scratch/` (ignored;
  `dapple/scratch/` is not) and runs under `bin/with-gpu`. To try a shader
  change without touching `src/`, copy `dapple/src` and its
  `tsconfig.json` there and symlink `dapple/node_modules` beside them.

## Live page

To try sketches live (controls, frames/s, picture costs),
`pnpm --dir dapple run cli page <sketch.ts>… [--name n] [--out file.html]`
builds one page and prints its dev URL (or, with `--out` outside `dev/`, its
path); the sketches can live outside the repo. To measure
jank, `cli perf` ([docs/perf.md](docs/perf.md#measuring-in-a-browser)). Keep
tools in tracked code: a worktree cull keeps `scratch/` for only 14 days.

## Audit norms

- Verify by frames, not logs. Logs state what the code believes; render-only
  bugs (stale labels, ghosting, phantom shapes) show only in the PNGs.
- Report only what a stranger would see in the image. Self-grades of a final
  frame drift from the pixels; ask for independent eyes on aesthetic results.
