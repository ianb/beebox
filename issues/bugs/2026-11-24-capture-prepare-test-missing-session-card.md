---
title: "`capture/prepare.test.ts` fails on main: the capture-session card it reads is not there"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — change-selected tests, reproduced on main at 0992b8824
---

`beebox/test/core/capture/prepare.test.ts` fails at line 329 with `ENOENT` on
`_content/tmp-capture/capture-20260709T1400-<id>.capture-session.card` in its
temporary box. It fails on main at 0992b8824. The fixture date (2026-07-09) is
fixed; a lead is a retention or cleanup step that now removes the session card
before the test reads it. UNVERIFIED.
