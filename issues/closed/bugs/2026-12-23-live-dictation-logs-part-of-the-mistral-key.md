---
title: "Each live dictation session writes the first 8 characters of the Mistral key to the server log"
workstream: bug-burn-down
area: beebox
labels: [voice, secrets, logging]
filed-by: agent
discovered-by: agent
discovered-in: worktree-code-accounting-survey — reading the code for the code ledger
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The session-start log line now names only the model. The OpenAI realtime key route also logged, and sent to the browser, a reply that could hold the minted secret; it now gives field names only.

`beebox/src/webapp/routes/chat/audio-routes.ts:331` logs
`Session started (key: ${apiKey.slice(0, 8)}..., model: ...)` when a live
transcription session starts. Part of a secret then stays in the service log for
as long as the log is kept. The same file masks provider keys in error messages
(line 116), so the rule exists; this line does not follow it.

The model name is the useful part of the line. The line can keep it and drop the
key.
