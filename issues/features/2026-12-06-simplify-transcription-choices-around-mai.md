---
title: "Simplify transcription choices: one cloud model for the after-the-fact pass, and only the choices that matter"
workstream: unattached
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
