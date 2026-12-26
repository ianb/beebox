---
title: "A `<speech>` tag inside hidden text is shown and spoken, and one inside a callout shifts the playing highlight"
workstream: bug-burn-down
area: beebox
labels: [chat, speech]
filed-by: agent
discovered-by: agent
discovered-in: chat-persona workstream — cross-model review of the persona block plan and diff
resolution: implemented
---

**Closed (implemented, 2026-12-26):** A speech chunk inside hidden text now stays hidden and is not spoken, also while the reply streams. A chunk inside a callout is counted, so the highlight lands on the right chunk, and its raw tags no longer show. A whole callout inside hidden text is a separate bug: [2026-12-26-callout-inside-hidden-text-shows](../../bugs/2026-12-26-callout-inside-hidden-text-shows.md).

Two gaps in how the chat frontend places `<speech>` chunks in an assistant
reply. Both were found by reading the code and by a reviewer's headless render;
neither was seen in a real chat. The agent guidance already says `<speech>` and
`<callout>` are siblings, so both need a reply that breaks the guidance.

**Speech inside hidden text.** `{% redacted %}…{% /redacted %}` renders as
hidden until tapped. `splitSpeechParts`
(`beebox/src/frontend/src/lib/audio/speech-parsing/parse.ts`) cuts every
`<speech>` chunk out of the text before Markdown sees it. For

```
{% redacted %}<speech>42</speech>{% /redacted %}
```

the chunk renders on its own, visible, and `parseAllSpeechTags` queues it for
playback. `stripRedacted` in the same file covers the opposite nesting only
(hidden text inside a speech chunk).

**Speech inside a callout.** `AssistantTextGroup`
(`beebox/src/frontend/src/components/chat/ChatMessages/view.tsx`) advances the
speech index offset only over text parts (`countSpeech(part.text)`), and skips
callout parts. Playback numbers the chunks over the whole message. A
`<speech>` inside a callout body is therefore counted by playback and not by
the view, and the playing highlight lands one chunk late on everything after
it.

Possible remedies: do not split a speech chunk that lies inside a hidden span,
and skip it in `parseAllSpeechTags`; advance the view's offset by the speech
count of a callout body. The persona splitter (`beebox/src/shared/persona-tags.ts`)
already finds hidden spans and could share that code.

**2026-11-28 (retrospective 20261128-022101).** Two chat-persona sessions
asked for one tokenizer of reply markup instead of the separate scans
(speech, callout, persona, ack, the stream cut `chunkOnParagraphs`, strippers),
with `{% redacted %}` spans as a first-class region. A plan review found three
consumers a grep for `<speech` missed, and the hidden-text rule took three
review passes, by those sessions' accounts. One pass closes this bug only if it
skips speech inside a redacted span and numbers callout speech the same way
playback does; the sessions expected it to make a new tag one table entry. Evidence: `chat-persona/20261127T061456Z-plan-reviewed.md`,
`chat-persona/20261127T073535Z-review-adjudicated.md`.
