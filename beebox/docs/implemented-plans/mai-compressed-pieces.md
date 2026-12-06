---
title: "MAI HQ pieces: Ogg Opus audio and 30-minute pieces"
status: implemented
workstream: transcription-size-cap
issues:
  - ../../../issues/closed/exploration/2026-12-06-openrouter-transcription-size-cap.md
---
# MAI HQ pieces: Ogg Opus audio and 30-minute pieces

The HQ job sends MAI-Transcribe 2.5 pieces of at most 300 s of WAV. This plan
encodes MAI audio to Ogg Opus before it is sent and raises the MAI piece
length to 1800 s, from measurements taken on 2026-12-06.

**Issues addressed:**
[openrouter-transcription-size-cap](../../../issues/closed/exploration/2026-12-06-openrouter-transcription-size-cap.md).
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
| Opus 24 kbit/s, 30 min | 6.7 MB JSON | 200 in 8–34 s, diarized or not |
| Opus 24 kbit/s, 60 min | 13.4 MB JSON | 200 in 20–29 s, diarized or not |
| Opus 24 kbit/s, 45 min, diarized | 10.0 MB JSON | 200 in 60.4 s |
| Opus 24 kbit/s, 90 min | 20.1 MB JSON | once HTTP 200 carrying `{"error":{"message":"Provider returned 524","code":524}}` after 162 s; once 200 in 67.7 s, diarized |
| WAV 769 s, multipart | 24.6 MB file | 200 |
| WAV 900 s, multipart | 28.8 MB file | 400 "Audio file exceeds the 25 MB multipart upload limit" |

JSON bodies up to 51 MB were accepted, and a 76.5 MB body was dropped after
upload. That suggests a size ceiling somewhere above 51 MB without locating
it; OpenRouter does not document one (its STT guide says base64 JSON past
25 MB is rejected for providers other than OpenAI and Groq). Multipart
enforces exactly 25 MB. With Opus the body is far below both, and processing
time is what varies: 30-minute pieces answered in 8–34 s, 60-minute ones in
20–29 s, one 45-minute request in 60 s, and 90-minute ones once in 68 s and
once with a 524 timeout.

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

The smallest fix: in the HQ job, encode each MAI piece's PCM to Ogg Opus
with an `ffmpeg` child, and give the MAI services an 1800 s limit. The same
fix also handles the provider's error-in-a-200 answer. One track.

Estimate: source and tests about 200 lines; authored docs about 30 lines
(this plan aside); generated output none.

## Stated preferences this plan trades against

- Handoff (labeled paraphrase of the boxholder's ask): compress, possibly
  only when a piece would otherwise exceed the cap; raise the per-piece
  policy to what the measurements support; record evidence in `source`.
  This plan compresses always for MAI: compression costs no accuracy
  (measurement 3), and one path is simpler than two.
- Memory `feedback_minimal_concepts_prefer_primitives`: no new limit kind and
  no per-service format field; the HQ job asks `isMaiHqService`, which
  already exists.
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
  audioFormatToken(params.filename) }`, so a piece named `piece-N.ogg` is
  sent as format `ogg` with no change there.
- `src/core/voice-recording/hq-job/core.ts` wraps each piece's PCM in a WAV
  header before `transcribePiece`. The encode replaces that step for MAI.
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
  `encodePcmToOggOpus(pcm: Buffer, opts?: { command?: string; deadlineMs?: number }): Promise<Buffer>`
  runs `ffmpeg -f s16le -ar 16000 -ac 1 -i pipe:0 -c:a libopus -b:a 24k
  -application voip -compression_level 5 -f ogg pipe:1`, collecting stdout.
  Failure, or no exit within 180 s (the child is killed), throws
  `OpusEncoderError implements TranscriptionError` (permanent unless the spawn was refused for resources),
  `code: "opus_encode_failed"`. (b) In the HQ job, `encodePiece` sends a
  MAI piece as `piece-N.ogg` from the PCM slice directly (no WAV copy), and
  every other service's piece as WAV, as before. The encode runs inside the
  attempt's `try`, so its failure is recorded like any other. The narration
  route and the CLI are unchanged. (c) `shapeOpenRouterResult`: a record with
  an `error` object whose `code` is a number throws an `OpenRouterApiError`
  with that status, so classification treats it like the HTTP status. (d)
  `transcription-services.ts`: a new `MAI_OPENROUTER_OPUS` limit,
  `kind: "seconds"`, `maxSeconds: 1800`, with the dated observations in
  `source`; `mai` and `mai-diarized` use it alone; `MAI_DIARIZATION` is
  deleted. Whisper keeps `OPENROUTER_JSON_BODY`, its `source` marked
  historical for MAI.
- **Why.** 300 s pieces restart speaker letters every 5 minutes and split
  context. Measurement 3 shows Opus costs nothing in accuracy, measurement 1
  that a 30-minute Opus piece is 6.7 MB and answers in about 30 s.
- **Vocabulary lock-ins.** `encodePcmToOggOpus`, `OpusEncoderError`,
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
  - Track 1 changes only the HQ job: searched `transcribeAudioHq(` in `src/`: the
    HQ job (`hq-job/core.ts:79`), the narration route
    (`webapp/routes/chat/audio-routes.ts:211`) and the CLI
    (`cli/commands/chat/audio.ts:274`). The latter two keep sending what
    they receive; Track 2 transcodes WebM from them for MAI.
  - Word timing survives Opus at the end of a long piece (call recordings
    ask for words): the two 30-minute pieces of measurement 4 end at
    1799.6 s and 1792.6 s, against reference turns ending at 1800.8 s and
    1792.8 s; an end-to-end run of `encodePcmToOggOpus` and
    `transcribeAudioOpenRouter` (`mai-diarized`, word timestamps) on minutes
    30–60 returned its last word at 1799.9 s.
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

Compressing only when a WAV piece would exceed 300 s adds a second path
that measurement 3 gives no reason for: Opus and WAV score alike.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| ffmpeg missing, exits nonzero, or stalls | new: encoder test (missing command, `false`, `yes` past a 200 ms deadline) | `OpusEncoderError`: permanent, except a spawn refused for resources (`EAGAIN`, `EMFILE`), which retries | Clear: HQ fails with the message |
| A 30-minute piece times out (524 in a 200 body) | new: shaper test | `OpenRouterApiError` status 524 → transient, same piece retried | Clear: `retrying` state with `upstreamStatus` |
| ky's 120 s client timeout on a slow answer | existing behavior | network error → transient | Clear |
| Several recordings encode at once (startup resume) | — | each child about 20–50 MB; a request now holds about 12 MB of Opus and base64 where a 300 s WAV piece held about 22 MB | n/a |

> No critical gap. A persistent timeout on one 30-minute piece retries the
> same piece for up to the 24 h bound rather than shortening, as a 524 on a
> 300 s piece does today. A call transcript folds without that person's HQ
> text after its own 30-minute wait (`core/chat/call-transcript/deliver/core.ts`),
> so a long retry reaches the call late. Measurement 1 shows 30-minute pieces
> answering in under 35 s; accepted, and reported to the boxholder as a
> decision (shorten the piece on a repeated 524).

## Agent-flow / user-flow edge cases

Walk: a 40-minute call recording with `mai-diarized`.
1. `runHqJob` → `hqPieceSeconds("mai-diarized")` = 1800 (`pieces.ts:39`).
2. `planPieces` → two pieces, 1800 s and 600 s.
3. `encodePiece` encodes each piece's PCM to `piece-N.ogg` (about 5 MB for
   the first) and passes it with `wordTimestamps: true` (a call) to
   `transcribeAudioHq` → `transcribeAudioOpenRouter`, which sends format
   `ogg`.
4. Each piece returns words; `joinPieceWords` shifts the second piece's
   words by 1800 s, and the call fold places them by time.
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

Unit tests: the shaper's error-in-200 case reaching `transient` with status
524; `hqPieceSeconds` values for `mai` and `mai-diarized`; the HQ job sending
one `piece-1.ogg` starting `OggS` for ten minutes on MAI; `encodePcmToOggOpus`
on real PCM (ffmpeg present in dev and CI, as for `mp3-encoder` tests) and
its three failures.

### Track 2: WebM to MAI, transcoded

- **What.** `transcodeToOggOpus(audio)` in the same encoder module decodes
  any container ffmpeg reads and encodes it with the Track 1 settings, with
  `-af asetpts=PTS-STARTPTS,aresample=async=1:first_pts=0`. In
  `transcribeAudioOpenRouter`, for MAI, `audioForModel` transcodes a file
  that is WebM by its EBML header, or by its name (an unknown extension falls
  back to `webm`) when its bytes are not Ogg, and sends `format: "ogg"`. An
  Ogg file (`.opus` included) goes as `ogg` unchanged. Other
  formats and other models pass through. The encoder moves to
  `core/transcription/` because the dispatcher now uses it.
- **Why.** `bbx chat retranscribe` and `POST /api/chat/transcribe-audio` pass a
  browser recording (WebM) to the HQ service as is, and MAI refuses WebM.
  The plan review had dropped this transcode as out of scope; the
  boxholder asked for it on 2026-12-06 (issue
  `2026-12-06-mai-rejects-webm-audio`).
- **Measured 2026-12-06.** A Chrome `MediaRecorder` WebM (Opus, no duration
  or cues) sent raw: 400 `invalid_audio`. Transcoded without `asetpts`, the
  Ogg starts at −13 ms (the WebM track's codec delay) and MAI refuses it as
  "Supported file format but file is malformed". Restamped from 0 it is
  accepted, and both `mai` and `mai-diarized` transcribe it in under a
  second. `asetpts=N/SR/TB` alone would also start at 0 but collapse a gap
  in the input's timestamps (4 s of timeline with 2 s of audio became 2 s),
  moving later word times; `aresample=async=1` fills the gap with silence.
  The filter runs on production's ffmpeg 6.1.1. Gaps of about 80 ms or less
  are not filled (`aresample`'s default threshold) and shift later words by
  that much; accepted.
- **Not handled.** A truncated WebM decodes as far as it goes and that part
  is transcribed, as Whisper would. Concurrent large uploads each hold their
  buffer while ffmpeg runs; the web frontend has no caller of the route and
  iOS sends WAV, so no limit is added.

## Implementation order

1. Encoder module and test.
2. HQ job encoding, error-in-200, limits, test updates, and doc comments
   that state 300 s for MAI (`openrouter.ts` header, `pieces.test.ts`).

Cross-model plan review (codex gpt-6.2-sol, 2026-12-06) moved the encode
from the OpenRouter arm into the HQ job, dropped the WebM transcode, and
added the encoder deadline and the word-timing check. The boxholder then
asked for the WebM fix (Track 2, after Track 1). Its diff review (codex
gpt-6.2-sol, two rounds) added the gap filling, the EBML sniff, and Ogg
passthrough; truncated input, an upload concurrency limit, and short gaps
were declined, as above.

## Rollout shape

Code-only. Recordings already mid-job keep their stored piece length.
