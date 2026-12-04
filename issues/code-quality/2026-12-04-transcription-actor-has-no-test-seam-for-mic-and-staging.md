---
title: "transcription actor has no test seam for mic capture and staging"
workstream: unattached
area: beebox
labels: [transcription, voice, testing]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261204-024949
---

No test can run the real transcription actor end to end. The actor in
`beebox/src/frontend/src/machines/realtime-transcription-live/transcription-actor.ts`
constructs `MicCapture` inline (line 308) and calls the staging queue functions
(`enqueueCreate`, `enqueueChunk`, `enqueueFinalize`, `enqueueDiscard`, imported
at line 46) directly. A test cannot replace either one.

Consequence: a test of the give-up and close path composed the link with a fake
transcriber that copies the actor's event forwarding. That test does not run
the actor, so a change in the actor's forwarding does not fail it. Review then
found three reachable cases in the composer machine that no test covered.

Possible fix: let the actor input supply a mic factory and a staging sink,
with the current modules as defaults. Then one test can cover link, actor,
machine, and composer together. The file is at 428 lines; check the max-lines
rule before you add to it.

Evidence (CODING_FEEDBACK entries):

- `live-text-giveup-close/20261201T205727Z-implemented.md`
- `live-text-giveup-close/20261201T211027Z-review-adjudicated.md`
