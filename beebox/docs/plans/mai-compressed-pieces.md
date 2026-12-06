---
title: "MAI HQ pieces: Ogg Opus audio and 30-minute pieces"
status: draft
workstream: transcription-size-cap
issues:
  - ../../../issues/exploration/2026-12-06-openrouter-transcription-size-cap.md
---
# MAI HQ pieces: Ogg Opus audio and 30-minute pieces

The HQ job sends MAI-Transcribe 2.5 pieces of at most 300 s of WAV. This plan
encodes MAI audio to Ogg Opus before it is sent and raises the MAI piece
length to 1800 s, from measurements taken on 2026-12-06.

**Issues addressed:**
[openrouter-transcription-size-cap](../../../issues/exploration/2026-12-06-openrouter-transcription-size-cap.md).
Related, not closed: `issues/features/2026-12-06-simplify-transcription-choices-around-mai.md`,
`issues/features/2026-10-20-same-speaker-names-across-recordings.md` (longer
pieces mean fewer speaker-letter restarts). Searched `issues/` for `opus`,
`size cap`, `piece`, `webm` with MAI: no other item.

## Measurements (2026-12-06)

Test audio: *Pride and Prejudice* (Project Gutenberg, public domain) read by
three macOS `say` voices (Samantha, Daniel, Karen) in alternating turns of at
most 50 words, 0.4 s apart, 100 minutes in all, 16 kHz mono. The generator
records each turn's voice and start and end time, so word error rate (WER)
and speaker assignment are scored against a known reference. Requests match
`transcribeAudioOpenRouter`: base64 in a JSON body, `verbose_json`, and for
the diarized cases `timestamp_granularities: ["word"]` with the
`provider.options.azure.diarization` passthrough. Model
`microsoft/mai-transcribe-2.5`. Total spend about $1.50.

**1. Size and duration.**

| Audio | Body | Result |
|---|---|---|
| WAV 418–900 s | 17.8–38.4 MB JSON | 200, 5.6–10.5 s |
| WAV 594 s, diarized | 25.4 MB JSON | 200 (the 2026-09-10 rejection does not reproduce) |
| WAV 1194 s | 50.9 MB JSON | 200, 14.5 s (diarized: 96.5 s) |
| WAV 1794 s | 76.5 MB JSON | connection closed by the server after the upload |
| Opus 24 kbit/s, 30 / 60 min | 6.7 / 13.4 MB JSON | 200 in 8–34 s, diarized or not |
| Opus 24 kbit/s, 45 min, diarized | 10.0 MB JSON | 200 in 60.4 s |
| Opus 24 kbit/s, 90 min | 20.1 MB JSON | once HTTP 200 carrying `{"error":{"message":"Provider returned 524","code":524}}` after 162 s; once 200 in 67.7 s, diarized |
| WAV 769 s, multipart | 24.6 MB file | 200 |
| WAV 900 s, multipart | 28.8 MB file | 400 "Audio file exceeds the 25 MB multipart upload limit" |

The JSON body has a ceiling between 51 and 76 MB, which OpenRouter does not
document (its STT guide says base64 JSON past 25 MB is rejected for providers
other than OpenAI and Groq). Multipart enforces exactly 25 MB. With Opus the
body is far below both, and processing time binds first: 30-minute pieces
answered in 8–34 s, 45 to 90-minute pieces in 60–68 s, and one 90-minute
request ran into a 524 timeout.

**2. Formats.** MAI accepts `ogg` (Opus), `opus`, `mp3`, `m4a`, `flac`, and
`wav`. It rejects `webm` with 400 `invalid_audio` (the provider cannot open the file).

**3. Accuracy, 594 s clip, diarized.** MAI returns identical output for
identical input (WAV sent twice: same text, same labels).

| Encoding | Size | WER | Speaker accuracy |
|---|---|---|---|
| WAV | 19.0 MB | 1.95% | 87.5% |
| Opus 12 kbit/s | 0.9 MB | 2.17% | 91.5% |
| Opus 16 kbit/s | 1.1 MB | 2.11% | 87.5% |
| Opus 24 kbit/s | 1.6 MB | 2.00% | 85.5% |
| Opus 24 kbit/s, complexity 5 | 1.6 MB | 2.06% | 85.9% |
| Opus 32 kbit/s | 2.1 MB | 2.06% | 86.0% |
| MP3 32 kbit/s | 2.4 MB | 2.17% | 94.6% |

Speaker accuracy maps each returned speaker to its majority voice and counts
words. On 20 and 30-minute clips, WAV and FLAC score the same as Opus (20 min:
WAV 53.6%, Opus 53.7%; 30 min: FLAC 46.7%, Opus 45.8%). Compression does not
change the result; differences between encodings are smaller than those
between clips.

**4. Piece length and speakers.** The first hour, cut into pieces of each
length (Opus 24 kbit/s), scored per 5-minute window with each window's own
best mapping:

| Piece length | Mean window accuracy | Same labels across the hour? |
|---|---|---|
| 5 min (12 pieces) | 63.5% | no |
| 10 min (6) | 56.8% | no |
| 20 min (3) | 61.3% | within each piece |
| 30 min (2) | 59.6% | within each piece |
| 60 min (1, two runs) | 53.2%, 52.9% | yes (one mapping: 52.6%, 51.3%) |

Synthetic voices are a hard case: most errors are one female voice's cluster
absorbing another's turns, at every length. Up to 30 minutes the differences
are noise; one hour looks somewhat worse. WER falls slightly with length
(1.3–1.5% at 30–90 min against about 2% at 10 min).

**5. Encoder.** Production has `ffmpeg 6.1.1` with `libopus` (and ffmpeg is a
deploy-checked tool, `deploy/deploy.sh:1044`). Encoding 5 minutes of noise
there took 2.4–2.6 s and 52 MB peak memory; the same command took 1.2–1.3 s
on the dev Mac, where 30 minutes of speech takes 15.6 s at the default
complexity 10 and 7.8 s at complexity 5. Expect about 15 s on production for
a 30-minute piece at complexity 5.

## Design

No design section: the person sees the same HQ transcript, with fewer
`— part N of M —` breaks and speaker-letter restarts in a recording longer
than 5 minutes.

## Smallest fix and budget

The smallest fix: in the MAI arm of `transcribeAudioOpenRouter`, encode WAV
or WebM input to Ogg Opus with an `ffmpeg` child, and give the MAI services
an 1800 s limit. The same fix also handles the provider's error-in-a-200
answer. One track.

Estimate: source and tests about 200 lines; authored docs about 30 lines
(this plan aside); generated output none.

## Stated preferences this plan trades against

- Handoff (labeled paraphrase of the boxholder's ask): compress, possibly
  only when a piece would otherwise exceed the cap; raise the per-piece
  policy to what the measurements support; record evidence in `source`.
  This plan compresses always for MAI: compression costs no accuracy
  (measurement 3), and one path is simpler than two.
- Memory `feedback_minimal_concepts_prefer_primitives`: no new limit kind and
  no per-service format field; the format decision stays inside the one arm
  that needs it.
- `feedback_operational_simplicity_beats_percall_cost`: ffmpeg is already a
  required runtime tool (`src/core/tts/mp3-encoder.ts:6` "ffmpeg is a
  required runtime tool already"); no new dependency.

## What already exists

- `src/core/tts/mp3-encoder.ts:55` `pcmToMp3` spawns ffmpeg on stdin/stdout
  with a stderr tail and an `Mp3EncoderError`. Reuse its pattern; it is a
  streaming generator for TTS, so a one-shot buffer encoder is a separate,
  smaller function.
- `src/core/transcription/dispatch/openrouter.ts:219` builds the JSON body
  with `input_audio: { data: params.audioBuffer.toString("base64"), format:
  audioFormatToken(params.filename) }`. The encode goes right before it.
- `src/shared/transcription-services.ts:41` `OPENROUTER_JSON_BODY` (300 s)
  and `:60` `MAI_DIARIZATION` (900 s); `:117-118` give them to `mai` and
  `mai-diarized`. `hqPieceSeconds` (`src/core/voice-recording/hq-job/pieces.ts:39`)
  takes the smallest.
- `src/core/voice-recording/classify.ts:54` classifies by status: 5xx except
  501 is transient, so a 524 retries the same piece with backoff.
- `shapeOpenRouterResult` (`openrouter.ts:254`) throws a permanent
  `OpenRouterTranscriptionShapeError` when `text` is missing. A 200 body
  carrying `error` lands there today, so the 524 measured above would fail
  the HQ job permanently.

## Prior art (external)

- OpenRouter STT guide, read 2026-12-06
  (https://openrouter.ai/docs/guides/overview/multimodal/stt): multipart cap
  25 MB; "prefer `mp3` or `opus` for long recordings"; "upstream providers
  time out after 60 seconds per request". Evaluated-only; measurement 1
  shows the JSON ceiling is higher than documented and the timeout is not a
  hard 60 s.
- The model listing (`GET /api/v1/audio/transcriptions/models/microsoft/mai-transcribe-2.5`)
  lists one endpoint, Azure, and no URL input. Evaluated-only.

## Ontology

No new nouns. A "piece" (`pieces.ts`) is unchanged: a byte range of the
recording's PCM. The encoded Ogg Opus buffer exists only inside one request.

## Tracks / scope

### Track 1: Opus for MAI, 1800 s pieces, error-in-200

- **What.** (a) New `src/core/transcription/opus-encoder.ts`:
  `encodeOggOpus(audio: Buffer, opts?: { command?: string }): Promise<Buffer>`
  runs `ffmpeg -hide_banner -loglevel error -i pipe:0 -ac 1 -ar 16000 -c:a libopus
  -b:a 24k -application voip -compression_level 5 -f ogg pipe:1`, collecting
  stdout. Failure throws `OpusEncoderError implements TranscriptionError`,
  `permanent: true`, `code: "opus_encode_failed"`. (b) In
  `transcribeAudioOpenRouter`, for `isMaiHqService(variant)` with format
  token `wav` or `webm`, send `encodeOggOpus(buffer)` as format `ogg`. Other
  formats pass through, since MAI accepts them and MP4 cannot be read from a
  pipe reliably. (c) `shapeOpenRouterResult`: a record with an `error`
  object whose `code` is a number throws an `OpenRouterApiError` with that
  status, so classification treats it like the HTTP status. (d)
  `transcription-services.ts`: a new `MAI_OPENROUTER_OPUS` limit,
  `kind: "seconds"`, `maxSeconds: 1800`, with the measurements in `source`;
  `mai` and `mai-diarized` use it alone; `MAI_DIARIZATION` is deleted.
  Whisper keeps `OPENROUTER_JSON_BODY` unchanged.
- **Why.** 300 s pieces restart speaker letters every 5 minutes and split
  context. Measurement 3 shows Opus costs nothing in accuracy, measurement 1
  that a 30-minute Opus piece is 6.7 MB and answers in about 30 s.
- **Vocabulary lock-ins.** `encodeOggOpus`, `OpusEncoderError`,
  `MAI_OPENROUTER_OPUS`.
- **Depends on.**
  - MAI accepts `format: "ogg"` with Opus content in a JSON body: measured
    (measurement 2; every Opus row of measurement 1).
  - Diarization works through Opus and past 15 minutes on 2.5: measured,
    60 and 90-minute diarized requests returned 3–4 speakers.
  - ffmpeg with libopus on production: `deploy/prod-ssh 'ffmpeg -encoders'`
    listed `libopus` (2026-12-06). The Docker image installs Debian's
    `ffmpeg` (`docker/Dockerfile:107`), which is built with libopus;
    UNVERIFIED in the image itself, checked by the smoke test only for the
    binary (`docker/smoke-docker.sh:76`).
  - Every caller of `transcribeAudioOpenRouter` for MAI: searched
    `transcribeAudioHq(` in `src/`: the HQ job (`hq-job/core.ts:79`, always
    WAV), the narration route (`webapp/routes/chat/audio-routes.ts:211`,
    whatever the client uploads: iOS sends `segment.wav`,
    `ios-app/BeeBox/Services/ChatAPI.swift:410`; the web frontend has no
    caller, `grep transcribe-audio src/frontend` empty), and the CLI
    (`cli/commands/chat/audio.ts:274`, a file or the last message's audio,
    any format).
  - A resumed job keeps its stored, shorter piece length:
    `hq-job/core.ts:219` takes `Math.min(session.voice.hq.pieceSeconds, servicePieceSeconds)`.
- **First implementation chunk.** All of (a)–(d) with their tests: one
  commit.

## Could this be simpler?

Simplest: change only the limit to 1200 s and keep WAV, since a 20-minute
WAV (50.9 MB JSON) was accepted. It fails on the undocumented ceiling: the
body sits within a factor of 1.5 of a rejection that arrives as a closed
connection, and the documentation says it should be rejected at 25 MB. Opus
puts a 30-minute piece at 6.7 MB, under even the documented cap.

Compressing only when a WAV piece would exceed a cap adds a second path that
measurement 3 gives no reason for.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| ffmpeg missing or exits nonzero | new: encoder test with a missing command | `OpusEncoderError`, permanent | Clear: HQ fails with the stderr tail |
| A 30-minute piece times out (524 in a 200 body) | new: shaper test | `OpenRouterApiError` status 524 → transient, same piece retried | Clear: `retrying` state with `upstreamStatus` |
| ky's 120 s client timeout on a slow answer | existing behavior | network error → transient | Clear |
| CLI passes `m4a`/`mp3`/`ogg`/`flac` | — | passed through as today | n/a |
| CLI passes WebM (MAI rejects it today) | new: covered by the encoder's format rule | encoded to Ogg | Clear |

> No critical gap. A persistent timeout on one 30-minute piece retries for up
> to the 24 h bound rather than shortening; measurement 1 shows 30-minute
> pieces answering in under 35 s, so this is accepted.

## Agent-flow / user-flow edge cases

Walk: a 40-minute call recording with `mai-diarized`.
1. `runHqJob` → `hqPieceSeconds("mai-diarized")` = 1800 (`pieces.ts:39`).
2. `planPieces` → two pieces, 1800 s and 600 s.
3. Each piece is wrapped in a WAV header (`hq-job/core.ts`) and passed to
   `transcribeAudioHq` → `transcribeAudioOpenRouter`.
4. Format token `wav` and a MAI variant → `encodeOggOpus` → about 5 MB →
   JSON body with `format: "ogg"`.
5. Two pieces join with `— part 1 of 2 —` markers and letters A, B as
   before (`joinPieceTexts`).
Way out: an encoder failure fails the job permanently with the ffmpeg
message; the recording's audio stays staged, as for any permanent failure.

- Wrong tag / wrong field: ADDRESSED, no agent-facing surface.
- Stale ref: ADDRESSED, none stored.
- Two agents: ADDRESSED, the job's in-flight set is unchanged.
- Hand-edit drift: ADDRESSED, no hand-edited data.
- Fabricated value: ADDRESSED, none.
- Validation error UX: ADDRESSED, encoder error names ffmpeg.
- Partial migration: ADDRESSED, a resumed job keeps its stored shorter length.
- Stored state that never clears: ADDRESSED, nothing new stored.

## NOT in scope

- Whisper over OpenRouter: still 300 s WAV. Its body goes to OpenAI, whose
  limits were not measured here.
- Multipart: capped at 25 MB, below the JSON ceiling; no gain with Opus.
- One-hour pieces: measurement 4 shows somewhat worse speaker accuracy and
  measurement 1 slower, more variable answers.
- Speaker identity across pieces
  (`issues/features/2026-10-20-same-speaker-names-across-recordings.md`).

## Open design questions

None.

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

Unit tests: the shaper's error-in-200 case; `hqPieceSeconds` values for
`mai` and `mai-diarized`; `encodeOggOpus` on a short real WAV (ffmpeg
present in dev and CI, as for `mp3-encoder` tests) asserting an `OggS`
header, and its missing-command failure.

## Implementation order

1. Encoder module and test.
2. MAI arm encoding, error-in-200, limits, test updates, and doc comments
   that state 300 s for MAI (`openrouter.ts` header, `pieces.test.ts`).

## Rollout shape

Code-only. Recordings already mid-job keep their stored piece length.
