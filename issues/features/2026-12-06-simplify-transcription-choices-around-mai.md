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
(`beebox/src/shared/transcription-services.ts`: `gpt-transcribe`, `gpt-diarized`,
`whisper`, `voxtral`, `voxtral-diarized`, `mai`, `mai-diarized`, `gemini`) and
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

**2026-12-31:** the direct `gemini` HQ service was removed (no box used it), and
OpenRouter now comes before a service's own provider key where both can serve it
(boxholder). OpenRouter lists `google/gemini-3.5-transcribe`; whether it is the
same model was not checked.

## Choose by key (boxholder, 2026-12-23)

The goal is that a person does not need accounts with several payment
services. So the unit of choice is a key, and each key should bring a complete
set. Some of the services here were added when they were ahead of the rest; now
several do the same job. The boxholder remembers poor voice latency through
OpenRouter and asked whether that is still true.

People more often hold an OpenAI key than a Mistral one (boxholder, 2026-12-23).

**Proposed sets**

| The box has | Live text | Final transcript | Spoken replies |
|---|---|---|---|
| No key | on the device | on the device (iOS); live text (web) | none |
| OpenAI | on the device, or OpenAI realtime | GPT Transcribe; the diarizing model for speaker labels | OpenAI |
| OpenRouter | on the device | MAI 2.5, speaker labels on request | Gemini 3.8 Flash-Lite |

Either key is enough alone, and OpenAI's is the only one of the two with live
text. Both also serve search embeddings. The Mistral, Deepgram and direct Gemini
voice routes would go, though 6 boxes select Voxtral and 2 select Deepgram for
live text today. No box selects OpenAI realtime, so it must be tried on real
speech before the others go. The box uses `gpt-realtime-whisper` there; the key
also lists the newer `gpt-live-transcribe`.

**Measured 2026-12-23** from a laptop, synthetic speech, 8 calls each, three
requests at a time. Median seconds, with the slowest in parentheses.

| Transcript | 7 s clip | 20 s clip |
|---|---|---|
| Whisper, OpenAI direct (today's default) | 1.90 (2.95) | 3.07 (9.32) |
| Whisper, OpenRouter | 1.93 (2.94) | 3.49 (14.40) |
| MAI 2.5, OpenRouter | 0.78 (1.07) | 1.28 (1.82) |
| GPT Transcribe, OpenAI direct (measured separately) | 0.84 (8.41) | not measured |
| Gemini Transcribe 1, direct | 1.34 (1.65) | 1.89 (2.27) |
| Voxtral mini, Mistral direct | 0.69 (0.84) | 1.16 (1.50) |
| Voxtral mini 3.1, OpenRouter | 0.84 (1.08) | 1.43 (2.16) |

| Speech, one 20-word reply | First audio | Whole clip |
|---|---|---|
| gpt-4o-mini-tts, OpenAI direct (today's default) | 0.55 (0.84) | 1.40 (1.70) |
| Gemini 3.8 Flash-Lite, OpenRouter | 0.57 (0.60) | 1.53 (1.61) |
| Inworld TTS 2 Flash, OpenRouter | 0.27 (0.50) | 0.67 (0.78) |
| ElevenLabs Flash 2.5, OpenRouter | 0.37 (0.51) | 0.51 (0.68) |

Gemini's figure is for raw PCM, before the MP3 encoder. The production server
was not measured.

**OpenRouter's audio API has changed, and code comments are out of date**

- Speech takes `instructions`. With "whisper very quietly", Gemini 3.8 through
  OpenRouter fell from -18 to -30 dB and did not read the direction aloud. Its
  absence is why `core/tts/resolve.ts` refuses this route.
- Transcription takes `prompt`, `keyterms` and `diarize`. MAI 2.5 accepted all
  three and returned speaker labels. Whether `prompt` changes MAI's text was not
  tested; the API reference says many providers ignore it.
  `core/openrouter.ts` and `dispatch/openrouter.ts` say the parameter does not
  exist.
- There is still no live (websocket) transcription, so live text needs the
  device or a second key.

**What people use** (messages in production transcripts, 2026-10-27 to
2026-12-23): 507 spoken and 687 typed. Of the 212 spoken messages that name
where their text came from, 146 came from Apple's on-device recognizer, 62 from a
box service and 4 from live text alone.

**Still open:** whether MAI is good enough on real speech in the languages used;
what a box with only an OpenAI or Gemini key gets; whether two boxes on Deepgram
have a reason to stay.

## GPT Transcribe is the default (2026-12-23)

The boxholder agreed to use GPT Transcribe. It is now the default HQ service and
replaces the two `whisper-llm` services; a stored choice of either reads as
`gpt-transcribe`. It works with an OpenAI key or an OpenRouter key, so the "no
OpenRouter key" tension above is gone for boxes with an OpenAI key. `whisper`
stays for word timings.
