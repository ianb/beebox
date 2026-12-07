---
title: "The ffmpeg encoders each hand-roll spawn, stderr and exit handling"
workstream: unattached
area: beebox
labels: [refactor, audio]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`beebox/src/core/tts/mp3-encoder.ts` and
`beebox/src/core/transcription/opus-encoder.ts` each spawn `ffmpeg` and
manage the child themselves: stdin piping, stderr collection, exit code, and
error listeners. A review of the opus encoder found an EMFILE crash caused by
the order in which listeners were attached. A shared one-shot spawn helper
with error listeners attached first would give both encoders, and the next
one, the same lifecycle.

Evidence (coding-feedback entries):

- `transcription-size-cap/20261206T162700Z-review-adjudicated.md`
- `transcription-size-cap/20261206T182930Z-implemented.md`
