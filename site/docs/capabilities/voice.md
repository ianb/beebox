---
description: "Dictate by voice with spoken start, stop, and send controls, and hear the agent's replies spoken back in a chosen voice and pace."
---
# Voice

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent (Claude Code or Codex) that operates the
box. Voice is a first-class way in and out of the box, on both desktop and
phone, not a bolt-on to typing.

**What it does for you**

- Dictate a chat message with spoken controls: say "send message," "erase
  message," or "microphone off" instead of reaching for the screen. "Send
  checkpoint" (or "checkpoint message") sends what you have so far and tells the agent the message is
  partial, so it does not answer yet and the next message continues it.
- In the browser, stopping dictation keeps what you said. The stop button, Esc,
  or "microphone off" leaves the words in the message box to edit, and the
  better transcript replaces them when it arrives unless you have changed them.
  Only the ✕ button or "cancel message" discards the recording. Enter sends
  while you are recording. This is new (6 December 2026).
- Keeps dictating through a brief network drop or the microphone getting
  grabbed by something else, instead of losing what you said.
- Closes the browser's microphone on its own after five minutes with no new
  spoken words, keeps the text, and shows a notice saying why, so a forgotten
  recorder does not stay open.
- Every dictated message gets a second, higher-quality transcription from the
  box when a transcription key is available; there is no setting for it. The
  live text on screen is sent only when that pass cannot run or fails, and it is
  marked as live text so the agent knows. If live transcription drops partway
  through, the live text shows […] where words are missing until the
  better transcript fills them in. By default that transcript comes from
  OpenAI's GPT Transcribe, and the voice settings menu offers other services.
- In desktop Chrome, makes the live text in the browser by default when Chrome
  already has its speech download, so that live text needs no key and no
  provider hears the live audio (the recording still goes to the box for the
  final transcript). If Chrome lacks the download, the box offers it once, after
  a dictation (about 220 MB). Voice settings → While you speak shows which is in
  use and lets you pick the box's streaming service instead, a choice kept per
  device. It does not apply to Safari or a phone. If the on-device recognizer
  stops responding, the microphone closes and your words stay in the message
  box. The project has not yet checked it with a real voice on a real
  microphone.
- When you think aloud or dictate at length, the box stays quiet and files
  what you said rather than chatting back. It answers a question you slip in,
  and it talks a decision through with you. There is no mode to turn on.
- A voice memo recorded on the phone becomes an audio card with a transcript
  and a short summary once transcription finishes.
- A capture session groups a burst of photos and spoken remarks from one
  sitting into a single readable timeline.
- The agent's replies can be spoken aloud, and the agent chooses the voice,
  pacing, and emphasis for each spoken reply, not just one fixed narrator.
  Muting the chat stops spoken replies and announcements you did not ask for;
  replaying a reply still plays it.
- Short sounds (earcons) mark recording start, stop, failure, and send, so
  you know the state of the microphone without looking.
- Siri and Shortcuts can save a short thought or start a voice note without
  opening the app ([phone-capture.md](phone-capture.md)).
- On the phone, speech recognition runs on the device itself. On iOS 26 the
  high-quality pass over the recording can run there too, so the recording is
  not sent to the box for transcription (it still goes to the box when you ask
  for speakers to be told apart).
- You can ask who said what in a recording. The agent can label the speakers
  with a Mistral, OpenAI, or OpenRouter key. Speakers are numbered in the
  order they first speak. A recording sent to the Mistral service (Voxtral) comes back as
  one transcript for up to an hour. Microsoft's transcription model, reached
  through OpenRouter, is sent a long recording in 30-minute pieces, and
  OpenAI's models in five-minute pieces; the same person can be named
  differently from one piece to the next. A recording with only one speaker comes back as
  plain text, without a "Speaker 1" label on every line.
- In a web browser, you can start dictating by saying a phrase ("ok computer",
  "hey friday", or "hey potato") instead of pressing the microphone. It is off
  until you pick a phrase in the voice settings, separately on each device. The
  phrase is detected on the device, and no audio leaves it before then. It works
  only while a chat page is open, not while the box is speaking, and not in the
  iPhone app. It sometimes misses the phrase, especially across a room, and
  sometimes hears it in other talk; with no words for ten seconds after it, the
  microphone closes and nothing is sent. This is new (26 December 2026). The
  model files behind it are third-party and not covered by the project's license
  ([status and maturity](../11-status-and-maturity.md)).
- Your exact spoken words are kept as a quote when the agent turns them into
  a card or note, not smoothed into the agent's own phrasing. See
  [provenance.md](provenance.md).

**What it needs**

A transcription vendor key for accurate, high-quality transcription: OpenAI,
Mistral, Deepgram, or OpenRouter. The default transcript made after
you finish needs an OpenAI or OpenRouter key; with only another vendor's key,
choose a matching service in the voice settings menu, or browser messages go
out with the rough live text. An OpenRouter key also reaches Microsoft's model,
which has no other route. With an OpenRouter key, recordings for GPT
Transcribe and Whisper pass through OpenRouter, even if the box has an OpenAI key
too; OpenAI's speaker-labeling model still needs the OpenAI key. A microphone, in the browser or on the phone. The
iPhone app for on-device speech recognition. A text-to-speech provider for
spoken replies: OpenAI, or Gemini with an OpenRouter key. On desktop browsers a spoken reply starts
playing as its first part arrives rather than after the whole clip is made. See
[../install/index.md](../install/index.md).

**How it works, briefly**

Recording happens in the browser or the iPhone app. The recording is
transcribed by the vendor key you've configured, or on-device on the phone,
and the transcript becomes a chat message or a card. A spoken reply comes
from a delivery instruction the agent writes into its response, naming the
voice and how to say it; the box turns that into audio.

**Limits**

Per-message voice overrides only apply in chat, not in background jobs or
procedures. The documentation does not describe offline (no-network) voice
support.

**Go deeper**

[chat.md](chat.md), [phone-capture.md](phone-capture.md),
[provenance.md](provenance.md),
[../reference/chat-voice.md](../reference/chat-voice.md),
[../reference/dictation.md](../reference/dictation.md),
[../reference/cards/audio.md](../reference/cards/audio.md),
[../reference/cards/capture-session.md](../reference/cards/capture-session.md)
