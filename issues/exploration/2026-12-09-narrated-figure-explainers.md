---
title: "Narrated explainers: drawing updates that land as the narration speaks"
workstream: unattached
area: beebox
labels: [dapple]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-canvas-brushes — Dapple research discussion, 2026-12-09
---

An agent could write an explanation with figure updates between its spoken parts, and each update would reach the figure when the listener hears it. This would also make explainer videos: the same sequence, with measured clip lengths, becomes a Dapple events file that `cli run` renders frame-exact to the audio. The developer wants this later, not now.

## What already exists

- Bee Box's `<speech>` pipeline synthesizes each tag as its own clip and plays them in order with prefetch. The playback machine knows when each segment starts (`SEGMENT_PLAYING {index}`). The tag parser drops unknown tags, so a new update tag between speech tags is neither spoken nor an error.
- Dapple figures take host input through `setParam` and `trigger` on the `mountSketch` handle, validated against the declared params. Host input folds at the next frame and is recorded in `eventsJSON`, so a narrated session replays headless.
- "Animate, then hold" needs nothing new: the sketch stamps `t` when the param changes and eases with `progress(t - start, span(0, 0.6))`.

## Proposed shape

- Release each update on the playback side at a segment boundary (by default when the next segment starts), never from the stream parser. Each boundary re-syncs the figure with the audio, so drift in the figure's clock within a segment does not matter.
- One sequence format (ordered `speak` and `update` items) serves both paths. Live: boundaries come from the speech machine's events. Pre-baked: clip lengths, SSML mark times or forced alignment give each boundary a time, converted to frames in an events file.
- Store boundaries, not frames, as the record: it survives re-voicing and translation, and frames are derived.
- Interruption: skip applies the skipped updates; replay from segment k is `restart()` plus every earlier update in one batch; stop either drops or applies pending updates (a product choice).

## Gaps found

- Chat embeds do not keep the figure handle, so the chat host has nothing to call `setParam` on.
- `figure-dapple.ts` reports every param change to the agent as the person's activity, so narration updates would read as things the learner did.
- Speech timing: Gemini TTS (Bee Box's) and OpenAI speech return none; Google Cloud TTS returns SSML `<mark>` timepoints (probably not for Chirp 3 HD); ElevenLabs returns per-character times. Boundary release needs none of these.

## First experiment

One figure, a `<figure-update figure="1" set="n" value="16"/>` tag, release at segment start. Measure the gap between clips under prefetch, and check whether models put the update tag before the speech it belongs to.

Prior art: Straightedge's narration beat map (offline; an unmeasured beat keeps its written timing) and Motion Canvas's `waitUntil` with audio as the master clock and seek-by-replay.
