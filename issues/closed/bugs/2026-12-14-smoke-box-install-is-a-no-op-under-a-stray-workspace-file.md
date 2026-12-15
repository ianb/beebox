---
title: "pnpm smoke fails at its tsc step when the shared temp directory holds a pnpm-workspace.yaml"
workstream: dapple-migration
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-dapple-migration — release and smoke before review, 2026-12-14
resolution: implemented
---

**Closed (implemented, 2026-12-14):** The smoke box installs with --ignore-workspace and the step asserts node_modules/beebox resolves inside the box. The stray pnpm-workspace.yaml in the shared temp directory, and whatever wrote it, are untouched.

`pnpm --dir beebox smoke` makes its box under `~/.cache/beebox/tmp/bbx-smoke-*/smoke-box`. On this machine that temp directory holds a `pnpm-workspace.yaml` at its top level. The smoke step "pnpm install (real, replaces the scaffold symlink)" then finishes in 0.2 seconds and reports ok, but installs nothing into the box: pnpm treats the temp directory as the workspace root. The next step, `node_modules/.bin/tsc -p .`, fails with `spawn node_modules/.bin/tsc ENOENT`.

The same two commands run by hand in a box outside that directory install in 7 seconds and `tsc` passes, with the same tarball.

Two tensions. Something wrote a workspace file into a temp directory shared by every test and tool (it holds about 7,900 entries); which tool did is not known. And the smoke step calls an install "ok" on exit status alone, so the failure appears one step late with a message about `tsc`.

Possible directions: the smoke box passes `--ignore-workspace` (or sets `npm_config_ignore_workspace`) so a parent file cannot capture it; the install step asserts `node_modules/beebox` is a real directory afterward; the temp directory's writer is found and fixed.
