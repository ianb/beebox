---
title: "Each live dictation session writes the first 8 characters of the Mistral key to the server log"
workstream: unattached
area: beebox
labels: [voice, secrets, logging]
filed-by: agent
discovered-by: agent
discovered-in: worktree-code-accounting-survey — reading the code for the code ledger
---

`beebox/src/webapp/routes/chat/audio-routes.ts:331` logs
`Session started (key: ${apiKey.slice(0, 8)}..., model: ...)` when a live
transcription session starts. Part of a secret then stays in the service log for
as long as the log is kept. The same file masks provider keys in error messages
(line 116), so the rule exists; this line does not follow it.

The model name is the useful part of the line. The line can keep it and drop the
key.
