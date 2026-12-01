---
title: "On-device live text gives up during silence and leaves a half-working recording open"
workstream: live-text-giveup-close
area: beebox
labels: [voice, transcription]
filed-by: agent
discovered-by: Ian
discovered-in: main session — dictating with on-device live text
---

The stall guard from
[on-device live text can stop returning words](../closed/bugs/2026-11-19-on-device-live-text-silent-stall.md)
fired while the person was quiet. The recording stayed open in a degraded
state:

- A banner at the top of the chat: "On-device live text stopped responding",
  with only a dismiss link.
- Next to the stop button: "Recording · live text paused / spoken commands
  unavailable".
- The composer still said "Listening…" with no text.

## Expected

When the guard gives up, close the voice transcription the same way the idle
close does (`IDLE_CLOSE` in
`beebox/src/frontend/src/machines/realtimeTranscriptionMachine.ts`): stop the
recording, play the mic-off sound, and keep any words already heard in the
composer. Do not leave a recording open that shows no text and accepts no
spoken commands.

## Cause leads

- **False stall in silence.** The guard counts time when the mic level is at or
  above `SPEECH_LEVEL = 0.5` and the recognizer returns nothing
  (`beebox/src/frontend/src/machines/realtime-transcription-live/transcription-browser-speech.ts`,
  `onTick`, `onStall`). The threshold was never calibrated against a real
  microphone. Room noise can pass it, and three 4 s stalls (about 12–16 s of
  noise) end live text for the segment.
- **Give-up becomes "live text off, still recording".** `giveUp` calls
  `onServerError`. The actor's `abandonLive`
  (`transcription-actor.ts`) treats that like a lost network service: live text
  stops and the recording continues. For a network service, the recording can
  still be transcribed at send. With on-device live text, the person sees
  nothing and cannot use spoken commands, so continuing has little value.

## Tensions

- **Words spoken after the give-up.** If the guard fires while the person is
  speaking, closing the recording loses what they say next. The mic-off sound
  is the signal. Compare with the idle close, which has the same trade.
- **Calibration or close.** A better threshold makes false stalls rarer, but a
  real stall still needs a clean failure. Both changes are in scope.
- **The banner.** The idle close already shows its own notice. The give-up
  should use the same notice style, not a second banner that stays.
