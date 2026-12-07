---
title: "finish-preflight counts every non-Markdown path as code"
workstream: unattached
area: bin
labels: [finish]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`hasCodeChange` (`bin/finish-preflight-lib.ts:199`) treats any path that
is not `.md` and not a test as code, and `isDocsOnly` (`:157`) admits
other files only under a top-level `docs/` directory. A branch whose diff
was figures, a plan, and one `.prompt.txt` under `dev/` was asked for
typecheck; earlier, a branch that changed only shell scripts under a package
was asked for typecheck, lint, and smoke. In the same vein, test selection
falls back to broad always-run frontend tests when the graph cannot resolve
imports, which is noise for a `bin/`-only change.

A classifier keyed on what each check reads (TypeScript sources and their
configs for typecheck, lintable extensions for lint) instead of "not
Markdown" would remove these runs.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T154950Z-landed.md`
- `test-select-memory/20261205T221916Z-landed.md`
- a 2026-11-13 entry on a shell-only change (retrospective watch list)
