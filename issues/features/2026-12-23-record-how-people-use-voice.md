---
title: "Record how people use voice: one line per dictation, transcript and spoken reply"
workstream: unattached
area: beebox
labels: [voice, logging]
needs: [design]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-code-accounting-survey — deciding which voice options to keep
---

The boxholder wants a record of how people use voice. Today a choice between
services rests on box settings, which say what is selected and not what runs.

## What can be counted already

A sent message keeps its send phrase (`<send-message phrase="…">`) and, since
2026-10, the service that wrote its text (`<speech stt-service="…">`). A count of
production transcripts from 2026-10-27 to 2026-12-23 gave 507 spoken messages
and 687 typed. The phrase "send" ended 121 of them, "send and close" 58 and
"checkpoint" 26; the rest had no phrase, so a button or another path sent them.
239 replies contained speech.

## What nothing records

- Which recognizer produced the live text: the device, Voxtral or Deepgram.
- Dictation that was canceled, erased or abandoned, and "mic off". No message
  is sent, so no transcript holds it.
- How long a person waits for the final transcript or for a reply to start.
- Whether a spoken reply was played, on which device, in which voice.
- Failures, and how often the live text was sent because the final one failed.

## Proposed record

`.beebox/voice.jsonl` in each box, gitignored, rotated like the activity log
(`beebox/src/core/activity/log.ts`) and kept for two months. No words, titles or
file names. It is not the activity log itself, because agents read that one as
things the person did.

| Line | Fields |
|---|---|
| `dictation` | client (web, iOS), recognizer, seconds of audio, how it ended (phrase and which, button, cancel, erase, mic off, error) |
| `transcript` | service, seconds of audio, wait in ms, result (used, live text sent instead, failed and why) |
| `reply` | client, service, voice, ms to first sound, result (played, stopped early, failed) |

The server writes `transcript` and its half of `reply` itself. `dictation` and
"played" are known only to the browser and the iPhone app, so they need one small
endpoint, and the app needs a release (`beebox/docs/mobile-contract.md`). The
web and server parts can ship first.

`bbx voice usage` would print the counts, so nobody has to read the file.

## Related

- [Simplify transcription choices](2026-12-06-simplify-transcription-choices-around-mai.md)
- [The Mistral key prefix in the log](../closed/bugs/2026-12-23-live-dictation-logs-part-of-the-mistral-key.md)
