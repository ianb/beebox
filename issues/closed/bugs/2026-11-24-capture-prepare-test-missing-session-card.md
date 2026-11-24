---
title: "`capture/prepare.test.ts` fails on main: the capture-session card it reads is not there"
workstream: agent-work-idle
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — change-selected tests, reproduced on main at 0992b8824
resolution: implemented
---

**Closed (implemented, 2026-11-24):** Not retention: the fake transcription backend's error named the script by its absolute path, card lint rejected the stored transcription-error (the test box is under the home directory), so the session card was never written. The error now names _config/fake-transcription.json.

`beebox/test/core/capture/prepare.test.ts` fails at line 329 with `ENOENT` on
`_content/tmp-capture/capture-20260709T1400-<id>.capture-session.card` in its
temporary box. It fails on main at 0992b8824. The fixture date (2026-07-09) is
fixed; a lead is a retention or cleanup step that now removes the session card
before the test reads it. UNVERIFIED.
