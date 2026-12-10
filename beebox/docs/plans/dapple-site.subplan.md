---
title: "dapple's public site: a front page and a gallery on GitHub Pages"
status: active
workstream: canvas-brushes
issues: []
---
# dapple's public site: a front page and a gallery on GitHub Pages

This replaces Track 7's "Then, if the boxholder wants a gallery" step in
[dapple-split.md](dapple-split.md). The `ianb/dapple` repository publishes
a site on GitHub Pages: a front page that says what dapple is, a gallery of
finished pieces, and the existing teaching-example playground. A GitHub
Actions job builds the whole site on each push to `main` and deploys it.
Nothing built is committed.

Boxholder decisions (2026-12-09): "we should use github pages to publish
some frontpage for dapple, and examples with some gallery"; "there's
examples which are mostly for the agent, then some of what we've created I
guess is a gallery of final things that put them all together. We could try
lavapipe, yes."

## Design

No design section: the site is outside the box and changes nothing a box
user meets. What it shows is the boxholder's pick of finished pieces. The
page rules below cover what a visitor sees when a page cannot run.

## As built (2026-12-09)

The boxholder's feedback took the first release past the smallest version:
each piece has its own page, `gallery/<slug>.html` (a bar, the live sketch
or its still, and the piece's `about.md` rendered from Markdown). The
gallery shows that page in a dialog over the grid and puts the page's URL
in the address bar, so a page opened alone looks the same. The "custom
gallery page shell" deferred below is therefore built. Call of Cthulhu is a
page piece with its own build script. Code lives on the `site` branch of
ianb/dapple; publishing (merge to `main`, enabling Pages) waits for the
boxholder's yes.

## Smallest fix and budget

First release (cross-model review, 2026-12-09): a hand-written front page,
the existing playground as the "examples" page, and a gallery grid of
stills rendered in CI. Each still links to its piece's live page, built by
the existing `cli page --out`. Deferred: a custom gallery page shell and a
live hero on the front page; the live page's developer readouts (frames
per second, costs) stay for now.

Estimate: about 200 lines of TypeScript (`site/build.ts`), 80 of HTML/CSS
templates, 50 of workflow YAML, a line in `bin/dapple-update.ts`, and the
gallery pieces themselves (copied finished sketches, 10–40 KB each, not
counted).

## Stated preferences this plan trades against

- Built output is never committed (dapple-split Track 7: "pages and stills
  are build output, never committed"). Kept: CI builds everything.
- Track 7 named Cloudflare Pages by direct upload because "stills need a
  GPU; Pages' builders have none". The lavapipe probe below removes that
  premise, so GitHub Pages (the boxholder's ask) needs no local build step.

## What already exists

- `cli page`: `buildLivePage` (`dapple/src/browser/page-build.ts:99`,
  *"Type-check, bundle and write the page"*) bundles sketches into one
  self-contained HTML file with `bundleEntry` and `htmlPage`
  (`dapple/src/browser/bundle.ts:40`, `:60`).
- The live page is a developer view: *"a frames-per-second readout …, one
  fixed-height line of what new picture versions cost, and every error kept
  on screen"* (`dapple/src/browser/live-page.ts:1-3`). A gallery page needs
  a plainer shell.
- `mountSketch(mount, opts)` (`dapple/src/browser/mount.ts:312`) takes
  `panel`, `transport`, `engage`, `autoplay` and `onError` options.
- `pnpm build:playground <file>` writes the teaching-example playground
  (`dapple/src/browser/build.ts:15`).
- `cli run` renders a sketch headlessly to PNG frames.
- The monorepo copy leaves out upstream-only top-level entries:
  `UPSTREAM_ONLY` (`bin/dapple-update.ts:32`,
  `new Set([".github", "pnpm-lock.yaml", "pnpm-workspace.yaml"])`).

**Probe (2026-12-09, run 48362044650 on branch `pages-probe`):** on
`ubuntu-24.04` with `mesa-vulkan-drivers`, `vulkaninfo` reports `llvmpipe
(LLVM 20.1.2, 256 bits)`, and `cli run` renders bounce, brushes and shader
(120 frames each). The brushes frame 6 differs from the Mac render by mean
channel delta 0.27 with no pixel above the diff threshold.

## Prior art (external)

GitHub Pages' Actions deployment (`actions/upload-pages-artifact`,
`actions/deploy-pages`) publishes an artifact without a `gh-pages` branch.
That is the documented route for a site built in CI.

## Ontology

- **Teaching example:** `src/examples/<name>-tea.ts`, one feature each,
  written for agents. Shown on the site as the playground.
- **Gallery piece:** a finished composed sketch in `gallery/<slug>/`
  (`sketch-tea.ts`, its siblings, optional `events.json`, `piece.json` with
  title, one-line description and the still's frame).
- **Still:** one PNG frame of a gallery piece, rendered in CI.

## Tracks / scope

1. **Upstream layout.** `gallery/<slug>/` for pieces and `site/` for the
   build (`site/build.ts`, page templates, `site/tsconfig.json`). The lint
   config's roots and a `typecheck:site` script cover both; the plain
   `typecheck` script stays as it is, because the monorepo copy has neither
   directory.
2. **Build** (`pnpm site --out <dir>`): per piece, render the still and
   build the live page (`cli page --out`); the playground as
   `examples.html`; `index.html` with a short description, a code sample,
   links to the docs on GitHub, and the gallery grid. Every link is
   relative, so the site works under `/dapple/`. Each generated page
   carries the MIT notice in its footer. A piece that fails fails the build.
3. **Stills.** `piece.json` names a frame. The build renders with
   `--frames` through that frame and a capture at it (a `snapshot` event),
   reads the capture record in the transcript to find that frame's PNG,
   checks that it decodes, and copies only that file from a clean scratch
   directory. The build logs the GPU adapter it rendered with.
4. **Workflow** `.github/workflows/pages.yml`: on push to `main` and
   `workflow_dispatch` restricted to `main`; install lavapipe; build once;
   `actions/upload-pages-artifact`; a deploy job that needs the build, with
   `pages: write` and `id-token: write` and the `github-pages` environment.
   CI on every push also runs `pnpm site` into a scratch directory.
5. **Monorepo copy.** Add `gallery` and `site` to `UPSTREAM_ONLY`: the
   monorepo needs neither, and the layout check would reject them as extra
   source roots (it rejected the lint preset at the top level, dapple-split
   Track 1). The pin check is unchanged: it compares the copy with the
   pinned tree, which already leaves them out. Verify with one real
   refresh.
6. **Pieces.** The boxholder picks from a candidate sheet (an exhibit),
   then reviews the exact files (sketch, siblings, images) before any push,
   since the repository is public and a bundle embeds imported image bytes.
   Each is copied with imports rewritten to `@ianb/dapple`.

## Could this be simpler?

Simpler still: publish only the front page and the playground. That
leaves out the gallery the boxholder asked for. The gallery grid is static
HTML with stills, so it shows without WebGPU; only the linked live pages
need it. A custom page shell and live hero are cut from the first release.
Rendering the docs as HTML is cut: the front page links to the Markdown on
GitHub.

## Subplans

None.

## Failure modes

- **Lavapipe drifts or breaks on a runner image update:** stills render
  wrong or the build fails. A failed build keeps the last deployed site.
  Wrong-looking stills are visible on the site; no automated check.
- **A piece breaks after a library change:** CI runs `pnpm site`, so the
  push that breaks it goes red.
- **A visitor without WebGPU** (Firefox on some platforms, older Safari):
  the gallery grid still shows; a live page shows its mount error. A
  fallback inside the live page waits for the custom shell.
- **A still taken from the wrong frame** (the CLI samples every 30 frames
  and reuses an unchanged frame's PNG): track 3 resolves the frame through
  the capture record and fails the build when it is missing.
- **A still that depends on scripted input:** the linked live page starts
  from the sketch's defaults. `piece.json` frames are chosen so the still
  matches what a visitor sees first, or the description says what to do.
- **Size:** each page carries the library, about 1.3 MB; 30 pieces are about
  40 MB, under Pages' 1 GB site limit.
- **Private content:** a piece drawn from a real place, person or box data
  goes public. The candidate sheet flags these; only the boxholder's picks
  are copied.

## Agent-flow / user-flow edge cases

- An agent adding a piece: copy into `gallery/<slug>/`, write `piece.json`,
  run `pnpm site` locally (GPU lock through the wrapper), push. The repo's
  AGENTS.md gets three lines saying this.
- A monorepo agent never sees `gallery/` or `site/` (left out of the copy).

## NOT in scope

- Custom domain (default `ianb.github.io/dapple`).
- HTML rendering of `docs/`.
- Publishing the package to npm.
- Turning the teaching examples into gallery pieces.

## Open design questions

- Which pieces, and which is the front page's hero: the boxholder's pick
  from the candidate sheet.

## Knowledge audits

None: the monorepo's agents never meet this; the upstream AGENTS.md lines
are read when working there.

## What will hold this after it ships

CI runs `pnpm site` on every push, so a broken piece or build fails before
deploy. Pages keeps the last good deployment when a deploy fails.

## Implementation order

1. Tracks 1–3 locally with one candidate piece kept outside the repository
   and two teaching examples; preview the built site locally under a
   `/dapple/` path.
2. Track 5 in the monorepo.
3. Track 6: the boxholder's picks, reviewed file by file.
4. Track 4; push to `main` and enable Pages (source: GitHub Actions)
   after the boxholder has seen the built site.

## Rollout shape

Nothing with gallery content is pushed until the boxholder has reviewed the
files. The first push to `main` with the Pages workflow, and turning Pages
on, are the publish steps and get their own yes.
