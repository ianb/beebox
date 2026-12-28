---
title: "bbx chat retranscribe prints garbled text in other scripts as a success"
workstream: box-feedback-bugs
area: beebox
labels: [transcription]
filed-by: agent
discovered-by: agent
discovered-in: "courseware box feedback — Garbled_Speech_Retranscription, 2026-11-09"
---

In a chat on a local box, several voice messages started with unrelated
multilingual or repeated text before intelligible English. The boxholder
asked the agent to recover one recording. `bbx chat retranscribe --message <id>`
exited 0 and printed only garbled words in Japanese script and Polish-looking
words, with no English. The realtime transcript in the same output was
better. The agent could not tell why, and did not retry.

## What the command shows

The footer names the service that ran and the language it detected, since
`247f545a7` (`retranscriptionFooter` in
`beebox/src/cli/commands/chat/audio-report.ts`). Before that it printed
`service: (box default)` and no language.

The command still exits 0 for text like this, and still posts it as a
correction of the message (`postAudioReviewReport`), with no check that the new
text is better.

## Open questions

- Should the command warn, or skip the correction report, when the new text
  is in a different language or script from the realtime transcript?
- Does the HQ request pass a language hint? A hint from the box or from the
  realtime transcript could prevent this decoding. Cause of the garbled
  output is not established; the audio was not examined.

Related: [show a retranscription in chat](../features/2026-08-12-show-retranscription-in-chat.md),
[retranscribe 503 retry signal](../features/2026-09-21-chat-retranscribe-503-no-retry-signal.md).

Boxholder, 2026-11-09: no large changes to retranscribe while the cause is
unknown. No automatic language hint: mixed-language speech is a real use, so
no hint is a valid default. A per-run option to set one (`--language`) may be
worth adding later.

**2026-12-26:** Checked against the code. The footer part is done. What remains
is the second paragraph of "What the command shows" and the open questions. The
cause of the garbled text is still not known, so the boxholder's limit on
changes still applies.

## Changed 2026-12-26

The command now prints a `warning:` line when the new text and the realtime transcript
are mostly in different scripts, for example Japanese and Latin letters. It tells the
agent not to take the new text as the correction without a check. It does not warn for
garbled text in the same script, such as Polish-looking words alone.

Still open: the cause. The command also still posts the new text to the chat as a
correction, with no check.

## Changed 2026-12-27

The command no longer posts the new text to the chat as a correction when it prints that
warning. The chat keeps the realtime words. Garbled text in the same script is still
posted. Still open: the cause.
