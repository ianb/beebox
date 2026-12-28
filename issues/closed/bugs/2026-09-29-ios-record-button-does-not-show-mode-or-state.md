---
title: "The iOS record button doesn't show recording and paused the way the web button does"
workstream: bug-burn-down
area: ios
labels: [voice]
filed-by: agent
discovered-by: Ian
discovered-in: main — boxholder report, 2026-09-29
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The recording and idle colors are done, and the paused look is done with issues/bugs/2026-08-30-ios-mic-pause-during-speech-not-shown.md, which holds the phone check.

On web, the record button shows which mode and state voice input is in. The native iOS composer's button does not.

## Web (`beebox/src/frontend/src/components/chat/InteractiveChat-composer/InteractiveChat-voice-button.tsx`)

- Idle: filled primary circle with a microphone icon.
- Recording: filled red circle with a white stop square.
- Paused while the agent speaks (`voicePaused`): half-opacity primary, pulsing, with a pause badge. Tapping it resumes.
- The live/HQ state appears in `MicOverlay` above the button (`InteractiveChat-composer/view.tsx`).

## iOS (`ios-app/BeeBox/Views/NativeComposerView.swift`, `trailingControl` / `microphoneButton`)

- Idle: `mic.fill` on a gray tertiary-fill circle.
- Recording: a red `stop.fill` glyph on the same gray circle, with no red fill.
- Starting and sending show a spinner.
- There is no paused state, no overlay, and no animation.

## The fix

Whether the paused state has a native counterpart needs checking: the native `voiceTurn` and speech-playback state exist, but nothing drives the button's look from them. The fix should match the web states rather than invent new ones. This is a shared surface, so use the bbx-ios-overlap skill.

## Audit 2026-10-22

Still true: `NativeComposerView.swift` has no paused state or animation (`microphoneButton` at `:648`, `trailingControl` at `:599`).

Note 2026-12-23: [narration mode was
removed](../../beebox/docs/plans/retire-narration-mode.md), with its icon and its
bridge message. The recording and paused looks stay open.

Checked 2026-12-26: all of it is still true. The paused state does have a
native counterpart: `waitingForSpeech` in `NativeVoiceTurnState`
(`ios-app/BeeBox/Services/SpeechDictation.swift`). It is private, and the
button does not read it. What the paused button looks like and what a tap on
it does is one question, asked in [the microphone pause
issue](2026-08-30-ios-mic-pause-during-speech-not-shown.md#question-for-the-boxholder-2026-12-26).
What only this issue covers is the recording and idle colors: the web fills the
circle red while recording and with the primary color when idle, and iOS kept
it gray in both.

Fixed 2026-12-26: the idle button is a white microphone on the accent color,
and while the phone listens it is a white stop square on red. During the pause
for the box's speech it keeps its old look, a red square on gray, until the
question above is answered. That is the only part left.
