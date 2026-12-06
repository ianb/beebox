---
title: "Measure OpenRouter's transcription request cap, and fit longer pieces by compressing the audio"
workstream: transcription-size-cap
area: beebox
labels: [voice, transcription]
filed-by: agent
discovered-by: Ian
discovered-in: main session — after the switch to MAI-Transcribe 2.5 (2026-12-06)
resolution: implemented
---

**Closed (implemented, 2026-12-06):** Measurements recorded in the issue and the plan; implemented in c27582571 and a010a6576 (Ogg Opus 24 kbit/s MAI pieces, 1800 s limit, 200-with-error-envelope transient, WebM transcoded).

The HQ job cuts a recording into pieces and sends each as 16 kHz mono 16-bit
WAV, base64-encoded in a JSON body
(`beebox/src/core/voice-recording/hq-job/core.ts`). That is about 32 KB per
second, so 300 s is about 9.6 MB of audio and about 12.8 MB of JSON. The
policy is 300 s per piece (`OPENROUTER_JSON_BODY` in
`beebox/src/shared/transcription-services.ts`), set after a 600 s WAV
(25.6 MB JSON) was rejected with 400 on 2026-09-10. OpenRouter's docs say
"Multipart uploads are limited to 25 MB" and "The upstream provider timeout
is 60 seconds".

Short pieces cost quality: each piece is transcribed alone, so speaker labels
restart in every piece, and context is lost at the cuts.

## Questions to measure (with test audio, real MAI 2.5 calls)

1. Is the limit on bytes, or on duration, or both? Send the same duration as
   WAV and as a compressed format, and the same byte size at two durations.
2. Which compressed formats does MAI accept through OpenRouter (`mp3`, `ogg`
   or Opus, `webm`, `flac`, `m4a`)? At about 24–32 kbit/s Opus, 25 MB holds
   more than 1.5 hours.
3. Does compression change accuracy or speaker labels? Compare WER and
   speaker assignment on the same clip.
4. Does the 60 s upstream timeout bind for long pieces? MAI claims an hour
   of audio in under 6 s.
5. Multipart upload in place of base64 JSON, if OpenRouter offers it for this
   model: it removes the base64 overhead.

## Then

If bytes are the limit, compress before sending: always, or only when a WAV
piece would pass the cap. The encoder must run on the production server (3
cores, small memory). Raise the per-piece policy to what the measurements
support, and record the evidence in the limit's `source` text.

Related: [simplify transcription choices](../../features/2026-12-06-simplify-transcription-choices-around-mai.md).
