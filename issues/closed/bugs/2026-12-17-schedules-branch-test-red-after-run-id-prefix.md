---
title: "`schedules-branch.test.ts` is red after schedule run ids gained the `run-` prefix"
workstream: unattached
area: bin
filed-by: agent
discovered-by: agent
discovered-in: worktree-sdk-update — full suite after the Agent SDK 0.3.348 / Codex 0.178.0 bump
labels: [test-failure]
resolution: implemented
---

**Closed (implemented, 2026-12-18):** The test still expected the briefing sentence "This is a replay of run `<id>`"; 7e49a3d5c dropped the word "run" there because the id now starts with "run-". The test now expects the current sentence. The other bin/test/lib/schedules-*.test.ts files pass.

`bin/test/lib/schedules-branch.test.ts` fails on current main, alone and in
the full suite (8 of 9 pass). The failing example is "This agent writes a file
and ends without reporting on its first session; on…", where a check expected
`true` and got `false`.

`7e49a3d5c` ("Schedule run ids start with \"run-\"", 2026-12-17) was the last
change to the area. The example may still build or match run ids in the old
form. The dependency bump that surfaced it touches neither the test nor
`bin/lib/schedules-*`.

Reproduce, from `beebox/`:
`npx tap --disable-coverage ../bin/test/lib/schedules-branch.test.ts`.
