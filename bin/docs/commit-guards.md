# Commit guards and provenance

## Staged snapshot

`.husky/pre-commit` runs its checks in a copy of the commit index, so a
path-scoped commit is checked against what it records and not against the
shared working tree. `bin/staged-snapshot.ts sync` updates
`~/.cache/beebox/staged-snapshots/<checkout>-<hash>/tree/` from a private
index, removes every untracked and ignored file except `node_modules/`, and
mirrors each package's `node_modules/` as symlinks, with workspace links
pointed back into the snapshot. A `tree/.git` file names the checkout's git
dir; the hook exports `GIT_INDEX_FILE` as the snapshot index. The personal
blocklist check runs from the checkout, which holds its gitignored list, but
reads the snapshot index. Beebox lints after its typecheck, which builds the
`dist/` declarations type-aware lint resolves; clerk runs `wxt prepare` first.
The hook and `bin/staged-snapshot.ts` themselves run from the working tree.

The snapshot lock spans the hook. On exit, `finish` fails a passing hook when
the commit index, the snapshot index, or the snapshot files differ from the
tree captured at the start; commit again. Gitignored local inputs are absent
there. Manual `pnpm typecheck`, `layout-check`, and `doc-check` still read the
working tree. Worktree teardown
trashes the snapshot. Plan: `beebox/docs/implemented-plans/staged-commit-checks.md`.

## Home paths

`pnpm path-leak-check` scans tracked files and fails on real personal home
paths. Pre-commit always runs it. `ALLOWED_NAMES` contains deploy accounts and
obvious placeholders, not personal exceptions. Fix findings with repo-relative
or `~/` paths; never widen the allowlist.

## Personal blocklist

`pnpm commit-blocklist-check` scans staged additions against gitignored
`.commit-blocklist`; linked worktrees fall back to main's copy. No list is a
silent opt-in no-op. A malformed or tracked list fails closed. Copy
`.commit-blocklist.example` to configure it.

Rules are case-insensitive bare substrings, `re:` regular expressions, `!`
allows whose span contains a blocked span, or `file:<glob>` whole-file ignores
(`*` within a segment, `**` across `/`, no-slash globs by basename).
Diagnostics give `file:line` and rule number, never the matched value. The hook
covers additions only and `--no-verify` bypasses it; server-side protection is
needed for enforcement.

An ordinary word or a quoted source line can match a rule: reword it, or
shorten the quote. A refused file stays staged and fails the next commit too,
until it is fixed or unstaged.

## American spelling

`pnpm american-spelling check` looks for British forms (the word map in
`bin/lib/british-spellings.ts`) in the lines a commit adds, outside its kept
literals and exempt paths, and prints `path:line` with the American form. One
or two are a note and the commit passes; three or more refuse it. In a
conflicted merge it checks only lines new against every parent; a clean
`git merge` runs no pre-commit hook and checks nothing, as with the other
staged-content guards. So a branch that predates the purge can bring British
text in when it lands; `pnpm american-spelling inventory` finds it in the
whole tree. Plan: `beebox/docs/implemented-plans/american-spelling.md`.

## Provenance and landing

`.husky/prepare-commit-msg` adds/replaces `Workstream` on worktree branches and
adds `Plan` only when exactly one plan declares the workstream. It skips squash,
detached HEAD, and main; errors warn and succeed. `.husky/commit-msg` parses the
trailer block and requires each `Issue` to match a public issue basename,
including closed issues. Values omit path and `.md`; private issues are never
searched. A miss blocks.

Query with `pnpm commit-provenance --workstream|--plan|--issue <name> [--main]`.
Root `pnpm install` activates hooks through relative `core.hooksPath=.husky/_`.

`bin/land [branch]` resolves main from the common Git directory and merges
`--no-ff --no-edit`. It requires clean main on `main` and a branch containing
current main. With no argument a worktree lands itself; main selects only one
unambiguous candidate. `--list` and `--dry-run` preview. Before merging, it
validates plan status/location metadata from the committed candidate tree using
`bin/doc-lifecycle-check.ts`. Pre-commit checks the same
invariant against the full staged index, including direct commits on main.
Fix lifecycle errors in the worktree; if main moved, merge main and reverify. Main
post-merge hooks decide deployment from changed paths; worktree commits do not
deploy.

Background: `beebox/docs/implemented-plans/commit-provenance-trailers.md`.
