---
title: "Stop does nothing while a spoken reply that cannot stream is still downloading"
workstream: bug-burn-down
area: beebox
labels: [voice, chat]
filed-by: agent
discovered-by: codex review
discovered-in: wake-word-frontend workstream, diff review of the speech client
priority: backlog
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Stop and Replay cancel the download, and a finished playback clears only its own handle.

`playAudioResponse` in `beebox/src/frontend/src/lib/audio/tts-client/playable.ts`
downloads the whole reply first when its type cannot stream (WAV, for example).
Until the download ends, its `stop` is a no-op, so a Stop or a Replay pressed
then has no effect: the reply plays once it arrives. After a Replay it can play
over the new one, and it then clears the client's handle on the new one, so the
next Stop does not reach it either.

Found by reading the code, not reproduced. A likely fix: remember that `stop`
was called, and end `finished` without playing.
