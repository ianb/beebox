# Composer

The chat input bar: its coordination machine and a map of its rendered states.

## What it is

The composer is the chat input surface: the `composerMachine` coordination
overlay that backs it, and a map of its rendered UI across state combinations
(what each button shows, how you reach the state, and where you can go from
it). The unbuilt child-actor design is separate in
[`plans/composer-child-actors.md`](../plans/composer-child-actors.md).

The composer is the bottom button bar (+ inline textarea on desktop, + a
drop-up textarea row on mobile) plus the mute button in the header, which changes with the same state. Screenshots are tight
viewport crops: desktop at 1100×380 (header + bar), mobile at 390-wide (bar /
typing row).

## How it works

### Ownership

`src/frontend/src/machines/composerMachine.ts` is a parallel XState machine
with three regions:

- `voice`: `idle | speaking | pausedForSpeech`
- `hq`: `idle | inFlight`
- `keyboard`: `closed | open.{unlocked,locked}`

The machine is a coordination overlay. It does not own microphone or playback
device lifecycles. `realtimeTranscriptionMachine` owns microphone states and
`speechPlaybackMachine` owns playback. `InteractiveChat/voice.ts` mirrors
device facts into the composer and executes the device commands it emits.

### Voice coordination

`recording` and `transcriptNonEmpty` are mirrored context flags. A queued speech
segment follows these rules:

| Current condition | Result |
|---|---|
| muted (in any voice state) | mark the segment played without playback |
| transcript has text | mark the segment played without playback |
| microphone is open | hold the mic, play speech, enter `pausedForSpeech` |
| otherwise | play speech and enter `speaking` |

When ordinary playback finishes, the machine returns to `idle` and restarts the
mic if `turnTaking` is set. When playback finishes or is stopped in
`pausedForSpeech`, it returns to `idle` and releases the hold. Starting dictation
while speech plays stops speech first.

A held mic records silence in place of what it hears. The segment stays open, so
its text and its one recording continue, and the HQ pass covers the words from
before the speech. A manual Replay (`SPEECH_EXTERNAL`) holds the mic even when
the transcript has text; queued speech never plays over text.

The rendered `voicePaused` flag is
`composerSnapshot.matches({ voice: "pausedForSpeech" })`. Recording appearance
and `isTranscribing` still come from the transcription machine.

### HQ coordination

The `hq` region tracks zero or more pending HQ transcription requests. The
first `START_HQ` enters `inFlight`; later requests append to `pendingHq`.
`HQ_STATUS` updates one row, `HQ_SEND_LIVE` emits the fallback send command,
and `HQ_DONE` removes one row. The region returns to `idle` after the last
pending request completes.

HQ request work stays in `InteractiveChat/voice-keyword-send.ts`; the machine
owns visible coordination state and emitted commands.

Every voice send with a recording requests the HQ pass (`docs/implemented-plans/hq-always.md`);
there is no setting. The box decides availability: with no usable HQ key the
job fails at once and the live text is sent, marked `<speech stt="live">`. A
box pass costs about $0.0045 per dictated minute on `gpt-transcribe`, the
default (billed through OpenRouter, 2026-12-23), and $0.006 on `whisper`.

When live text goes down mid-recording, the live transcript shows `[…]` where
words are missing (`docs/implemented-plans/live-gap-marker.md`). A reconnect that replays
the whole outage removes it once new live text arrives; a longer outage keeps
it. If the live text is what gets sent, the marker goes to the agent as
`<unsure>[…]</unsure>`. Spoken commands never match across it.

### Mobile keyboard coordination

The machine defines this region:

```text
keyboard (initial: closed)
  closed: OPEN_KEYBOARD → open.unlocked
  open:
    CLOSE_KEYBOARD → closed
    unlocked: TOGGLE_LOCK → locked; MESSAGE_SENT → closed
    locked: TOGGLE_LOCK → unlocked; MESSAGE_SENT stays open
```

The current React view still owns `typingMode` and `typingLocked` and renders
the mobile typing row when `typingMode || isTranscribing`. The keyboard region
therefore records the intended transitions and has test coverage, but the
view has not yet been wired to read it.

### Tests

`src/frontend/test/machines/composerMachine.composer-machine.test.ts` covers
voice, HQ, and keyboard transitions. The React wiring lives in
`src/frontend/src/components/chat/everywhere/InteractiveChat/voice.ts`, and the
remaining component-owned keyboard state lives in `InteractiveChat/shell.tsx`
and `InteractiveChat-layout/view/ChatComposerSection.tsx`.

## States

### State dimensions

The composer's appearance is a function of these, most read straight off the
machines that own them:

| Dimension | Values | Owner |
|---|---|---|
| voice coordination | `idle` / `speaking` / `pausedForSpeech` | `composerMachine` |
| transcription | `idle` / `connecting` / `recording` / `reconnecting` / `finalizing` | `realtimeTranscriptionMachine` (→ `isTranscribing`) |
| TTS playback | playing / not | `speechPlaybackMachine` (→ `speechPlaying`) |
| agent turn | streaming / not | `chatMachine` (→ `isStreaming`) |
| HQ pass | in flight / not | `composerMachine.hq` (→ voice chip sub-label) |
| muted | on / off | `lib/audio/chat-mute.ts`, one value per page (→ voice chip, composer guard, schedule announcements) |
| typed input | empty / non-empty | component state (→ Send enabled) |
| mobile keyboard | closed / open.unlocked / open.locked | `typingMode` / `typingLocked` |
| device | desktop (≥`sm`) / mobile (<`sm`) | viewport |

### The two state-dependent controls

**Mic / voice toggle** — a strict priority cascade:

| Condition | Icon | Title |
|---|---|---|
| `voicePaused` (`voice === pausedForSpeech`) | pulsing mic + pause badge | "Resume recording (stops speech)" |
| `isTranscribing` | red stop square | "Stop recording" |
| else | plain mic | "Voice input" |

**Stop buttons** (can show together, left of the mic): `speechPlaying` → "Stop
speaking" (**speaker-x** — audio semantics, rhymes with the header mute icon);
`isStreaming` → "Stop agent" (**stop-in-circle**). Deliberately different
glyphs: they used to be identical, so when one showed alone you couldn't tell
which action you were about to take.

### Named states, desktop

#### Idle, empty

The resting state. `+` (Add menu), the textarea placeholder "Type or paste an
image…", a **disabled** Send (faint up-arrow), and the plain **mic** ("Voice
input"). Header: speaker (unmuted).

![desktop idle](composer/desktop-idle.png)

→ **Typing** (type text) · **Recording** (tap mic) · toggle
**muted** from the header/debug menu.

#### Typing (Send enabled)

Any non-empty input flips Send to the solid accent up-arrow; the mic is
unchanged (you can still dictate instead). Enter sends; Shift+Enter / Ctrl+J
newline.

![desktop typing](composer/desktop-typing.png)

→ **Idle** (clear / send) · send fires `MESSAGE_SENT` (ends any voice turn).

#### Muted

The header speaker becomes the muted icon (speaker-×, pressed). Queued TTS is
never played (`markPlayed`), and a schedule's spoken announcement is skipped.
Replay still plays: mute stops only speech the person did not ask for.
Muting stops speech already playing or queued, so the "Stop speaking" button
and the speaking/paused states can't occur while muted. The voice chip and the
composer machine read the same mute value, and a toggle in another tab reaches
both.

![desktop muted](composer/desktop-muted.png)

### Named states, mobile

#### Idle, empty

Below `sm`, the textarea is hidden; the bar is icon-only: `+`, a spacer, the
**keyboard** button, and the **mic**. (Stop-speaking / Stop-agent appear
between the spacer and keyboard when active.)

![mobile idle](composer/mobile-idle.png)

→ **Keyboard** (tap ⌨ → typing row) · **Recording** (tap mic).

#### Keyboard open (typing)

The keyboard button opens a drop-up textarea row with its own Send, plus a
**lock** and **close** affordance above it (the button bar is hidden). Unlocked,
the row closes after send; locked (`typingLocked`), it stays open.

![mobile typing](composer/mobile-typing.png)

Locked, the lock button fills in (primary background) so the state reads at a
glance — the open-vs-closed padlock outline alone was illegible at that size:

![mobile typing locked](composer/mobile-typing-locked.png)

→ **lock** keeps it open across sends · **close** returns to the icon bar.

### Voice states, desktop

These are the states the machine work was really about. They normally need a
live mic / TTS, so the shots below are from the dev gallery
(`/dev/composer-states`, dev-only) which renders the real presentational
composer with fabricated props. Behavior is documented from the code.

#### Recording (`isTranscribing`)

Mic button becomes a **red stop square** ("Stop recording"). The textarea goes
read-only showing the live transcript, with Discard (✕) / Edit (✎) / Send
controls. All mic status lives in the `MicStatus` floating above the voice
button: live volume bars (flat = no audio reaching the recorder, e.g. wrong
mic selected) over a rotating voice-keyword hint, filtered to actions valid
for the current text — only `"mic off"` until words arrive. Off the phone
layout, "Enter sends · Esc stops" rotates in second, and also alternates with
"spoken commands unavailable" while live text is paused. In `reconnecting`
(network or mic recovery in flight) the bars turn amber and a "recovering…"
chip replaces the hint: moving amber bars = network blip (mic still hears
you), flat amber bars = the mic itself is gone.

![desktop recording](composer/desktop-recording.png)

Before any words arrive the placeholder reads "Listening…" and Send is
disabled — there's nothing to commit yet (pressing it used to silently cancel
the dictation):

![desktop recording listening](composer/desktop-recording-empty.png)

Keys while recording (`shortcuts.ts`): **Enter** sends and keeps the mic on,
from the composer, the mic button, or the page. **Esc** stops, unless a menu or
dialog is open, in which case it only closes that.

Stopping never drops what was said. The stop square, Edit, Esc and the spoken
"microphone off" all stop to edit (`voice-edit.ts`): the live text goes into
the composer, and the recording is sealed with an HQ request, as a send's is.
The HQ text replaces the live text if you have not changed it yet; with live
text paused (no live text) it fills the composer when it arrives. The
placeholder reads "Transcribing recording…" and a status line shows above the
mic while it waits. Only ✕ (and the spoken "cancel message") discards.

→ **Discard/Edit/stop/Esc** (`STOP_DICTATION`) · **keyword send** (`KEYWORD_SEND` → commit
→ keep recording) · speech queued while recording → **pausedForSpeech**.

#### Paused for speech (`voicePaused`)

Mic button is a **pulsing mic with a pause badge** ("Resume recording (stops
speech)") — the mic is the action (tap to get it back), the badge is the state —
and the **Stop speaking** speaker-x shows. Reached when the agent speaks while
you were recording — the mic is held (it records silence) and TTS plays. The
transcript and its Discard/Edit/Send controls stay.

![desktop paused](composer/desktop-paused.png)

→ **playback ends** → release the hold (`resumeMic`) · **Resume** tap / **Stop
speaking** → release the hold · **the mic closes under the hold**
(`STOP_DICTATION`, on-device live text gave up) → end the turn, release the
hold, and let the speech finish in `speaking`. This state replaced the old `voicePaused` boolean; it
should *not* flicker between the agent's sentences.

#### Speaking, not paused (`speaking`)

**Stop speaking** shows; the mic stays the plain mic (it wasn't
recording). Reached when the agent speaks and you weren't mid-utterance (a
replay-while-idle, or a spoken reply to a typed message).

![desktop speaking](composer/desktop-speaking.png)

→ **playback ends** → idle (or reopen mic if a voice turn is active) · **Stop
speaking** → idle.

#### Agent streaming (`isStreaming`)

A **Stop agent** danger-circle (independent of the mic), shown while the agent
replies:

![desktop streaming](composer/desktop-streaming.png)

It overlays the voice states too — here alongside Stop-speaking during
mid-stream speech (speaker-x + stop circle, one per concern):

![desktop speaking + streaming](composer/desktop-speaking-streaming.png)

#### HQ in flight (`hq === inFlight`)

The voice chip gains a `transcribing…` sub-label while the HQ round-trip runs
after a voice send; the mic has usually already reopened.

### Voice states, mobile

The mobile bar is icon-only; transcription shows the drop-up row beneath it, and
the Stop-speaking / Stop-agent circles slot in between the spacer and the
keyboard button.

Recording — red stop-square mic + the drop-up transcript row:

![mobile recording](composer/mobile-recording.png)

Paused for speech — Stop-speaking speaker-x + pulsing mic with pause badge:

![mobile paused](composer/mobile-paused.png)

Speaking — Stop-speaking speaker-x + plain mic:

![mobile speaking](composer/mobile-speaking.png)

### Realizable combinations

`R` = recording, `Sp` = speaking, `Pa` = pausedForSpeech, `St` = streaming,
`M` = muted, `T` = typed text present.

| voice | mic+transcription | TTS | stream | shows |
|---|---|---|---|---|
| idle | idle | — | — | mic; Send (T→enabled) |
| idle | idle | — | St | mic; **Stop agent** |
| idle | recording | — | — | **stop-square**; Discard/Edit/Send |
| idle | recording | — | St | stop-square + **Stop agent** (post-voice-send, agent replying) |
| speaking | idle | playing | — | mic; **Stop speaking** |
| speaking | idle | playing | St | mic; **Stop speaking** + **Stop agent** (mid-stream speech) |
| pausedForSpeech | recording (held) | playing | — | **mic + pause badge**; **Stop speaking**; Discard/Edit/Send |
| pausedForSpeech | recording (held) | playing | St | mic + pause badge; Stop speaking + Stop agent |

× muted (mute icon; forces TTS off) overlays the rows above, except where excluded below.

### Impossible combinations

- **recording + speaking** — speech that starts with the mic open holds the mic
  and enters `pausedForSpeech`, and entering recording from `speaking` stops
  playback first. The mic only records alongside speech while held, and a held
  mic records silence.
- **muted + (speaking | pausedForSpeech)** — muted makes every queued segment
  `markPlayed` (never played), so no TTS state is entered, and muting in-flight
  speech sends `STOP_SPEECH`.
- **pausedForSpeech + not playing** — `pausedForSpeech` is only held while
  playback runs; it resumes the mic the instant playback ends. (The old
  `voicePaused && speechPlaying` AND existed to paper over a brief window where
  this *could* desync — gone now.)
- **voice `speaking`/`pausedForSpeech` without `speechPlaying`** — same: those
  states exist only to coordinate active playback.
- **typed-input-enabled Send while recording** — during transcription the
  textarea is read-only and shows the transcript, not editable input; Send for
  typed text is replaced by the Discard/Edit/Send transcription controls.
- **mobile inline textarea while idle** — below `sm` the textarea only mounts in
  `typingMode` or while transcribing; otherwise the bar is icon-only.

## Self-focus

The message box takes focus when it mounts and when dictation ends, and the
phone row's box when it opens. `composerAutofocus` (`lib/device-settings.ts`), a
setting of one browser, turns the first two off for screens where each focus
opens an on-screen keyboard. A page address sets it; the box agent reads how in
[device settings](../box/device-settings.md).

A page that opens on a full-screen card gives the keyboard to the card instead
(`workspace/card-keyboard.ts`). A draft, dictation, or a person already in
another field keeps it. A card the agent opens moves no focus.

## Wake word

An option of one browser (`wakeWord` in `lib/device-settings.ts`), off by
default, that starts dictation when a phrase is heard. `WakeWord/view.tsx` reads
the setting and loads the rest only when it is on: the status line, a module
worker with onnxruntime-web, and the model files. `lib/audio/wake-word/` holds
the detector and the `WakeListener` that owns the microphone and the worker.

- **Microphone.** The listener and dictation share the Web Lock `bbx-mic`:
  dictation holds it shared and never waits; the listener needs it exclusively,
  so one tab listens and it stops wherever dictation runs.
- **First words.** The listener keeps recording until dictation's first frame.
  That start takes the audio since just before the phrase ended, so nothing said
  during the change is lost.
- **The box's own voice.** The listener ignores audio while the speech client
  plays, and for a moment after. While the option is on, speech in another tab
  holds the shared Web Lock `bbx-speaking`; a wake heard while any tab holds it is dropped.
- **When it does not listen.** While Capture covers the chat, during a call, and
  with no agent connected: dictation would start where nobody sees it.
- **No words.** A segment a wake started closes after 10 seconds without words
  other than the phrase. It is discarded if live text was up, and transcribed
  if it was not. Known gap: Chrome's on-device recognizer does not hear the
  audio from the change, so a single short word said there and nothing after it
  is discarded.
- **The mark.** The phrase stays with the voice turn and is written on the
  message as `<speech wake-word="…">`.

The model files are third-party and not under Bee Box's license; two are for
non-commercial use only. Sources and terms:
`src/frontend/src/lib/audio/wake-word/engine/models/README.md`.

## Regenerating the screenshots

The idle / typing / muted shots come from a live chat session; the
voice states come from the dev gallery at **`/dev/composer-states`** (dev-only,
omitted from production builds — see `router.tsx` and
`pages/dev/components/ComposerStatesHarness.tsx`). The gallery renders the real
presentational composer with fabricated props, so it stays prop-typed against
the components and breaks the typecheck if their contracts drift.

The gallery doesn't hand-pick states — it declares the axes (button bar:
primary mode × muted × streaming; mobile keyboard: lock × input;
plus the recording-before-words card), takes the cross-product, filters the
impossible combos (listing them with reasons), and renders all **21**
realizable ones. Each card is keyed by its active axes
(`idle`, `idle-streaming`, `recording-muted`, `recording-empty`,
`typing-keyboard-locked`, …); isolate one with `?state=<key>` for a clean
capture. To re-shoot, point `bin/browse` at
`/dev/composer-states?state=<key>` and `screenshot`. The named-state shots above
are the readable subset; the gallery is the exhaustive grid.
