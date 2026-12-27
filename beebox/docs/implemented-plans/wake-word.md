---
title: "Wake word: start dictation by saying a phrase"
status: implemented
workstream: wake-word-frontend
issues: []
---
# Wake word: start dictation by saying a phrase

A person says a phrase and the page starts dictation, the same as a press of the
microphone button. It is an option of one browser on one device, off by default.
The plan also adds a second per-device setting, which stops the message box from
taking focus by itself.

**Issues addressed:** none. Searched the queue for "wake word", "wakeword",
"kiosk", "listen", "mic", "autofocus". Related, not resolved:
`issues/features/2026-12-23-record-how-people-use-voice.md` and
`issues/features/2026-08-29-listening-note-mode.md`.

## Design

### Situations

- When Diana has flour on her hands and sees the rice is finished, she wants to
  say so to the kitchen screen, so the list is right without touching anything.
- When James passes the screen, he wants to ask one thing and keep walking, so
  he does not stand and tap.
- When the family talks at dinner next to the screen, nobody wants the box to
  join in. A false wake must be obvious and must end on its own.
- When Diana opens the same box on her work laptop, she does not want an open
  microphone there because the kitchen has one.
- When nobody is near the kitchen screen, the on-screen keyboard must not open
  because the page focused its own message box.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Phrase heard | act: dictation starts | the composer, as after a mic press, with the recording-start sound | interrupts, because the person asked |
| Waiting for the phrase | show | one line above the composer: `Mic on. Say "hey potato".` | waits to be found, always visible |
| False wake, no words follow | end after 10 seconds | the composer returns to idle; the recording is discarded | none |
| Cannot listen | show the reason | the same line | waits to be found |
| Option off | nothing | one group of rows in Voice settings | none |

### Spirit

- **Serves:** *It should feel like a place.* A person speaks to the room.
- **Risks:** *You should be able to see the gears.* An open microphone that
  nobody notices breaks trust. The guard is the line above the composer, which
  is there whenever the page holds the microphone for this, and the browser's
  own indicator.

### Trust

The wake only starts dictation. Nothing is sent until the person says a send
command or presses Send, as today. Before the wake, no audio leaves the page.
After the wake, audio goes where dictation already sends it. The settings text
says both.

### When it goes wrong or does nothing

The line above the composer always says which case holds:

| Case | Line |
|---|---|
| Models loading | Wake word is loading… |
| Listening | Mic on. Say "hey potato". Audio stays on this device until then. |
| Permission refused | Wake word is off: this browser blocks the microphone. |
| The box speaks | Mic on. The wake word waits while the box speaks. |
| No microphone | Wake word is off: no microphone found. |
| Page needs one touch before audio may run | Mic on, but this browser needs a tap before the wake word works. |
| Files missing or runtime failed | Wake word is not working. |
| Scoring cannot keep up | Wake word is off: this device is too slow for it. |

A connected microphone is noticed (`devicechange`), and permission is retried
when the page becomes visible. "Not working" offers Try again. If a person
wants the phrase to fire less often, they pick another phrase or turn it off.
Sensitivity is not exposed: each phrase has one measured threshold.

### Walkthrough

1. On the kitchen screen Diana opens the voice chip, then Voice settings, and
   under "Wake word (this device)" picks Hey potato. The browser asks for the
   microphone. The line above the composer appears.
2. She says "hey potato, add rice to the list". The page hears the phrase,
   starts dictation and plays the recording-start sound. The words she said
   while the microphone changed hands are kept.
3. Her words appear in the message box. She says "send message".
4. The reply plays through the speaker. The page does not score audio while the
   box makes any sound: a reply, a replay, or a scheduled announcement.
5. The microphone line returns. To stop the feature she picks Off.

### What the agent is told

A message whose dictation the phrase opened carries the phrase:
`<speech wake-word="hey potato" ...>`. So does each later voice message until
the microphone closes, because one wake can lead to several. The agent's voice
guidance says what this means: a phrase opened the microphone, not a press, and
detection makes mistakes. If the words read like talk in the room and not like
something said to the box, the agent asks or leaves them alone. Otherwise it
treats the message as any other.

A false wake with no words sends no message. Each wake therefore also writes one
line to the box's client debug log: phrase, score, and how it ended (sent,
discarded, stopped). The agent can read it when a person asks why the screen
wakes by itself. The line holds no words that were heard.

Words that a person stops to edit are sent as a typed message, unmarked: the
person has read them.

### Message box focus

`?composerAutofocus=off` on a page address turns off self-focus for that
browser, and the browser remembers it. `=on` turns it back on. There is no
visible control. A focus that follows a person's action (Ctrl+L, the keyboard
button, adding a file) is unchanged.

## Smallest fix and budget

The smallest version runs the detector and calls `startVoice()`. It clips the
first words and listens to the box's own voice. Estimated changed lines: 1,050
source and tests, 80 authored docs beside this plan, 40 generated (lockfile).
No existing exported signature changes; three components gain one optional prop.

## Stated preferences this plan trades against

- Boxholder: *"add this as an option to the frontend. It should not load any
  extra stuff when it's turned off, and it should be turned off by default. The
  setting is per-device."*
- Boxholder, relayed by the launching session: *"it's a device setting, not a
  user setting too (the autofocus)"*, *"can be a more or less hidden setting,
  just notable to the agent"*.
- Boxholder: *"Ideally I'd like it marked somewhere that the session started
  from a wakeword. That could be helpful for the agent to understand when
  there's false positives."*
- Principle 8, one way to do each thing: two settings share one mechanism.
  `chat-mute.ts` and `live-engine.ts` keep their own storage; moving them is
  outside this work.
- Principle 4, never silent: every state in which the option is on and the page
  is not listening has a visible line.

## What already exists

- `lib/stored-flag.ts` reads and writes a "1"/"0" flag. It has no change
  events, so chat mute adds its own (`lib/audio/chat-mute.ts`). There is no
  shared per-device setting with values and subscriptions. Build one small one.
- `lib/audio/mic-capture/fake-mic.ts` `getMicStream()`: reuse.
- `lib/audio/mic-capture/pcm-processor.worklet.js`: 16 kHz s16le in 300 ms
  chunks. Reuse, with the chunk length as an option.
- `voice.startVoice` in `InteractiveChat/voice.ts` sends `START_DICTATION`,
  the event the microphone button sends. Reuse.
- `lib/heif/decoder/worker.ts`: the pattern for WebAssembly in a worker with a
  `?url` binary. Its comment states why no CSP change is needed: *"the server
  sets the Content-Security-Policy only on HTML documents"*. Reuse.

## Prior art (external)

- openWakeWord (Apache-2.0 code), adopted: the streaming steps in
  `openwakeword/utils.py`. https://github.com/dscripka/openWakeWord.
  ACKNOWLEDGEMENTS entry in the detector commit.
- `openwakeword-wasm-browser` 0.1.1, evaluated only. Two releases, both on
  2025-11-23. It loads its worklet from a `blob:` URL, runs inference on the
  main thread, and feeds the mel model 1280 samples of ±1.0 audio with no
  overlap, where the reference feeds 1760 samples at int16 scale. Not used.
- `onnxruntime-web` 1.31.1 (MIT, published 2026-10-26), adopted as a
  dependency. The `/wasm` entry needs one 14.8 MB binary (2.8 MB brotli).
- **Model licenses.** No file has clear permissive terms.

  | File | What its publisher says |
  |---|---|
  | `melspectrogram.onnx`, `embedding_model.onnx` | The openWakeWord README puts "all of the included pre-trained models" under CC BY-NC-SA 4.0. The embedding is a re-implementation of a Google model released under Apache-2.0. Six upstream issues (#313, #338, #346, #348, #357, #362) ask which applies; the maintainer has not answered. |
  | `ok_computer`, `hey_friday`, `hey_potato` | The collection's `LICENSES.md` lists all three as "Unclear: no per-model license statement" and says not to assume commercial rights. The usual training recipe uses features tagged CC BY-NC-SA. |

  The collection as a whole has an MIT license.

  **Decided 2026-12-26:** the boxholder accepted the files as they are. They are
  committed, with their terms in `engine/models/README.md`. The deferred issue
  `2026-12-26-review-wake-word-model-licenses` goes over them again and holds
  the alternatives, download on demand among them.

## Ontology

- **Wake phrase**: one of `hey_potato`, `ok_computer`, `hey_friday`. Identified
  by that id. It names a label, a model file and a threshold.
- **Device setting**: a named value kept in this browser's `localStorage`, from
  a closed list. Not a box setting and not an account setting.
- **Wake listener**: the part that holds the microphone and scores audio. Not
  the dictation recorder.
- **Wake**: one accepted detection. It carries the phrase and the pre-roll, and
  it travels with the start of dictation. Nothing else can claim it.
- **Pre-roll**: the audio from just before the end of the phrase to the first
  frame of dictation's own microphone.

## Tracks / scope

### Track 1: device settings and message box focus

- **What:** `lib/device-setting.ts` with `createDeviceSetting({ key, values,
  initial, urlParam? })`, returning `get`, `set` (false when storage refuses)
  and `subscribe`, plus a `useDeviceSetting` hook. The composer autofocus
  setting uses it at both self-focus sites.
- **Why:** the kiosk's on-screen keyboard opens with nobody there.
- **Direction:** the URL parameter is read once, in the entry script, before the
  router can drop it. Only the focus setting has a URL parameter. A link must
  not be able to open a microphone, so the wake phrase has none.
- **Vocabulary lock-ins:** `bbx:composer-autofocus`, `?composerAutofocus=on|off`.
- **Depends on:** the self-focus sites are `ComposerTextarea.tsx:54`
  (`autoFocus`) and `useTextareaFocus` in `actions.ts`, which has two paths: the
  `!isTranscribing` branch, and a delayed focus that runs again on each change of
  `isTranscribing` while the keyboard row is open. With the setting off, the
  delayed focus runs only when the row opens. Search:
  `git grep "focus()\|autoFocus" -- src/frontend/src/components/chat
  src/frontend/src/pages/ChatPage.tsx src/frontend/src/input`. The other hits
  follow a person's action.
- **First chunk:** the setting, both sites, tests, box doc entry.

### Track 2: detector

- **What:** `lib/audio/wake-word/detector.ts`, pure, with the three model runs
  passed in; `worker.ts`, which loads onnxruntime-web and the models.
- **Direction:** 80 ms steps of 1280 samples with 480 samples of overlap, int16
  scale, mel output `/10 + 2`, 76 mel frames per embedding, 16 embeddings per
  score. No score counts until 16 real embeddings have arrived after a reset.
  One thread, so no cross-origin isolation headers.
- **Depends on:** this arithmetic matches the reference. Evidence: the same 12
  clips through openWakeWord 0.6.0 and through this pipeline gave scores within
  0.011 of each other.
- **First chunk:** detector with its test.

### Track 3: listener, pre-roll and page

- **What:** a component loaded with `React.lazy` only when the setting is not
  `off`. It holds the microphone, feeds the worker, shows the line, and on a
  detection starts dictation with the wake (phrase and pre-roll).
- **Direction:**
  - It listens only while the page is visible, no dictation is active, and the
    box makes no sound. Sound is read at the shared speech client, because
    scheduled announcements call it directly (`ws.ts`, `tts.speak(...)`) and the
    composer never knows. When sound starts, queued audio and scores in flight
    are discarded. Listening resumes 0.5 s after it ends, with a detector reset.
  - One Web Lock, `bbx-mic`, orders all tabs. The listener holds it exclusively.
    Dictation takes it shared and does not wait for it. The existing
    `BroadcastChannel` claim makes a listener in another tab let go. The
    listener gets it back when no tab dictates. It never evicts a dictation.
  - A wake is an argument of the start: `START_DICTATION` carries
    `{ phrase, preroll }`, and the actor records the pre-roll ahead of its first
    frame. A start by a press carries none, so it cannot pick up an old wake.
  - Two captures overlap: dictation's first frame already holds 300 ms. The
    pre-roll drops its last 300 ms at that moment. The join is accurate to one
    80 ms chunk. It is tested with recorded speech.
  - The line above the composer is shown from the moment a track is owned until
    it is stopped, whatever the state. A stream granted after Off, hide or
    timeout is stopped at once. `MicCapture.start()` has this defect today: a
    grant that arrives after `stopCapture()` is kept open and nobody stops it.
    It is fixed in its own commit.
  - A wake-started first segment with no words for 10 seconds ends. Words of the
    phrase itself at the start of the text do not count. With live text working
    it is canceled, which discards the recording. With live text down it is
    stopped, which keeps the recording. After any other word, the ordinary
    5-minute close applies.
  - When more than 2 s of audio waits to be scored three times in a minute, the
    listener stops and says the device is too slow.
- **Thresholds and pre-roll start:** `hey_friday` 0.5, `ok_computer` 0.7,
  `hey_potato` 0.95. The scores of the three phrases have different ranges, so
  one shared threshold does not work. Detection came between 0.26 s before and
  0.30 s after the end of the phrase, so the pre-roll starts 0.35 s before the
  detection. The end of the phrase can then appear in the text.
- **Vocabulary lock-ins:** `bbx:wake-word`.
- **Depends on:** the actor passes each frame through one `onPcm`
  (`transcription-actor.ts`), and `ReplayRing` starts its gap at frame 0, so
  frames recorded before the socket opens reach the live service. Chrome's
  on-device engine reads a track, not frames: there the pre-roll reaches only
  the recording and its final transcript.
- **First chunk:** the listener with status line, then the pre-roll.

### Track 4: settings rows, model files, docs

- **What:** rows in Voice settings: Off and the three phrases. Hidden in the
  iOS shell, where the app owns the microphone. The model files are
  committed beside the worker, which bundles them as hashed assets. (First tried under
  `public/`: the dev router's and the hub's sign-in walls answer 401 for any
  public directory they do not list.)
- **Direction:** `.onnx` and `.wasm` join `STATIC_FILE_PATH`
  (`webapp/static-file-path.ts`), so a missing file is a 404 and not the index
  page.
- **Depends on:** the native shell keeps the web's settings menus
  (`InteractiveChat/view.tsx`: *"Native input replaces only the composer;
  landmark and settings menus remain web-owned"*), so the rows need the check.

### Track 5: mark wake-started messages

- **What:** `wakeWord?: string` on the voice `Emission`, written by
  `chat-assemble.ts` as `wake-word="<label>"` on `<speech>`. One paragraph in
  the voice guidance of `core/chat/session/prompts.ts`. One debug log line per
  wake, submitted directly, because console info is forwarded only while the
  debug panel is open (`docs/client-debug-log.md`).
- **Direction:** the phrase belongs to the turn in the composer machine.
  `START_DICTATION` sets it, or clears it when the start was a press. The end of
  the turn clears it. The microphone's automatic restart after a send stays in
  the same turn, so the mark lasts until the person or the box ends dictation.
  Each segment copies the phrase when it starts. `prepareVoiceSubmitEmission`
  builds a new emission for the final transcript and must copy the field, and
  the saved-send schema in `pending-sends.ts` must hold it.
- **Vocabulary lock-ins:** the `wake-word` attribute.
- **First chunk:** the field through assembly, with tests.

## Could this be simpler?

Without the pre-roll, "hey potato, add rice" loses its first words, which fails
the first situation. Without the lock, two windows both wake. Without the
10-second end, a false wake streams the room to the transcription service for
five minutes (`NO_LIVE_TEXT_TIMEOUT_MS`). A voice-activity gate was
dropped: it is a fourth model of 1.8 MB, and it would have removed only 2 of 12
false wakes of "hey potato" in the meeting recordings.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Permission refused, or no microphone | yes (state function) | line, retry on `devicechange` or visible | clear |
| Model file missing (a server may answer with the index page) | browser check | worker reports the failure | clear |
| Audio context stays suspended without a touch | browser check | "needs a tap" line | clear |
| Dictation fails to start after a wake | yes (the wake ends with its start) | dictation's own error banner; the listener resumes | clear |
| Microphone unplugged while listening | yes (state function) | line, then resume when it returns | clear |
| Device too slow: steps queue up | yes | queue dropped, detector reset; repeated, the listener stops with a line | clear |
| False wake during conversation | no, measured | sound, red mic button, text on screen, nothing sent without a command | clear |

Accepted risk: during a false wake, a spoken "send message" in the room would
send what was heard. That is how dictation behaves today, but here nobody chose
to open the microphone. The mark tells the agent. The boxholder is told of this
in the report and can ask for a stricter rule.

## Agent-flow / user-flow edge cases

- Stored state that never clears: the phrase stays until the person picks Off.
  An unknown stored value reads as off. ADDRESSED.
- Two tabs or windows: one lock holder. When it closes, the next visible one
  takes over. A dictation in any tab silences every listener. ADDRESSED.
- The way out: Off unmounts the component, which stops the worker and releases
  the microphone and the lock. ADDRESSED.
- Stale refs, card migration: no cards change. The mark is written by the page,
  never by the agent. Older messages have no mark and read as before.

## NOT in scope

- Waking while the box speaks. It would let a person interrupt by voice, but
  the box's own voice must not wake it, and that depends on the echo
  cancellation of a speaker and microphone the kiosk does not have yet.
- Sending automatically after silence. Dictation has no such behavior today.
- Training our own phrase model. It is the likely answer to both the license
  and the quality problem, and it is its own piece of work.
- The iOS app.
- Moving chat mute and live engine onto the new setting mechanism.

## Open design questions

- CPU on the Pi, measured 2026-12-26 with the built worker in the kiosk's own
  Chromium, headless, on generated noise. One step takes 37 ms (99% under 55 ms)
  of every 80 ms, against 2.7 ms on an M2 Pro. All of that Chromium used half of
  one of four cores, and the temperature rose from 52 to 55.5 °C with no
  throttling. Loading took 2.8 s from local disk. It keeps up. Microphone
  capture was not in the test. It is over the quarter of a core set here as the
  point to skip the embedding while the room is quiet; that is not built, and
  waits for a kiosk with a microphone.

## Knowledge audits

Two new facts for the box agent, each with an audit entry: the
`composerAutofocus` parameter (box doc entry), and what `wake-word` on a voice
message means (voice guidance), tested with a message that reads like room talk
and one that is a plain request.

## What will hold this after it ships

Unit tests of pure parts: the device setting, the detector's windows with fake
models, the pre-roll, and the function that maps conditions to a state. The
browser pieces are checked once by hand with recorded audio through Chromium's
fake microphone. No new test tier.

## Implementation order

1. Device setting and message box focus.
2. Detector and worker, with the dependency and the acknowledgement.
3. Listener, status line, settings rows, model files.
4. Pre-roll and the 10-second end.
5. The mark on messages, the debug log line and the agent guidance.
6. Measurements and the exhibit.

## Diff review (codex gpt-6.3-astra)

Ten findings; nine fixed: a canceled or failed start ends the voice turn; no
listening behind Capture, in a call or without an agent; speech in another tab
(shared lock `bbx-speaking`); a stopped speech item no longer reports silence
for the next one; the no-words limit survives holds and microphone loss; two
microphone and lock leaks; no listening without Web Locks; the line tells when
the box speaks. Accepted: Chrome's on-device recognizer does not hear the
pre-roll, so one short word said in it and nothing after is discarded.

A second round on the fixes found four more, all fixed: a permission question
after the option was turned off; speech that begins while a wake is checked; a
parked send that took the microphone back from another tab; the speaking lock
held with the option off. Accepted: after a hold the no-words limit can run up
to ten more seconds; on a device that scores more than half a second late,
speech in another tab can still wake it.

## Rollout shape

No data changes. The model files ship with the build. Not yet tried with a
real person, room or Pi microphone: tests used synthetic voices, a simulated
browser microphone and a stand-in for live transcription. Merge waited for the
boxholder's finish ask.
