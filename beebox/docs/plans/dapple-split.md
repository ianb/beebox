---
title: "Rename the drawing library to dapple and break it out as its own repo"
status: partial
workstream: canvas-brushes
issues: []
---
# Rename the drawing library to dapple and break it out as its own repo

The deterministic WebGPU sketch library is renamed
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

Track 6 is a **BIG CHANGE** by line count; the boxholder directed it
(2026-12-08: change everything, and leave the old name only in the box
migration). Almost all of it is a scripted text and path rewrite; the
authored part is the migration.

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
  runtime id); `dapple/src/core/helper-modules.ts:12` *`export const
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

### Track 1 — the library lints on its own (done 2026-12-08)

- **What:** a copy of the `personal-vibe-check` 0.6.0 preset in
  `dapple/src/lint/`, restructured for layout-check and checked by its own
  `tsconfig.json` together with `eslint.config.ts`; the preset's plugins are
  the library's devDependencies at the monorepo's locked versions. The TEA
  sketch rules stay in `dapple/eslint.config.ts`. The copy diverges freely
  (boxholder: "it doesn't have to track the same exact lint rules").
- **Checked:** lint passes with zero findings; a probe file with an `as`
  cast is still refused.

### Track 2 — GPU commands and page builds work outside the monorepo (done)

- **What:** `cli`, `test` and `examples:check` run through
  `dapple/src/headless/with-gpu.sh`. It execs the command through the
  executable `DAPPLE_GPU_WRAPPER` names, else through the monorepo's
  `bin/with-gpu` when the checkout sits in the monorepo, else directly. `exec`
  hands the process over, so a terminal's signal reaches the lock holder once
  (a Node wrapper forwarding signals delivered them twice; cross-model review).
  `cli page` takes `--out`; without it, the page goes to the monorepo's
  `dev/dapple-pages/` when there is one, else to the package's `out/pages/`.
  The dev-page builds take an output file argument.
- **Checked:** a second wrapped command queues on the lock; exit codes pass
  through; a missing wrapper fails visibly; `--out` and the default both work.

### Track 3 — the pinned copy and its check (done)

- **What:** `dapple/UPSTREAM` holds `{ "url", "commit", "tree" }`.
  `bin/dapple-pin-check.ts` runs in `.husky/pre-commit` when a commit touches
  `dapple/` (base `HEAD`) and in `bin/land` before merging (base `main`). It
  refuses: a copy whose tree, minus `UPSTREAM`, is not the pin's tree; a local
  pin (`"commit": "local"`); a pin naming any upstream but
  `https://github.com/ianb/dapple.git` (`DAPPLE_UPSTREAM_URL` overrides it,
  for tests); and deleting the pin once the base has one. It does not fetch
  upstream, so it trusts that the pin's commit has the pin's tree;
  `bin/dapple-update` is what writes both from upstream.
- **Upstream-only files:** `pnpm-workspace.yaml`, `pnpm-lock.yaml` and
  `.github/` stay out of the copy, and the pin's tree is upstream's tree
  without them. A nested `pnpm-workspace.yaml` in `dapple/` made the root
  install treat `dapple/` as its own workspace and prune 448 packages.
- **Checked:** `bin/dapple-pin-check.test.ts`; in a throwaway clone, a hand
  edit and a local pin are each refused at commit.

### Track 4 — updating the pin (`bin/dapple-update`) (done)

- **What:** `bin/dapple-update <commit | path>`.
  - `<commit>`: fetch upstream into a bare cache clone under
    `~/.cache/beebox/dapple/`; refuse a commit no upstream branch contains;
    replace `dapple/`'s tracked and untracked files (ignored ones such as
    `node_modules` stay) with the commit's tree minus the upstream-only files;
    write `UPSTREAM`; reinstall; commit only `dapple/` and `pnpm-lock.yaml`,
    with upstream's log for the range in the body.
  - `<path>` (a local upstream checkout, for work in progress): copy its
    working files and write a pin with `"commit": "local"`, which the check
    refuses to commit or land.
  - It refuses to start with anything staged, or with uncommitted changes in
    `dapple/` unless the copy is a local trial.
- **The cross-cutting workflow:** change the library in an upstream checkout
  (`~/src/dapple`); `bin/dapple-update ~/src/dapple` in a beebox worktree to
  test both; commit and push upstream; `bin/dapple-update <sha>`; land the
  beebox side.
- **Checked:** in a throwaway clone against the scratch extraction, a clean
  update commits only `dapple/UPSTREAM` (the tree is unchanged), and an
  unpushed commit is refused by name.

### Track 5 — cutover

- **What:**
  1. Done in a scratch directory: `git filter-repo` keeping the library's
     old and new directories, both moved to the root, on a fresh clone of this
     branch (4 seconds; 573 commits; 9.9 MB; its tree equals `HEAD:dapple`).
     A last commit adds the upstream-only files: `pnpm-workspace.yaml`
     (build-script policy), the standalone lockfile, and
     `.github/workflows/ci.yml`. The LICENSE (MIT) and README note live in
     the library itself. No `.gitattributes`: nothing in `dapple/` is LFS.
     Standalone, it installs, typechecks, lints and passes its 866 CPU tests.
  2. Upstream CI (`ci.yml`): frozen install, typecheck, lint, `test:cpu`, a
     page build and the two dev-page builds. It has not run yet: hosted
     runners only after the push.
  3. Push to `ianb/dapple` (created empty by the boxholder 2026-12-08); needs
     the boxholder's yes.
  4. In the monorepo: `bin/dapple-update <that commit>` (the tree must be
     unchanged), and a root `AGENTS.md` rule: "dapple/ is a pinned copy;
     change it upstream".
- **Re-extract after any later change to `dapple/`** on this branch.

### Track 6 — the rename (done 2026-12-08, full scope)

- **What:** one scripted rewrite of every tracked path and text file: the
  library's directory, package name (now `@ianb/dapple`: scoped by the GitHub
  owner, the scope GitHub Packages would require; an unscoped `dapple` read
  in docs as the `dapple/` directory, and npm's `dapple` is an unrelated
  package), every spelling of the old name in paths, identifiers and prose,
  and the two-letter CSS class, custom property and data-attribute prefix,
  now `dapple-`. The Lima VM name `cl-dawn` is a real machine name and stays.
  The boxholder directed the full scope: no trace of the old name except in
  the box migration.
- **The figure runtime id** became `dapple` (`beebox/src/schemas/figure.ts`).
  The box migration `dapple-rename-2026-12`
  (`beebox/src/scripts/migrate/dapple-rename/`) rewrites a figure card's
  runtime and module specifiers in every script the box compiler loads.
  Prose in boxes (chat, notes, Markdown bodies) keeps the old name. Leftovers
  exit 2 with their paths for the repair agent: a figure card naming the old
  runtime whose frontmatter does not parse, and box code or CSS using a style
  hook by its old prefix. No code reads the old runtime id or specifier. The
  deploy's migration sweep converts production boxes during the deploy; a box
  whose migration fails or leaves work is still reopened (the existing
  availability policy), and its leftovers go to repair. Local boxes convert at
  the hourly convergence pass; managed worktree clones and worktree-owned
  boxes are excluded and need `bbx engine migrate --apply`. Dry run on the local boxes: 2, 74,
  61 and 2 files; applied to a copy of the worktree test box, the converted
  figure card validates.
- **Known gap (not new):** a packed install (`npm pack` tarball) cannot run
  any script migration: `beebox/package.json` `files` does not ship
  `src/scripts/migrate/`.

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
| A local pin (`"commit": "local"`) reaches `main` | Track 3 tests | pre-commit and `bin/land` refuse it | clear |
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

- Track 3's check: a pure function with unit tests, run by pre-commit and by
  `bin/land`. It trusts that the pin's commit has the pin's tree;
  `bin/dapple-update` derives both from upstream.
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
equals the old directory, plus the `AGENTS.md` rule. Rolling back means
changing the check (it refuses deleting `UPSTREAM` once `main` has one), then
deleting the pin and editing in place again.
