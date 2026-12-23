---
title: "iPhone: a spoken send goes out while a file is still uploading, and blocks later messages"
workstream: code-accounting-survey
area: ios-app
filed-by: agent
discovered-by: agent
discovered-in: cross-model review of plan:remove-bulk-upload
resolution: implemented
---

**Closed (implemented, 2026-12-23):** 83f915a05: the Send button and a spoken send now ask one readiness check, before the draft or dictation is consumed. Covered by Swift tests; not tried on a real phone.

The Send button is disabled while an attached file is uploading or has failed
(`hasIncompleteFiles`, `ios-app/BeeBox/Views/NativeComposerView.swift:1572`). A
spoken "send" checks only `sendBlockers` (`:967`, `:1382`), which does not
include files.

By reading the code: the spoken send saves the message and clears the draft, then
fails on the unfinished file, and the saved message holds back the ones after it.
Not reproduced on a phone.

Fix: one readiness check for both. It is the first step of
[the bulk-upload plan](../../../beebox/docs/plans/remove-bulk-upload.md) and can
land alone.
