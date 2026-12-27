---
title: "Text typed after a recording error is lost when the HQ transcription arrives"
workstream: bug-burn-down
area: beebox
labels: [voice, chat, transcription]
filed-by: agent
discovered-by: Ian
discovered-in: main — boxholder describing it from their own use
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The iPhone composer replaced words typed after a recording with the high-quality transcription. A changed text now goes as it stands. The web composer already kept it. Not yet tried on a phone.

> **Note 2026-10-09 (hq-always workstream).** Every dictated message now gets
> the HQ pass (`beebox/docs/implemented-plans/hq-always.md`), so the HQ wait this bug lives
> in is no longer limited to chats with HQ dictation on: every voice send with
> a recording waits. The restructure did not touch the merge rule in
> `prepareVoiceSubmitEmission`, and nothing in it made a fix natural — the
> "whose text wins" decision below is unchanged and still needs a reproduction
> first. One finding from reading the code: a recording that ends on its own
> (mic loss past its window, silence auto-stop) is sealed without an HQ
> request and its text is folded into the composer; it does not start an HQ
> wait. A wait only follows a send (keyword, Send button, or max duration), and
> `runKeywordSend` clears the composer before the wait starts, so text typed
> during the wait stays in the composer for the next message rather than being
> merged. If the reported loss reproduces, the trigger is likely a send the
> boxholder did not see as a send.

Start a recording. The recording errors and stops. The composer is usable
again, so type a message. The HQ transcription then lands, and the typed text
is gone from what gets sent: it was not part of the transcription, and the HQ
result takes over.

The boxholder: "it stops the recording, and I can type. But then if it does an
HQ transcription, it loses what I typed, because that obviously is not part of
the transcription. And it's just kind of a weird state issue there."

## The rule that produces it

`prepareVoiceSubmitEmission` (`beebox/src/frontend/src/input/voice-intent.ts`)
builds the sent message from the realtime emission staged when the segment
ended, plus the HQ outcome. Its own doc comment states the rule:

> The id and the frozen composer context (typed prefix, selections,
> attachments) never change; composer input added during the wait belongs to
> the next message.

On the `hq` branch the text becomes `priorInput` — `realtime.text` sliced at
`spokenStart`, i.e. only what was typed **before** speaking — joined to the HQ
result. Anything typed after the segment was staged is not in that snapshot.

That rule is correct for the case it was written for: the user speaks, the HQ
pass runs for a second or two, and they start typing the *next* thing while it
finishes. It is wrong after an error, because the user has no reason to
believe a pass is still in flight. The recording visibly failed and stopped.
Typing is not "the next message" to them; it is the only message.

## What is not established

- Whether the error path cancels the HQ wait at all, or leaves it running
  invisibly. `lib/audio/hq-wait.ts` and `await-hq.ts` own the wait; the
  failure notices in `lib/audio/hq-failure-notices.ts` suggest failures are
  surfaced, but it is not established which errors stop a recording while
  leaving its HQ pass alive.
- Which error the boxholder hit. "There's an error" covers a mic-permission
  failure, a live-transcription socket drop, and a backend refusal, and they
  may not share a code path.
- Whether the typed text is destroyed or merely excluded — if it survives in
  the composer after the send, the loss is smaller than it appears, and the
  bug is that it silently moved to a different message.

Reproduce before designing: induce an error mid-recording, type, and watch
both what is sent and what remains in the composer.

## Why the fix is a decision

An errored recording could cancel its HQ pass outright, or the HQ result could
merge with text typed after the error rather than replacing it, or the send
could refuse to consume a snapshot the user has typed past. Each answers
"whose text wins" differently, and the same question decides what happens when
a recording succeeds and the user types during a slow HQ wait — the case the
current rule was written for. Do not fix the error case in a way that changes
the good case by accident.

Related: [sticky HQ preference](../features/2026-08-26-sticky-hq-transcription-preference.md)
(HQ state itself was reported broken on 2026-09-20),
[a failed recording start wipes the draft](2026-08-25-mic-misfire-wipes-the-composer-draft.md)
— closed as a harness artifact from an automated browser, but this report is
from the boxholder's own use and is a different mechanism: there the draft was
wiped at start, here it is dropped at send.

## Checked 2026-12-26

Not reproduced, and the web code has no path that gives the reported loss:

- A recording that ends on an error is sealed with no HQ request, so no HQ text can arrive for it (`useSegmentEnd` in `beebox/src/frontend/src/hooks/useRealtimeTranscription/hook.ts`). Its live text goes into the composer.
- A dictation stopped to edit does request HQ text (since 2026-12-06). That text replaces the live text only if the composer is unchanged. If the person typed, the typed text stays (`voice-edit.ts`, tested in `voice-edit.test.ts`).
- A send clears the composer before the HQ wait starts, and nothing writes to the composer after the wait. Text typed during the wait stays there for the next message.

One path could look like the report. At the maximum recording length the box sends the message by itself. A person who does not see that send can take it for an error, type more, and find that the typed text was not in the message. The typed text is then still in the composer.

What would settle it: the next occurrence, with its time, the device (web or iPhone app), the notice on screen, and whether the typed text was still in the message box. The iPhone app has its own voice code (`NativeComposerView.swift`), which this check did not trace fully.

## Found 2026-12-26: the iPhone app does this

The iPhone composer loses the text exactly as reported. When a recording ends,
by an error or by a stop, its words are in the message box and the person can
type more. Send then treated the whole box as dictated text and replaced
everything after the starting text with the HQ transcription. The typed words
were gone. A second path could also drop them: the last live words can arrive
after the recording ends, and they replaced the box's text.

Fixed in `ios-app/BeeBox/Views/NativeComposerView.swift`: if the person changed
the words after the recording ended, the message goes as it stands, and late live
words do not replace it. This is the web composer's rule. An added photo or file
does not count as a change.

The web composer keeps typed text. A test now covers typing during the HQ wait
after a send.

To check on a phone: dictate a sentence, stop the microphone, type a few words,
and send. The message must hold both.
