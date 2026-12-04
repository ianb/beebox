---
title: "transcription actor has no test seam for mic capture and staging"
workstream: unattached
area: beebox
labels: [transcription, voice, testing]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261204-024949
---

The transcription actor's input exposes neither a mic factory nor a staging
sink, so a test cannot inject fakes for either through the actor input. Module
substitution with `t.mockImport` is the only route today. In
`beebox/src/frontend/src/machines/realtime-transcription-live/transcription-actor.ts`,
`TranscriptionSession` constructs `MicCapture` inline (line 308) and passes the
module constant `VOICE_STAGING_SINK` (line 67, built from the queue imports at
line 46) to `startStagedRecording` (lines 155-159). `transcriptionActor`
(line 415) passes only `targetSessionId` and `held` from its input.

A session reported the consequence: its test of the give-up and close path
composed the link with a fake transcriber that copies the actor's event
forwarding. That test does not run the actor, so a change in the actor's
forwarding does not fail it. The same session reported that review then found
three reachable cases in the composer machine that its tests had not covered.

Possible fix: let the actor input supply a mic factory and a staging sink,
with the current modules as defaults. Then one test can cover link, actor,
machine, and composer together. The file is at 428 lines; check the max-lines
rule before you add to it.

Evidence (CODING_FEEDBACK entries):

- `live-text-giveup-close/20261201T205727Z-implemented.md`
- `live-text-giveup-close/20261201T211027Z-review-adjudicated.md`
