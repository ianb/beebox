---
title: "Look at Speakrail, a local full-duplex voice assistant, for turn-taking and self-hosted streaming speech"
workstream: unattached
area: beebox
labels: [voice, transcription, turn-taking]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-12
---

[Speakrail](https://github.com/speakrail/speakrail) is an open-source (Apache
2.0) voice assistant that runs on local hardware. It listens while it speaks,
handles interruptions and backchannels ("mm-hmm"), and calls tools. The
boxholder asked to check it out. Nothing is decided.

## What it is (from the README, 2026-12-12)

- Speech in: Voxtral Mini 4B Realtime, a streaming speech recognizer, through
  a fork of audio.cpp.
- A turn-taking head runs every 80 ms and judges whether the person is
  speaking, finished, or pausing.
- Gemma 4 (12B or E4B, with a LoRA) makes one turn decision per event.
- Speech out: Breeze TTS 2 (non-commercial license) or Pocket TTS.
- Hardware: an NVIDIA GPU with 12 GB or more, or Apple Silicon with 16 GB or
  more. English only. A browser page is the client; inference runs on the
  server.
- Its WebSocket API is speech-to-speech. The README documents no
  transcript-only stream.
- About 270 stars and 30 commits at filing; no releases.

## What to look at

- **Turn-taking.** The box decides when a person has finished by keywords and
  silence. A learned end-of-turn judgment is the part most likely to carry
  over. Compare with [Deepgram Flux](2026-08-13-deepgram-flux-stt-tts-turn-taking.md),
  which offers turn-taking as a service.
- **Speech detection.** The on-device live text stall guard
  (`beebox/src/frontend/src/machines/realtime-transcription-live/transcription-noise-floor.ts`)
  guesses speech from the mic level and misreads room noise. A model that
  hears speech, as Speakrail's head does, is a different approach.
- **Self-hosted streaming recognition.** Voxtral Realtime could stand in for a
  streaming service on a machine with a GPU. That is an inference; the README
  does not offer it alone.
- **Full duplex.** Speaking over the agent, and the agent hearing it while
  speech plays.

## Tensions

- It needs a large local GPU. A box on a small server or a phone has none.
- The box agent is Claude or Codex. Speakrail's own model decides turns and
  answers, so only pieces of it would fit.
- The default speech voice is not licensed for commercial use.
