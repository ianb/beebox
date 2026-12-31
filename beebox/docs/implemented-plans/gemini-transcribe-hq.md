---
title: "Gemini Transcribe 1 as an HQ transcription option"
status: implemented
workstream: gemini-transcribe
issues: []
---
# Gemini Transcribe 1 as an HQ transcription option

**Removed 2026-12-31** (boxholder): no box used the service, and it needed a
separate Google key.

This plan adds Google's `gemini-transcribe-1` as one more HQ (after-the-fact)
transcription service, named `gemini`, beside Whisper, Voxtral, and MAI. The
boxholder asked for it "just as another option": defaults and the existing
choices do not change.

**Issues addressed:** none closed. Related and left open:
`issues/features/2026-12-06-simplify-transcription-choices-around-mai.md`
(the broader choice-simplification discussion; this plan adds a dated note to
it) and `issues/watch/2026-08-27-gemini-transcribe-as-transcription-backend.md`
(its evaluation on the boxholder's own audio is not done here). Searched
`issues/` for `gemini`, `transcri`, `hqService`: no other item.

## Design

No design section: the change adds one row to an existing picker
(`VoiceChip/panels.tsx`, `HQ_TRANSCRIPTION_OPTIONS`) with the same behavior as
its neighbors. No new surface, card, or chat behavior.

## Smallest fix and budget

Smallest fix: one new value in the HQ vocabulary, one dispatch arm that calls
the Gemini API with the box's existing `gemini` key, and one picker row. That
is the chosen design. Most consumers of the closed set derive from the shared
array; the few that need a hand edit are listed under Track 1, *Depends on*.
The CLI's `--file` path has no size cap of its own; a pre-check was considered
and not added (an operator-run tool; a provider refusal already surfaces).

Estimate: source and tests about 400 lines (new arm ~180, its test ~150,
edits ~70); authored docs about 60 (this plan excluded); generated output 0.

Uses of the changed vocabulary (`HqTranscriptionService` /
`HQ_TRANSCRIPTION_SERVICES`), searched with `git grep` in `beebox/src`:
`cli/commands/chat/audio.ts:30,49,208,219` (derived from the array),
`core/capture/staging-schema.ts:162` (`z.enum` of the array),
`core/model-capabilities.ts:74` (a `Record`, needs an entry),
`core/voice-recording/hq-job/core.ts:32,96` and `pieces.ts:15`,
`core/transcription/dispatch/core.ts`, `webapp/trpc/routers/transcription.ts:22`
(`z.enum` of the array), frontend `VoiceChip/panels.tsx:68-77` (hand list),
`VoiceChip/view.tsx:17` and `use-native-bridge.ts:2` (`isDiarizedHqService`
only). iOS (`ios-app/`) carries `hqService` as `String?` everywhere
(`NativeComposerContract.swift:38,68`, `QuickChatOutbox.swift:22,41`), so a
new value needs no native change.

## Stated preferences this plan trades against

- Boxholder, via the handoff: "just as another option: do not change defaults,
  and do not remove or reshuffle the existing choices."
- Handoff: reuse the existing `gemini` secret and its grant path; never change
  credentials.
- `shared/transcription-services.ts:1-15`: the vocabulary is written once and
  shared by engine, router schema, and picker, after an earlier drift. The new
  value goes there first.
- `shared/transcription-services.ts:29-36`: each HQ length limit cites a doc
  URL or a dated measurement.
- Memory "Operational simplicity beats per-call cost": Gemini costs about twice
  MAI per hour, but needs no OpenRouter key on a box that already holds
  `gemini`. This plan does not weigh it as a default; it only offers it.

## What already exists

- **HQ vocabulary**: `shared/transcription-services.ts:110-118`,
  `HQ_SERVICE_DEFINITIONS` with `{ id, lengthLimits }`. Reuse: add one entry.
- **HQ dispatch**: `core/transcription/dispatch/core.ts:290` `dispatchHqTranscription`
  branches by service. Reuse: add one branch before the Whisper route.
- **The arm contract**: return `TranscriptionResult | DetailedTranscriptionResult`
  (`core.ts:44-80`); throw a `TranscriptionError` with `permanent`, `code`,
  `status`, `body` (`core.ts:82-105`), which `extractHqErrorInput` reads and
  `voice-recording/classify.ts` `classifyHqError` classifies (4xx permanent
  except 408/413/429; 5xx transient except 501). Implementers:
  `dispatch/openrouter.ts` (`OpenRouterApiError`, `OpenRouterNetworkError`,
  `OpenRouterTranscriptionShapeError`), `dispatch/whisper.ts`,
  `voxtral/core.ts`, `dispatch/deepgram.ts`, `dispatch/fake.ts`. The new arm
  mirrors `openrouter.ts`'s three error classes.
- **The key**: `core/gemini-key.ts:33` `getGeminiApiKey(boxRoot, { purpose, observe })`
  reads the `gemini` secret at `server` access; null when not granted. Reuse
  as-is with `purpose: "transcription"`.
- **Gemini REST helper**: `services/gemini-rest.ts` wraps
  `models/{model}:generateContent`. Not reused: Transcribe 1 is served on the
  Interactions endpoint with a different body and response (see Prior art).
  The arm keeps its own small ky call, as `openrouter.ts` does.
- **Opus pieces**: `voice-recording/hq-job/core.ts:95-105` `encodePiece`
  sends MAI pieces as Ogg Opus (`encodePcmToOggOpus`) and every other service
  as WAV. Reuse: Gemini pieces go as Opus too.
- **Response text helpers**: `transcription/voxtral-text.ts`
  (`repairMissingSentenceSpaces` etc.). Not needed: Gemini's text is already
  spaced and punctuated (measured below).
- **Capability table**: `core/model-capabilities.ts:74-82`. Add
  `gemini: capability(hasGemini, ["gemini"])`; `hasGemini` is already read
  there (line 67).
- **Health line**: `webapp/trpc/routers/health/checks/model-routes.ts:47-53`
  has three HQ cases (MAI, Whisper fallback, Voxtral else). `hqRoutesThroughOpenRouter`
  (`core.ts:285`) returns true for anything not Voxtral, so `gemini` would
  wrongly read as "falls back to OpenRouter". Both change.
- **Secret uses list**: `core/secrets/uses.ts:65-69` lists what `gemini` is
  used for. Add one line.
- **Picker**: `frontend/src/components/chat/VoiceChip/panels.tsx:68-77`. Add one
  row at the end.

## Prior art (external)

All measured 2026-12-12 against the live API with the `test1` worktree box's
`gemini` key and synthetic macOS `say` speech (repository docs read aloud; no
box content). Docs read the same day at `aistudio.google.com/docs/transcription`,
`/docs/models/gemini-transcribe-1`, `/docs/audio`, `/docs/pricing` (the
`ai.google.dev/gemini-api/docs/*` URLs redirect there).

- **Endpoint** (adopted): `POST https://generativelanguage.googleapis.com/v1beta/interactions`,
  header `x-goog-api-key`, body
  `{ model: "gemini-transcribe-1", input: [{ type: "audio", data: <base64>, mime_type }], generation_config: { transcription_config: { mode: { type: "verbatim", timestamp_granularities: ["word"] } } }, store: false }`.
  Not `generateContent`. Measured: 200 in 0.9–1.5 s for a 10 s clip.
- **`store: false`** (adopted): accepted; the response then carries no `id`.
  Sent on every request. The observation is only that the request was accepted
  and no interaction id came back; it is not a documented retention guarantee.
- **Response**: `steps[0].content[0].text` is the transcript;
  `content[0].annotations[]` are `{ type: "word_info", start_index, end_index, text, language_code, start_offset: "0.080s", end_offset, speaker? }`.
  With word timestamps, one annotation per word; without, one per
  language run. `usage.input_tokens_by_modality[{modality:"audio",tokens}]`
  is exactly 25 tokens per second of audio in every run (259 for 10.34 s;
  18000 for 720 s; 47183 for 1887.3 s). No duration field. Silence returns
  200 with no `steps` at all.
- **Formats**: WAV, Ogg Opus, WebM Opus (with and without cues, as a
  MediaRecorder writes it), MP3, AAC in M4A all transcribed correctly. A wrong
  `mime_type` (`audio/foo`) on WAV still worked: the server sniffs.
  Garbage bytes: 400 `{"error":{"message":"Unable to process input: … malformed.","code":"invalid_request"}}`.
- **Size**: the audio page says "Maximum request size is 20 MB total". Not
  enforced on this endpoint as measured: 17.9, 23.0, 30.7, and 80.5 MB JSON
  bodies (WAV, 7–31 min) all returned 200. The HQ job's pieces stay under the
  documented 20 MB anyway: an Opus piece of 30 min is 7.4 MB of JSON, 60 min
  14.8 MB. Whole-file callers (the narration upload, `bbx chat retranscribe
  --file`) send what they are given, which can exceed the documented figure;
  see Walk 2. No Files API.
- **Duration and latency**: Opus 30 min answered in 17.6 s, WebM 30 min in
  19.1 s, Opus 60 min in 34.6 s, all with word timing to the end
  (last `end_offset` 1886.86 s and 3774.28 s). Docs: up to 8 h per request
  with word timestamps; diarization up to 15 min.
- **One accuracy anomaly**: the 31-minute WAV request without word timestamps
  (80.5 MB body) skipped about 340 words where a phrase repeated. The same
  audio as Opus, plain mode, twice, and with word timestamps, had no gap.
  Not explained; another reason to send Opus pieces.
- **Errors**: 402 `payment_required` (a different project's key with
  depleted prepaid credit, from `beebox/.env`); 400 `invalid_request` for a
  bad config value. Error `code` is a string, not a number.
- **Price** (pricing page, read 2026-12-12): $1.25 per 1M audio input
  tokens and $7.50 per 1M output tokens; Google's blended estimate $0.19 per
  audio hour. Measured on the 60 min run: 94,365 audio tokens ($0.118) and
  13,397 output tokens ($0.100), so $0.22 per hour with word timestamps;
  plain mode used 12% fewer output tokens.
- **Diarization** (evaluated only): `mode: { type: "verbatim", diarization_mode: "speaker" }`
  returned one annotation per speaker turn with `speaker: "spk:0"` /
  `"spk:1"`, correct on a two-voice clip. Not in scope.
- **Not on OpenRouter**: the handoff says not as of 2026-12-10. UNVERIFIED
  today; it does not matter, because this arm goes direct only.

## Ontology

- **`gemini` (HQ service)**: new value of `HqTranscriptionService`
  (`shared/transcription-services.ts:120`). It means the
  `gemini-transcribe-1` model on the Gemini API, verbatim mode, no
  diarization. It is NOT the TTS backend `gemini` (`shared/tts-backends.ts`),
  a different closed set that shares the word because both use the same key.
- **`gemini` (secret)**: existing, `core/gemini-key.ts:18` `GEMINI_SECRET_NAME`.
No other new noun. The choice of Opus for job pieces stays an inline check in
`encodePiece` (`hq-job/core.ts:101`), widened to `gemini`.

## Tracks / scope

### Track 1 — the `gemini` HQ service

**What.** Add `gemini` to the HQ vocabulary with a cited length limit, a
dispatch arm `dispatch/gemini.ts`, Opus pieces, capability and health
entries, the secret's uses line, and the picker row.

**Why.** The boxholder asked for the option. Gemini accepts WebM directly
(MAI refuses it), and a box with a `gemini` key can use it without an
OpenRouter key.

**Direction.**

- `shared/transcription-services.ts`: a `GEMINI_DIRECT_OPUS` limit,
  `{ kind: "seconds", maxSeconds: 1_800, route: "Gemini API direct, Ogg Opus 24 kbit/s inline", source: <measurements above> }`,
  and `{ id: "gemini", lengthLimits: [GEMINI_DIRECT_OPUS] }` appended last
  to `HQ_SERVICE_DEFINITIONS`. 1800 s matches MAI's policy and keeps a piece
  at 7.4 MB of JSON, well under the documented 20 MB. Update the doc
  comment list.
- `dispatch/gemini.ts`: `transcribeAudioGemini(apiKey, params)`. Sends the
  audio as-is (no transcoding) with a MIME type from the first bytes, then the
  filename: EBML → `audio/webm`, `OggS` → `audio/ogg`, `RIFF` → `audio/wav`,
  else by extension (`mp3` → `audio/mpeg`, `m4a`/`mp4` → `audio/m4a` (the MIME Google's transcription page lists; the measured M4A probe sent `audio/mp4` and also worked),
  `flac` → `audio/flac`), else `audio/webm` (the browser recorder's format,
  the same fallback `openrouter.ts` `audioFormatToken` uses). Asks for word
  timestamps (`mode: { type: "verbatim", timestamp_granularities: ["word"] }`)
  only when the caller asks (`options.wordTimestamps`); otherwise sends no
  `transcription_config` (verbatim is the default). Word timing cost 12%
  more output tokens in the 30 min run. `store: false`.
  ky with `timeout: 180_000`, `retry: 0`: the HQ job owns retries
  (`classifyHqError`), and the direct upload path did not retry before.
  `params.prompt` is not sent (`custom_vocabulary` is a term list, not
  free text); warn once per process, as `openrouter.ts:225-231` does.
- Shaping (exported pure function `shapeGeminiResult(body, { wordTimestamps })`):
  text = the `text` of every `type: "text"` content part across `steps`,
  joined. A completed response with no `steps` key is silence → `""` (the
  measured shape). `steps` present but not an array, a text part whose `text` is not a
  string, or no text part at all, is a shape error; so is a 200 body that is
  not JSON (caught at ky's `.json()`, not left to fall into the network-error
  branch). A malformed success must not read as silence. Language = the `language_code` covering the most
  characters across annotations (the 31 min run labeled 17 characters `nso`
  and 17 `de` inside English), else `""`. Duration = audio input tokens / 25
  (an estimate from the measured rate), else the last word's `end_offset`,
  else 0. Words, when asked: all or nothing. Every annotation must carry both
  offsets, parse (`"0.080s"` → 0.08), and be finite and non-decreasing;
  and the annotations' `text` values, joined with spaces, must equal the
  transcript with its whitespace collapsed (coverage: a word missing from the
  annotations fails this); otherwise no `words` at all, with a warning. The call-transcript fold
  (`chat/call-transcript/deliver/fold.ts:99-106`) rebuilds speech from
  `words` whenever they are present, so a partial list would drop speech;
  without `words` it keeps the full text, flagged untimed. Silence with
  timing asked returns `words: []`. Non-empty text with zero annotations
  returns no `words`.
- Errors: `GeminiTranscribeApiError` (status, truncated body, permanent for
  4xx except 429, `code: http_<status>`), `GeminiTranscribeNetworkError`
  (transient), `GeminiTranscribeShapeError` (permanent; body not an object, or
  `status` not `"completed"`). `MissingGeminiKeyError` in `core.ts`
  (permanent, `code: "missing_gemini_key"`), the same shape as
  `MissingOpenRouterKeyError`.
- `core.ts` `dispatchHqTranscription`: `if (service === "gemini")` resolve
  `getGeminiApiKey(params.boxRoot, { purpose: "transcription", observe: true })`,
  throw `MissingGeminiKeyError` on null, call the arm. `hqRoutesThroughOpenRouter`
  returns false for `gemini`, and its return type narrows to
  `WhisperVariant | MaiHqService` still.
- `hq-job/core.ts` `encodePiece`: `isMaiHqService(service) || service === "gemini"`.
- `model-capabilities.ts`: `gemini: capability(hasGemini, ["gemini"])`, and the
  header comment's truth table gains the line.
- `model-routes.ts` `modelRoutesCheck`: a `gemini` case: "HQ transcription
  (gemini) → Gemini only; OpenRouter does not stand in". `geminiKeyCheck`
  (line 87): with no `gemini` key and `hqService` `gemini`, warn that HQ
  transcription will fail, as it already does for the Gemini TTS backend.
- `cli/commands/chat/audio.ts:213`: the `--timestamps` help
  "(voxtral/whisper/deepgram only)" gains gemini (and mai, which already returns
  words; checked when editing).
- `secrets/uses.ts`: `gemini` gains "the Gemini Transcribe high-quality
  transcription pass, when the box's HQ service is set to it".
- `panels.tsx`: `{ label: "Gemini Transcribe (Google)", service: "gemini" }`
  appended after the MAI rows.
- Docs: `docs/secrets.md:81` `gemini` row ("audio questions, scan-import
  vision") gains "HQ transcription"; a dated note in the
  simplify-transcription issue.

**Vocabulary lock-ins.** The stored value `"gemini"` in
`_config/transcription.json` `hqService` and in staging sessions'
`voice.hqRequest.service`. Error code `missing_gemini_key`.

**Depends on.**
- The API shape, formats, timings, and errors: measured, listed in Prior art.
- `getGeminiApiKey` returns null on an ungranted box: `gemini-key.ts:41`
  `if (!resolved.ok) return null;`.
- The `test1` box holds a `gemini` grant: `bbx secrets status .` from the box
  printed `granted: gemini (server)`.
- Closed-set consumers that need a hand edit, found by search, not by
  typecheck: `model-capabilities.ts` (Record; typecheck does enforce it),
  `panels.tsx` (hand list), `hqRoutesThroughOpenRouter` (a predicate that
  would compile with a wrong answer), `model-routes.ts` (both checks),
  `encodePiece`, and the CLI help text. The rest derive from the array.
- `classifyHqError` maps the arm's statuses for the job: `classify.ts:54-71`
  (408/413 → piece-too-long, 429 and 5xx transient except 501, other 4xx
  permanent). The arm's own `permanent` flag, which the direct upload route
  forwards (`audio-routes.ts:228`), follows `openrouter.ts`
  `isPermanentOpenRouterError` (4xx except 429). The two differ on 408/413/501
  exactly as they already do for OpenRouter and Whisper; this plan keeps the
  siblings' contract rather than inventing a third.
- The HQ job passes `options.wordTimestamps` only for call recordings:
  `hq-job/core.ts:294` `wordTimestamps: session.voice.call !== undefined`.

**First implementation chunk.** Vocabulary entry, the Opus check, the arm
with its pure shaper and its tests, the dispatch branch, capability, health
line, uses line, picker row. One commit; no open question inside it.

## Could this be simpler?

Simplest version: route `gemini` through the existing `generateContent`
helper with a "transcribe this" prompt on a general Gemini model. It fails
because the request asks for `gemini-transcribe-1`, which is served on the
Interactions endpoint with its own config; a general model gives no word
timings and is not the model asked for.

Smaller still: never request word timestamps. It fails on call recordings,
which ask for words (`hq-job/core.ts:294`).

Skip Opus pieces and send WAV: a 30-minute WAV piece is 80 MB of JSON, four
times the documented limit, and the one anomaly measured was on that shape
(the same plain mode on the same audio as Opus, run twice, had no gap).

## Subplans

None. Live transcription is not designed here (see NOT in scope).

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Box set to `gemini` holds no `gemini` key | planned: dispatch test, missing key throws `missing_gemini_key` | `MissingGeminiKeyError`, permanent; picker shows the capability warning (`unusableWarning`) | clear |
| Key's project out of credit: 402 | planned: classify 402 → permanent | `GeminiTranscribeApiError` permanent | clear: HQ job fails the pass with the message |
| 429 rate limit / 5xx | planned: classify | transient; HQ job retries with backoff | clear |
| Network timeout at 180 s on a long upload path | no (ky behavior) | `GeminiTranscribeNetworkError`, transient | clear |
| Silence: 200 with no `steps` | planned: shaper test | text `""` | clear: same as other arms' empty transcript |
| 200 with `status` other than `completed` | planned: shaper test | shape error, permanent | clear |
| 200 completed with malformed `steps` or no text part | planned: shaper test | shape error, permanent (not read as silence) | clear |
| Word annotations partial or unparseable on a call piece | planned: shaper test | no `words` returned, warning; the job's join then drops timing for the whole recording and the fold keeps full text, flagged untimed | clear |
| Unknown format bytes | no | server sniffs; 400 `invalid_request` if unreadable, permanent | clear |
| Model renamed or retired: 404 | no | permanent 4xx | clear |

No critical gaps.

## Agent-flow / user-flow edge cases

**Walk 1: boxholder picks Gemini, records a voice message (web).**
1. Picker row → `trpc.transcription.setHqService` (`routers/transcription.ts:53`),
   input checked by `z.enum(HQ_TRANSCRIPTION_SERVICES)` (line 22).
2. `updateTranscriptionConfig` writes `hqService: "gemini"` (`dispatch/core.ts`),
   returns `unusableWarning` if no `gemini` key (`model-capabilities.ts`).
3. Recording finalizes; the HQ job stores `voice.hq.service: "gemini"`
   (`staging-schema.ts:162`), plans pieces with `hqPieceSeconds("gemini")` = 1800,
   encodes each as Opus (`encodePiece`), calls `transcribeAudioHq` with the
   service override, which reaches `transcribeAudioGemini`.
4. Text replaces the live transcript as for any HQ service.
Way out: picking another service writes the new value; recordings already
staged keep `"gemini"` and finish with it.

**Walk 2: direct upload** (`POST /api/chat/transcribe-audio`,
`audio-routes.ts:196`): today's caller is the iOS fallback, which posts
`segment.wav` (`ios-app/BeeBox/Services/ChatAPI.swift:404`); it goes to the
arm unchanged, MIME `audio/wav` from the RIFF bytes. WebM reaches the arm
whole only through `bbx chat retranscribe --file`. On failure the route
answers HTTP 500 carrying the arm's `permanent` flag and code, whatever the
upstream status was (`audio-routes.ts:228`). The upload is bounded by the server's
multipart limit, `webapp/server/app.ts:172` `fileSize: 50 * 1024 * 1024`. A
file over about 15 MB exceeds Google's documented 20 MB request size once
base64-encoded; measured, 80.5 MB requests were accepted, so it is sent whole,
and a refusal would surface as a permanent 4xx like any other. WebM Opus from
the browser recorder reaches 15 MB at roughly an hour.

**Walk 3: `bbx chat retranscribe --service gemini`** (`cli/commands/chat/audio.ts:208`):
the option list prints from the array, so `gemini` appears; `--timestamps`
returns words.

- Wrong tag / wrong field: ADDRESSED — `gemini` HQ vs `gemini` TTS live in
  separate closed sets and separate config files.
- Stale ref: no refs added.
- Two agents touching the same card: not reached; config writes are already
  serialized (`withCardLock`).
- Hand-edit drift: a hand-written `"hqService": "Gemini"` fails the zod enum
  on load, as any misspelt service does today.
- Fabricated free-form value: none.
- Validation error UX: `missing_gemini_key` message names the secret and the
  alternative, like MAI's.
- Partial migration / transition: ADDRESSED — a rollback to a build without
  `gemini` would fail to parse `_config/transcription.json` holding it
  (even when changing the setting, since the update merges with what is on
  disk) and any staging manifest with `voice.hqRequest.service: "gemini"`,
  completed ones included; the older manifest reader would treat such a
  recording as invalid. Same as when `mai` was added. Before a downgrade,
  switch the HQ service away from Gemini and let staged Gemini recordings
  clear. No shim or migration.
- iOS: when the HQ service is not diarized, the native composer may keep the
  HQ pass on the device (`use-native-bridge.ts:95`, `isDiarizedHqService`),
  so a phone dictation may never reach Gemini. That is today's behavior for
  every non-diarized service, Whisper and MAI included, and is not changed.
- Stored state that never clears: none added.

## NOT in scope

- **Live transcription (`gemini-transcribe-live-1`)**: probed, works with an
  ephemeral token and the constrained WebSocket, interim text cumulative per
  utterance and one final per utterance. Not built now because Gemini closes
  each live session at 10 minutes, and the live actor would handle that close
  through its failure path (degraded notice, gap marker, replay) every 10
  minutes. Reported to the boxholder with what it would take.
- **Diarization, SMART mode, voice editing**: the handoff puts them out of
  scope; diarization is measured easy and reported.
- **Vocabulary biasing from `prompt`**: `custom_vocabulary` takes terms, not
  the free-text bias prompt callers pass. Not mapped now.
- **Changing defaults or the OpenRouter route**: explicitly not asked.

## Open design questions

None inside the first chunk.

## Knowledge audits

No new agent-facing concept: an HQ service name is box configuration the
boxholder picks, and the retranscribe CLI lists it from the array.

## What will hold this after it ships

- `test/core/transcription/dispatch/gemini.test.ts`: the pure shaper on
  recorded response bodies (plain, words, silence, non-completed, mixed
  language), MIME choice, and error classification through
  `extractHqErrorInput` + `classifyHqError`. No network.
- Capability cases: a box with only `gemini` (Gemini usable, MAI not) and
  one with only `openrouter` (the reverse), in `model-capabilities.test.ts`.
- Existing tests that list the closed set gain the new value:
  `pieces.test.ts` (piece seconds), `openrouter.test.ts` (routable list),
  `model-capabilities.test.ts` (entry).
- Typecheck holds the `Record` tables.

## Implementation order

1. Track 1 in one commit (tests with it).
2. Real-API check through `bbx chat retranscribe --service gemini` on a
   synthetic recording in the worktree box, and a picker screenshot.
3. Docs: issue note, `secrets.md` if it lists uses.

## Rollout shape

Additive. No data migration. Tests listed above are done-when, plus one real
call through the dispatch path with synthetic audio.
