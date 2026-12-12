---
title: "Simplify transcription choices: one cloud model for the after-the-fact pass, and only the choices that matter"
workstream: gemini-transcribe
area: beebox
labels: [voice, transcription, settings]
filed-by: agent
discovered-by: Ian
discovered-in: main session — after the switch to MAI-Transcribe 2.5 (2026-12-06)
---

The box offers seven after-the-fact (HQ) transcription services
(`beebox/src/shared/transcription-services.ts`: `whisper`, `whisper-llm`,
`whisper-llm-mini`, `voxtral`, `voxtral-diarized`, `mai`, `mai-diarized`) and
several live-text services, besides the browser's on-device recognizer. Most
of these choices are not ones a person can judge, and each carries code,
settings UI, limits, and error handling.

MAI-Transcribe 2.5 (Microsoft, 2026-12-03; the box uses it over OpenRouter
since `bb18ed31d`) claims first place on FLEURS across 64 languages, a large
cut in diarization error, keyword biasing for up to 10,000 terms, and
$0.10 per audio hour. The boxholder's direction: when one cloud model is
clearly good, remove the cloud alternatives that are worse, and present only
the choices that matter, such as a local (on-device) model.

## Direction

- **HQ pass:** MAI 2.5 only. Remove the Whisper and Voxtral HQ variants, and
  the HQ model picker. Speaker labels become a request, not a model
  ([diarization as a capability](2026-08-31-request-diarization-as-capability-not-model.md)).
- **Live text:** on-device first. Keep at most one cloud live service for
  devices whose on-device recognizer is poor.
- **Local** stays a real choice: the browser's recognizer now, and on iOS
  Apple's on-device transcriber
  ([iOS on-device HQ](2026-10-06-ios-on-device-hq-transcription.md)).
- **Not now:** a direct Azure (Foundry) route. It would lift the OpenRouter
  limits, but the key setup is hard, and it is not a priority.

## Tensions

- **No OpenRouter key.** MAI is reachable only through OpenRouter. A box
  without that key needs some HQ fallback, or none (live text only).
- **Existing settings and history.** Boxes with a stored `hqService` of a
  removed service need a migration. Old transcripts keep their recorded
  service name.
- **Request size.** OpenRouter's body limit caps each request today
  ([request size cap](../closed/exploration/2026-12-06-openrouter-transcription-size-cap.md)).
- **Superseded work.** [Move to Voxtral 3](2026-10-20-upgrade-transcription-to-voxtral-3.md)
  is probably superseded if Voxtral goes. Decide when this is planned.
- **Language fit.** Some HN practitioners prefer Voxtral or Whisper for
  dialects and mixed languages. The boxholder's use is mostly English.

## Gemini Transcribe 1 (noted 2026-12-10)

Google released `gemini-transcribe-1` (batch) and `gemini-transcribe-live-1`
(streaming over the Live API WebSocket, 16 kHz PCM, 10 minutes per
connection) on 2026-12-10 (blog.google, "Gemini Transcribe 1"). From the
announcement, the Vertex model page, and the Gemini API pricing page:

- **Price:** about $0.19 per audio hour batch, $0.38 live. MAI 2.5 is $0.10.
- **Route:** the Gemini API directly. Not on OpenRouter as of 2026-12-10. The
  box already holds a Gemini key for audio questions and speech.
- **Formats:** the Gemini API audio page lists `audio/webm` and `audio/opus`,
  which MAI over OpenRouter refuses. Inline requests up to 20 MB; larger
  files through the Files API.
- **Features:** word-level timestamps (batch, up to 8 hours), diarization up to
  8 speakers under 15 minutes, vocabulary biasing up to 1,000 terms (MAI:
  10,000), a `SMART` mode that removes fillers and self-corrections, and an
  experimental voice-editing mode (spoken instructions edit a given text).
- **Accuracy:** Google claims 2.2% batch WER and 2.6% streaming WER on
  Artificial Analysis, first for streaming on Voice Arena. No head-to-head
  numbers against MAI.

Bears on two choices here: the HQ model (WebM accepted, no OpenRouter
dependency, roughly twice the price) and the one cloud live-text service.

**2026-12-12, landed in worktree `gemini-transcribe` (not yet merged):** the
`gemini` HQ service, `gemini-transcribe-1` direct with the box's `gemini` key,
added as one more option; defaults unchanged. Measured: WebM, Ogg, WAV, MP3, and
M4A accepted as-is; 30 min of Opus answers in about 18 s, 60 min in 35 s; the
documented 20 MB request cap was not enforced up to 80.5 MB. Pieces are 30-minute
Ogg Opus. About $0.22 per audio hour measured with word timing. Diarization
(`diarization_mode: "speaker"`) worked on a two-voice clip but is not wired.
The live model is not added: its sessions end at 10 minutes. Details:
`beebox/docs/implemented-plans/gemini-transcribe-hq.md`.
