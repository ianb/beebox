---
title: "`compiler.lint-hooks.test.ts` fails on main: esbuild now prints the broken view's path relative"
workstream: agent-work-idle
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — change-selected tests, reproduced on main at 0992b8824
resolution: implemented
---

**Closed (implemented, 2026-11-24):** esbuild names the file relative to the hook's cwd; the shell test runs the hook from the views directory. That path is openable from the agent's cwd, so the test now expects it; the in-process check keeps the absolute form.

`beebox/test/webapp/views/compiler.lint-hooks.test.ts` ("A broken view through
the installed shell hook exits 2") expects the error line as
`<abs path>/src/views/broken.tsx:1:46: ERROR: …`. The hook now prints
`broken.tsx:1:46: ERROR: …`. The test fails on main at 0992b8824.

Open question: whether the shorter path is an esbuild change the test should
follow, or a regression in how the hook reports the file to the agent (the
first line still names the absolute path).
