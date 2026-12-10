---
title: "finish-preflight asks for typecheck and lint when any non-Markdown, non-test path changes"
workstream: unattached
area: bin
labels: [finish]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`hasCodeChange` (`bin/finish-preflight-lib.ts:199`) treats any path that
is not `.md` and not a test as code, and feeds the typecheck and lint
decision (`skipTypecheckLintDecision`, `:430`). `isDocsOnly` (`:157`) admits
other files only as assets under `docs/` or `<package>/docs/`. A branch whose diff
was figures, a plan, and one `.prompt.txt` under `dev/` was asked for
typecheck; earlier, a branch that changed only shell scripts under a package
was asked for typecheck and lint.

A classifier keyed on what each check reads (TypeScript sources and their
configs for typecheck, lintable extensions for lint) instead of "not
Markdown" would remove these runs.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T154950Z-landed.md`
- a 2026-11-13 entry on a shell-only change (retrospective watch list)
