---
title: "iOS: input pauses while the box speaks, but the UI still looks like an open mic"
workstream: unattached
needs: [manual-testing]
area: beebox
labels: [ios, voice, chat]
filed-by: agent
discovered-by: Ian
discovered-in: main session — "iOS pauses input while there is speech, but doesn't show it"
priority: important
---

On iOS, when the box's speech playback starts mid-voice-turn, dictation input
pauses — by design, the turn stays open across the pause
(`NativeComposerView.swift` ~:988: "the turn stays open across the pause for
the box's speech and the reply streaming in before that speech starts") — but
the composer keeps its listening face. It **looks like the mic is open** while
nothing the user says is being heard.

The honest state is "paused while the box speaks", and it needs a face:
distinct mic-button state (paused, not recording, not idle), and ideally a
one-word label so the user knows speaking is futile until playback ends.

Boundaries with the siblings, so three issues don't fight over one control:

- [record-button-silently-waits](2026-08-20-ios-record-button-silently-waits-for-speech.md)
  (`voice-barge-in`, fix awaiting manual test) is about *pressing record
  during speech* — barge-in. This issue is the *already-open* turn's face
  during the pause.
- [narration icon ambiguity](../closed/bugs/2026-08-06-narration-mode-icon-ambiguous-with-mic.md)
  is the same control's iconography from another angle; whoever designs the
  paused state should check all three states read distinctly.

If barge-in lands fully (speech stops when you talk/press), the paused state
may become rarer but not gone — the pause still exists between reply
streaming and playback start. The `voice-barge-in` dormant stream is the
natural owner if it resumes; otherwise standalone.

## Question for the boxholder (2026-12-26)

Checked: still true. During the pause the native button shows the red stop
square, the same as while it records (`trailingControl` in
`ios-app/BeeBox/Views/NativeComposerView.swift`). The app already knows about
the pause (`waitingForSpeech` in `NativeVoiceTurnState`,
`ios-app/BeeBox/Services/SpeechDictation.swift`), but the button does not read
it.

The "paused look" is the button while the box speaks and the phone is not
listening. The web app has one: a pulsing, half-strength microphone with a
small pause mark, and a tap stops the speech and opens the microphone. Should
the iOS button copy it, tap included?

- Yes: you can see that the phone is not listening, and one tap lets you talk
  over the box. To end the voice turn during the pause you tap twice: once to
  open the microphone, once to stop.
- Copy the look but keep today's tap: you see the pause, and one tap still ends
  the voice turn. To talk over the box you tap twice, and iOS and web differ.

Cost: about 40 lines of Swift and a device check. Lean: yes, copy both. The
same change would give the recording button the web's solid red circle, which
[the record button issue](../closed/bugs/2026-09-29-ios-record-button-does-not-show-mode-or-state.md)
asks for.

## Manual testing

The agent took the lean above: the iOS button copies the web's look and tap.

1. Dictate, then let the box speak. The button is a faint pulsing microphone with a pause mark.
2. Tap it. The speech stops, the phone listens, and the earlier words are still there.
3. With Reduce Motion on, the button does not pulse. VoiceOver says what a tap does.
