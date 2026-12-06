---
title: "Label the same speaker the same way across recordings: voice profiles kept in the box"
workstream: unattached
area: beebox
needs: [design]
labels: [voice, transcription]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-10-20 (Voxtral 3 release)
priority: normal
---

Voxtral diarization labels speakers `speaker_1`, `speaker_2` and so on. The
labels hold only within one request: `speaker_1` in two recordings can be two
different people. The developer asked whether diarization can work across
samples.

## What Voxtral 3 offers

`speaker_references`
([docs](https://docs.mistral.ai/studio/audio/speech-to-text/diarize-speakers)):

- Up to 8 named clips per request, 3–15 seconds each, at least 85% speech.
  WAV, Opus, MP3 or FLAC, base64-encoded.
- Segments then carry the clip's name in place of a generic label.
- Works for file transcription (`diarize: true` with segment timestamps) and
  in realtime sessions (`diarize: true`, set before audio starts).
- At most 10 speakers per request, references included.
- Nothing is kept between requests. Each request sends the clips again.

So identity across recordings is the box's job: keep a voice clip per person
and attach the relevant ones to each diarized request. The box sends no
references today (`beebox/src/core/transcription/voxtral/request.ts`).

## Questions

- **Where a clip comes from.** A segment of an earlier diarized recording
  that the boxholder labels ("this is Sam"), cut to 3–15 seconds. The box
  already has segment times to cut on.
- **Where it lives.** Probably beside the person's card, so a person card
  carries their voice reference.
- **Which clips to send.** Eight at most. The boxholder's own clip is likely
  always included; the rest might come from the chat's subject or recent
  participants.
- **Consent.** A stored voice sample of another person is sensitive data. Say
  in the UI what is stored and let a person remove it.
- **Realtime.** Realtime diarization cannot run with turn detection, and its
  segments have no start and end times.

Related: [listening/note mode](2026-08-29-listening-note-mode.md),
[diarization as a capability](2026-08-31-request-diarization-as-capability-not-model.md),
[move to Voxtral 3](2026-10-20-upgrade-transcription-to-voxtral-3.md).

## Direction (2026-12-06, boxholder)

The HQ pass is moving to MAI-Transcribe 2.5
([simplify transcription choices](2026-12-06-simplify-transcription-choices-around-mai.md)),
which labels speakers per request only and takes no speaker references. So
identity across recordings becomes the box's own job, independent of the
provider. The boxholder's decisions:

- **Voice profiles stored in the box.** A speaker-embedding model (a small
  ONNX model such as ECAPA-TDNN, WeSpeaker, or pyannote's embedding model) runs
  on the box over each diarized segment, using MAI's word times. The box keeps
  the vectors, probably with the person's card, and matches new segments by
  similarity. A practitioner described this pipeline on Hacker News
  (2026-12, MAI 2.5 thread): voice profiles of every speaker, stored as
  vectors, to follow speakers across meetings and shared speakerphones.
- **Trust.** The profiles are built from recordings made on the box and stay
  in the box. The trust model is the group's use of the box. That answers the
  consent question above for now.
- **Suggestions, not certainty.** The match does not have to be perfect. It
  offers the agent likely names ("Speaker 2 is probably Sam"), and the agent
  and people correct it. A correction improves the profile.
- **Not realtime.** This runs on the after-the-fact pass only.
- **Pieces.** The HQ job sends long recordings in pieces
  ([request size cap](../closed/exploration/2026-12-06-openrouter-transcription-size-cap.md)),
  and labels restart in each piece. Profiles also join speakers across the
  pieces of one recording.

The Voxtral 3 `speaker_references` approach above is superseded unless Voxtral
stays.

Use case: the agent listens to group discussions
([listening/note mode](2026-08-29-listening-note-mode.md)) and knows who said
what.
