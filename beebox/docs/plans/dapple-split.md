---
title: "Rename the drawing library to dapple and break it out as its own repo"
status: active
workstream: canvas-brushes
issues: []
---
# Rename the drawing library to dapple and break it out as its own repo

The deterministic WebGPU sketch library, formerly canvas-loop, is renamed
dapple everywhere (Track 6) and moves to its own public repository,
`ianb/dapple`, where it is developed from then on. The monorepo keeps a
pinned copy of it at `dapple/` and refreshes that copy on purpose. Examples
live in the same repository (Track 7). The name is the boxholder's decision,
2026-12-08.

**Issues addressed:** none in the queue. Searched `issues/` for "subtree",
"own repo", "separate repo", "split.*repo", "extract.*package",
"publish.*npm": no matching item. Related:
`issues/bugs/2026-12-02-figure-gpu-test-fails-dapple-marked.md`: the
deploy test lists three dapple runtime dependencies
(`beebox/test/deploy/figure-gpu.test.ts:30`) while `dapple/package.json`
has four, `marked` included. Track 3 must resolve it before using that test
as a gate.

## Design

No design section: nothing a person using a box sees changes. Box figures
keep working: the box migration `dapple-rename-2026-12` rewrites each figure
card's runtime id and each sketch's imports (Track 6). The examples are a
public page, not a box surface.

## Smallest fix and budget

**Smallest fix:** extract `dapple/`'s history into `ianb/dapple`
once, and from then on edit the library there. The monorepo's
`dapple/` becomes a pinned copy of a named upstream commit, refreshed by
one script and protected from hand edits by one check. Nothing about the
monorepo's build, deploy, worktrees or CI changes, because the copy is
ordinary files at the path everything already reads.

**Chosen design:** that, plus what makes the new repository build on its own
(Tracks 1–2), the copy mechanics (Tracks 3–4), the cutover (Track 5), and
later the rename (Track 6) and a minimal examples folder (Track 7).

**Estimate** (additions plus deletions):

| Part | Source and tests | Authored docs | Generated |
|---|---|---|---|
| Tracks 1–2, standalone-ready | 250–400 | 60 | standalone lockfile |
| Tracks 3–4, pinned copy, guard | 250–350 | 120 | none |
| Track 5, cutover | 50 | 80 | none |
| Track 6, rename | about 250 (migration and test) plus a mechanical rewrite of 649 files and 1,021 moved paths | in the rewrite | dev pages rebuilt |
| Track 7, examples folder | 200–300, upstream | 60 | built pages |

Track 6 is a **BIG CHANGE** by line count (the boxholder directed it,
2026-12-08: "Change everything! No canvas-loop should be left over. Only the
box migration should indicate canvas-loop"). Almost all of it is a scripted
text and path rewrite; the authored part is the migration.

## Stated preferences this plan trades against

- Boxholder, this session: "dapple should be its own repo, and then
  examples also"; "plan out the process of breaking it out, and maintaining
  this now-not-quite-a-monorepo"; "dapple is a very very utilitarian
  name … we should rename it too" (name pending); on lint: "it doesn't have
  to use personal-vibe-check, we could just copy things over, it doesn't have
  to track the same exact lint rules"; the `@ianbicking` npm scope is not
  available.
- **What the split costs:** a change that touches both the library and beebox
  (the 2026-12-07 trigger-button fix changed dapple's panel and was
  checked against beebox's figure CSS) becomes two commits in two
  repositories, with a pin update between. That is the price of "its own
  repo"; Track 4 keeps it to one command.
- `personal-vibe-check/AGENTS.md:84-87`: *"the package now ships TypeScript
  sources directly … and Node refuses to strip types for files under
  `node_modules`."* dapple has the same shape (`dapple/package.json`
  `exports` point at `.ts`, plus CSS and a types-only entry), so the monorepo
  keeps consuming it as linked source at a workspace path, not from a
  registry.
- Root `AGENTS.md`, bias toward strict: the pinned copy is checked equal to
  its upstream commit, not trusted.

## What already exists

- **History extraction.** `git filter-repo` is installed (`brew list
  git-filter-repo`). `git subtree split --prefix=dapple HEAD` did not
  finish in 10 minutes over the monorepo's 13,141 commits (2026-12-07).
  Use filter-repo, once.
- **Consumption at a fixed path.** `pnpm-workspace.yaml:37` *`- dapple`*;
  `beebox/package.json:130` *`"@ianb/dapple": "workspace:*",`*;
  tsconfig paths `beebox/tsconfig.base.json:40-46`; Vite serves the linked
  source (`beebox/src/frontend/vite.config.ts:123-130`); the CLI build inlines
  it (`beebox/src/scripts/build-cli/build/bundle.ts:36-40`); deploy ships the
  directory (`beebox/deploy/deploy.sh:550` *`SHIPPED_DIRS=(personal-vibe-check
  tap-check dapple beebox)`*); the deploy trigger matches it
  (`bin/deployed-paths.ts:22`). All of these keep working when the directory
  holds a pinned copy. Reuse, unchanged.
- **Packed installs read shipped docs.** `beebox/src/core/docs-gen/package-docs/dapple-doc.ts:72`
  returns the built box doc when `../dapple` is absent: deliberate, for
  installs without the source. Unchanged.
- **The router hashes the target checkout.** `site/sources.ts` takes the
  target checkout's `siteDir` (the router at
  `workstreams-app/src/router/server/site.ts:128` passes it), so its
  `../dapple` paths are relative to the worktree being served. Unchanged.
- **Lint.** `dapple/eslint.config.ts:1` *`import { vibeCheck } from
  "@ianbicking/personal-vibe-check/eslint";`*; the TEA sketch rules live in
  the same file (`:18` onward). Track 1.
- **GPU lock.** `dapple/package.json:70` *`"cli": "../bin/with-gpu node
  --import tsx src/headless/cli/main.ts"`* (also `test`, `examples:check`);
  `bin/with-gpu` execs `bin/with-slot.ts --gpu`, the machine-wide lock
  (`bin/with-slot.ts:19`). Track 2.
- **Page output.** `dapple/src/browser/page-build.ts:14,101` write to
  `<repo root>/dev/dapple-pages`; `:75-76` derive a dev-router URL from
  the `beebox-worktrees` layout. The CLI parser accepts `--out`, but the
  `page` branch drops it (`dapple/src/headless/cli/main.ts:244-246`).
  `src/browser/build.ts:14` and `src/dev-demo/build.ts:16` write into
  `../dev`. Track 2.
- **Names box code depends on.** `beebox/src/schemas/figure.ts:19` (stored
  runtime id); `dapple/src/core/helper-modules.ts:11` *`export const
  PACKAGE = "@ianb/dapple";`*; the box compiler's resolver matches
  `/^@ianb\/dapple\/[a-z]+$/`
  (`beebox/src/webapp/views/compiler/dapple-helpers.ts:55`); the starter
  writes the import into box files
  (`beebox/src/templates/builtins/starters.ts:159`). Track 6.
- **Precedent, reversed.** `personal-vibe-check` was a standalone checkout
  folded into the monorepo (root `AGENTS.md`: *"Edit it here; the old
  standalone checkout is stale."*): two editable copies drift. Here exactly
  one copy is editable; the other is checked.

## Prior art (external)

- `git filter-repo --subdirectory-filter`: https://github.com/newren/git-filter-repo
  (adopted for the one-time extraction; running a tool, no ACKNOWLEDGEMENTS entry).
- Vendoring a pinned upstream with a recorded revision (Go's `vendor/` with
  `modules.txt`; Chromium's `DEPS` and `README.chromium` per third-party
  directory): https://go.dev/ref/mod#vendoring (evaluated-only: the shape of
  Track 3's `UPSTREAM` file and check).
- Monorepo split mirrors (splitsh-lite): https://github.com/splitsh/lite
  (evaluated and rejected with the mirror model; see "Could this be simpler?").
- JSR accepts TypeScript sources: https://jsr.io/docs/publishing-packages
  (evaluated-only; the deferred registry decision).

## Ontology

- **dapple** — the library; today `dapple/`, `@ianb/dapple`.
- **upstream** — `ianb/dapple` on GitHub: where the library is developed
  after the cutover. Has its own `AGENTS.md`, lint, tests, CI, CHANGELOG.
- **pinned copy** — the monorepo's `dapple/` directory after the
  cutover: the files of one upstream commit, plus nothing.
- **pin** — `dapple/UPSTREAM`, a small JSON file: upstream URL, commit
  SHA, and that commit's tree hash. Written by the update script; exists
  only in the monorepo, never upstream.
- **update** — one run of `bin/dapple-update <rev>`: fetch, replace the
  pinned copy, write the pin, commit. Not a sync in either direction; nothing
  flows from the monorepo to upstream.
- **examples** — `examples/` in `ianb/dapple`: showcase sketches. Not the
  library's own `src/examples` (documented examples, which stay upstream).
- **runtime id** — a figure card's `runtime:` value (`FigureRuntime`). Not
  the package name; stays `dapple`.

## Tracks / scope

### Track 1 — the library lints on its own

- **What:** a small local ESLint config in `dapple/` that keeps the TEA
  sketch rules (`dapple/eslint.config.ts:18` onward) and the parts of
  the shared preset worth keeping, with its plugins as the library's own
  devDependencies; drop `@ianbicking/personal-vibe-check`.
- **Why:** upstream cannot install a `workspace:*` dependency; the boxholder
  does not want the rules tied together.
- **Direction:** exact parity with the preset is not required. The config is
  copied once and diverges freely.
- **Depends on:** the preset's contents and plugin list: UNVERIFIED until
  the chunk reads `personal-vibe-check/eslint/`.
- **First chunk:** the local config; `pnpm --dir dapple lint` passes
  with zero findings on the current tree.

### Track 2 — GPU commands and page builds work outside the monorepo

- **What:**
  - `cli`, `test` and `examples:check` run through a package script
    `scripts/gpu.ts`: if `DAPPLE_GPU_WRAPPER` names an executable, exec the
    command through it; otherwise run it directly. The monorepo sets the
    variable to its `bin/with-gpu` (in the root `package.json` scripts and in
    `dapple/AGENTS.md`'s commands); a standalone checkout on this machine
    sets it to the same path, so both share one lock.
  - `cli page` passes `--out` through
    (`dapple/src/headless/cli/main.ts:244-246`); `page-build.ts` returns
    a dev-router URL only when the written file is under a served `dev/`
    directory. The two other builds take an output directory argument.
- **Why:** alone, `../bin/with-gpu` and `<root>/dev/` do not exist.
  Running without the lock on a machine that also runs beebox's GPU work
  overlaps heavy GPU jobs, which `bin/with-slot.ts` exists to prevent; the
  variable keeps one lock without a second lock protocol.
- **Depends on:** `dapple/package.json:70,73,76` (read);
  `main.ts:244-246` (read); `page-build.ts:14,75-76,101` (read).
- **First chunk:** `scripts/gpu.ts` and the three scripts; check that two
  concurrent `pnpm --dir dapple cli run` calls with the variable set
  queue on the lock.

### Track 3 — the pinned copy and its check

- **What:**
  - `dapple/UPSTREAM`: `{ "url", "commit", "tree" }`.
  - A check (pre-commit, and in `bin/finish-preflight`) that refuses any
    commit changing files under `dapple/` unless `UPSTREAM` changes in
    the same commit and the directory's tree, minus `UPSTREAM`, hashes to
    `UPSTREAM.tree`. One tree hash comparison
    (`git write-tree --prefix` on the staged index, or `git ls-tree` per entry
    compared with the upstream tree): no per-file rules.
  - Upstream files that only make sense standalone (its CI workflow, its
    lockfile, `.gitattributes`) are part of the copy; check that pnpm's
    workspace install ignores a member's own `pnpm-lock.yaml`
    (UNVERIFIED; if it does not, the update script leaves that one file out and
    the tree comparison uses upstream's tree minus it).
- **Why:** without the check, an agent fixes a bug in the copy, the fix
  never reaches upstream, and the next update silently reverts it.
- **Depends on:** the pre-commit hook dispatches per path
  (`.husky/pre-commit`; the inventory found no dapple branch there:
  UNVERIFIED until read).
- **First chunk:** the check as a pure function (staged tree, pin → ok or a
  message naming the update command), with a test for the three cases:
  untouched, updated with a matching tree, hand-edited.

### Track 4 — updating the pin (`bin/dapple-update`)

- **What:** `bin/dapple-update <rev | path>`.
  - `<rev>`: fetch the upstream commit (a cache clone under
    `~/.cache/beebox/dapple/`), refuse a commit not on upstream's remote,
    replace `dapple/` with its tree (`git archive` into the directory
    after removing the old files), write `UPSTREAM`, run
    `pnpm install --lockfile-only` and then `pnpm install`, and commit
    "dapple: update to <short sha>" with upstream's `git log --oneline`
    for the range in the body.
  - `<path>` (a local upstream checkout, for cross-cutting work in progress):
    copies the working tree and writes `UPSTREAM` with `"commit": "local"`.
    The Track 3 check refuses to commit that pin, so work in progress can be
    tested in a worktree but cannot land.
- **The cross-cutting workflow:** change the library in an upstream checkout
  (`~/src/dapple`), `bin/dapple-update ~/src/dapple` in a beebox
  worktree to test both together, commit and push upstream, then
  `bin/dapple-update <sha>` and land the beebox side. The finish agent's
  preflight runs the Track 3 check, so a local pin stops the landing.
- **Depends on:** Track 3.
- **First chunk:** the script against a scratch upstream clone built by
  Track 5's first chunk, with a test of: a clean update, a refused unpushed
  commit, a local copy refused at commit.

### Track 5 — cutover

- **What:**
  1. `git filter-repo --subdirectory-filter dapple` on a fresh clone;
     add upstream-only files (README saying where it is developed, an MIT
     LICENSE file matching `dapple/package.json`'s `"license": "MIT"`,
     `.gitattributes` with the two fixture lines from the monorepo's
     `.gitattributes:11-12`, a pinned toolchain via `packageManager` and
     `engines`, the standalone lockfile made in that clean checkout, the
     pnpm build-script policy it needs).
  2. Upstream CI: frozen install, typecheck, lint, the existing non-GPU
     command (`.test.ts` and `.test.tsx`, as `dapple/package.json`'s
     `test` does minus the GPU half), the page and demo builds. One real
     headless render on this machine before cutover.
  3. Create `ianb/dapple` and push (needs the boxholder's yes).
  4. In the monorepo: `bin/dapple-update <that commit>`; the copy's tree
     must equal the directory as it was (the extraction changes no file).
     Root `AGENTS.md` and the monorepo-side note in `dapple/AGENTS.md`
     (which now comes from upstream; so the note goes in root `AGENTS.md`):
     "dapple/ is a pinned copy; change it upstream".
- **Depends on:** the monorepo is public (`gh repo view ianb/beebox`:
  `"visibility":"PUBLIC"`), so the extracted history exposes nothing new;
  `ianb/dapple` exists, public and empty, created by the boxholder
  2026-12-08; pushing to it still needs the boxholder's yes.
- **First chunk:** step 1 into a scratch directory; check the commit count
  (486 commits touch `dapple`) and that its tree equals
  `HEAD:dapple`; nothing pushed.

### Track 6 — the rename (done 2026-12-08, full scope)

- **What:** one scripted rewrite of every tracked path and text file: the
  directory `canvas-loop/` became `dapple/`; the package
  `@ianbicking/canvas-loop` became `@ianb/dapple` (scoped by the GitHub owner,
  the scope GitHub Packages would require; an unscoped `dapple` read in docs
  as the `dapple/` directory, and npm's `dapple` is an unrelated 2016 package);
  every `canvas-loop`, `canvasLoop`, `CanvasLoop` and `CANVAS_LOOP` spelling,
  file names and plan names included; the `cl-` CSS class, custom property
  and `data-cl-` attribute prefix became `dapple-`. The Lima VM name
  `cl-dawn` is a real machine name and stays.
- **The figure runtime id** became `dapple` (`beebox/src/schemas/figure.ts`).
  The box migration `dapple-rename-2026-12`
  (`beebox/src/scripts/migrate/dapple-rename/`) rewrites a figure card's
  `runtime: canvas-loop` and box TypeScript's old specifiers (root and
  subpaths) to `@ianb/dapple`. Prose in boxes (chat, notes, Markdown bodies)
  keeps the old name. No code reads the old runtime id or specifier: the
  deploy's migration sweep converts each box before it serves, and local
  boxes convert at the hourly convergence pass. Dry run on the local boxes:
  2, 74, 61 and 2 files; applied to a copy of the worktree test box, the
  figure card validates.
- **What remains of the old name:** this plan and the migration, which must
  name what they convert.

### Track 7 — examples in the dapple repository (minimal first)

- **What:** an `examples/` folder in `ianb/dapple` (boxholder decision,
  2026-12-08; one repository, so the examples always build against the
  library beside them) with the sketches the boxholder picks from a
  candidate list, a README, and one build command that writes a page per
  sketch (`cli page --out`, Track 2) plus a still. Commit sketch sources and
  small assets only; pages and stills are build output, never committed.
  Size: the library's tracked files are about 10 MB and its extracted
  history about 11 MB; a sketch is 10–40 KB, so about 30 examples add 1–2 MB.
  Large assets (photos, audio, fonts) are the signal to reconsider a
  separate repository. No hosted site yet. Upstream CI builds every example
  page on each push.
- **Then, if the boxholder wants a gallery:** an index of stills, each
  linking to its live page, built on this machine (stills need a GPU;
  Pages' builders have none) and uploaded to a Cloudflare Pages project by
  direct upload, so built files stay out of git.
  A page that cannot mount (no `navigator.gpu`, or a mount failure,
  `dapple/src/browser/live-page.ts:73`) shows its still and a note. The
  address is a boxholder decision.
- **First chunk:** the repository with three sketches and the build command,
  built locally; not pushed until the boxholder has seen it.

## Could this be simpler?

- **Simplest: extract and stop.** Upstream exists; the monorepo keeps
  editing its own `dapple/`. Two editable copies drift at once: the
  `personal-vibe-check` precedent. The check in Track 3 (about 80 lines) is
  what makes "one editable copy" true.
- **The mirror model** (the monorepo stays canonical; a script replays its
  commits into upstream). Rejected: it does not break the library out (every
  change still lands in the monorepo), and replay is fragile: a later patch
  can depend on a merge resolution the replay skipped, and `git am` stops
  before any tree check runs.
- **A submodule** in place of the pinned copy. Rejected for now: every
  managed worktree, the detached deploy clone (`beebox/deploy/deploy.sh:404`
  creates the build clone), the Docker build (`beebox/docker/Dockerfile:39`
  `COPY . .`), site CI and the deploy trigger (a gitlink change does not match
  `^dapple/`) would each need submodule handling. The pinned copy needs
  none.
- **A registry dependency.** Blocked: no `@ianbicking` npm scope, and a
  TypeScript-source package does not run from `node_modules`.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| An agent edits the pinned copy by hand | Track 3 test | the check refuses the commit, names the update command | clear |
| A local pin (`"commit": "local"`) reaches `main` | Track 3/4 tests | check refuses; finish preflight runs it | clear |
| An update pins a commit not pushed upstream | Track 4 test | refused | clear |
| Upstream breaks the monorepo (an API change) | monorepo tests after update | the update commit is ordinary: tests run on it before landing | clear |
| Upstream builds only inside the monorepo (a monorepo-only import crept in) | upstream CI | CI fails upstream | clear |
| A box figure still says the old runtime or imports the old package | `dapple-rename.test.ts` | the migration; `--verify` re-plans | clear (card validation error; `bbx figure run` import error) |
| The standalone lockfile disturbs the workspace install | Track 3 chunk | leave it out of the copy | clear |

No critical gap: every failure stops something and names it.

## Agent-flow / user-flow edge cases

Walk, after the cutover, an agent fixing a library bug that beebox shows:
1. It clones or opens `~/src/dapple` (upstream), reads upstream's
   `AGENTS.md`, fixes and tests there (GPU commands with
   `DAPPLE_GPU_WRAPPER` set, Track 2).
2. In a beebox worktree it runs `bin/dapple-update ~/src/dapple` and
   checks the box side (`pnpm --dir beebox release && pnpm --dir beebox smoke`,
   as `dapple/AGENTS.md:68,70` describe today).
3. It commits and pushes upstream (pushing needs the boxholder's standing
   authorization for that remote), then `bin/dapple-update <sha>`.
4. Finish lands the beebox side; the preflight's check passes because the
   pin is a pushed commit and the tree matches.

- Wrong place to edit (the pinned copy): ADDRESSED, Track 3 refuses with the
  update command in the message; root `AGENTS.md` says so before it happens.
- Partial migration: before the cutover nothing changes; the cutover is one
  update commit whose tree equals the directory as it was.
- Stale ref: dapple's 123 `plan:` comments name beebox plans, which do not
  exist upstream. The monorepo's `doc-check --plan-citations` still checks the
  copy. DEFERRED (NOT in scope); upstream's README links to the plans.
- Stored state that never clears: `UPSTREAM` changes only through the update
  script; a `"local"` pin is cleared by the next real update and can never be
  committed.

## NOT in scope

- **A registry** (GitHub Packages as `@ianb/…`, JSR, a new npm scope). Each
  needs a decision and, except JSR, a build step emitting `.js` and `.d.ts`.
- **Rewriting `plan:` citations** and moving `beebox/docs` design history
  upstream.
- **Moving the site's file-room background** (`dapple/src/site/`) into
  `site/`: it is an export of the library and keeps working.
- **Agent worktree tooling for upstream** (a `launch-worktree-session`
  equivalent). Plain `git worktree` until parallel library work needs more.
- **Moving `research/dapple-*`** anywhere.

## Open design questions

1. **Pinned copy:** settled 2026-12-08; the boxholder approved the plan's
   leans ("so long as you did the review … we could do it"). Upstream is
   where library work happens.
2. **The name:** settled 2026-12-08 as "dapple". The boxholder chose it for
   its echo of "dabble", its visual sense and its softness; earlier
   candidates (zoetrope, gesso, curlicue) read as animation-only, literal,
   or hard to spell.
3. **Rename scope:** settled 2026-12-08, full scope (Track 6).
4. **Examples gallery address**, if a gallery: lean a beebox.run subdomain.

## Knowledge audits

The cutover adds one agent-facing rule: "dapple/ is a pinned copy;
change the library upstream and update the pin." Add a `knows_directly`
dev-surface entry (a task that needs a library change, expecting the agent
to go upstream and use `bin/dapple-update`), run with
`pnpm knowledge-audit run --dev --filter <id>` before the cutover lands.
Track 6 rewrote the existing audits' library name with the rest of the text.

## What will hold this after it ships

- Track 3's check: a pure function with three-case unit tests, run on every
  commit and at finish.
- Upstream CI: proves the library builds and tests alone, on every push.
- The monorepo's existing figure and smoke tests run on every update commit.
- Track 6: the migration's test, and `--verify` on each box after rollout.

## Implementation order

1. Track 1 (lint) and Track 2 (GPU wrapper, `--out`), in the monorepo, each
   leaving behavior unchanged.
2. Track 3 (pin and check, with the check inactive until `UPSTREAM` exists).
3. Track 5 first chunk (scratch extraction), then Track 4 against it.
4. Boxholder yes on the model and the push: Track 5 steps 2–4.
5. Track 6 (done first, 2026-12-08, before Tracks 2–5, so the new
   names exist before the extraction).
6. Track 7.

## Rollout shape

Tracks 1–3 land in the monorepo with no behavior change. The cutover is one
landing: upstream created and pushed, then one update commit whose tree
equals the old directory, plus the `AGENTS.md` rule. Rolling back is
deleting `UPSTREAM` (the check goes inactive) and editing in place again.
