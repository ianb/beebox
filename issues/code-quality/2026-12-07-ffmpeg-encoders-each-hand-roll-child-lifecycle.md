---
title: "The ffmpeg encoders each hand-roll spawn, stderr and exit handling"
workstream: unattached
area: beebox
labels: [refactor, audio]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`beebox/src/core/tts/mp3-encoder.ts:59` and
`beebox/src/core/transcription/opus-encoder.ts:102` each spawn `ffmpeg` and
manage the child themselves: stdin piping, stderr collection, exit code, and
error listeners. A review of the opus encoder found an EMFILE crash caused by
the order in which listeners were attached. A shared helper for child setup,
error listeners attached first, and exit handling would give both encoders the
same lifecycle while each keeps its output mode (MP3 streams and can be
cancelled; Opus buffers and has a deadline).

Evidence (coding-feedback entries):

- `transcription-size-cap/20261206T162700Z-review-adjudicated.md`
- `transcription-size-cap/20261206T182930Z-implemented.md`
