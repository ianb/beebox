---
title: "MAI-Transcribe rejects WebM audio, which the CLI and narration routes can send it"
workstream: transcription-size-cap
area: beebox
labels: [voice, transcription]
filed-by: agent
discovered-by: agent
discovered-in: worktree-transcription-size-cap — measuring MAI 2.5 formats over OpenRouter
resolution: implemented
---

**Closed (implemented, 2026-12-06):** Fixed in c27582571 (plan:mai-compressed-pieces Track 2): WebM bound for MAI is transcoded to Ogg Opus.

Measured 2026-12-06: `microsoft/mai-transcribe-2.5` over OpenRouter answers
an Opus-in-WebM file with 400 `invalid_audio` (the provider cannot open the
file). It accepts `ogg`, `opus`, `mp3`, `m4a`, `flac`, and `wav`.

The HQ job always sends WAV or, for MAI, Ogg Opus, so it is not affected.
Two other callers of `transcribeAudioHq` pass on whatever audio they get:

- `bbx chat retranscribe` (`beebox/src/cli/commands/chat/audio.ts`) with a file or
  the last message's audio, which a browser recording stores as WebM.
- `POST /api/chat/transcribe-audio`
  (`beebox/src/webapp/routes/chat/audio-routes.ts`). iOS uploads WAV; the
  web frontend has no caller today.

A box with `mai` or `mai-diarized` as its HQ service gets a permanent 400
for WebM on those paths. A Chrome `MediaRecorder` WebM is refused the same
way as one made by ffmpeg (checked 2026-12-06).

Fix: `transcribeAudioOpenRouter` transcodes WebM bound for MAI to Ogg Opus
(`beebox/src/core/transcription/opus-encoder.ts`, `transcodeToOggOpus`);
`plan:mai-compressed-pieces` Track 2 has the measurements.
