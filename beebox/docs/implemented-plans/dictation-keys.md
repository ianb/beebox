---
title: "Dictation keys: Enter, Esc, and stop that keeps the recording"
status: implemented
workstream: dictation-keys
issues: []
---
# Dictation keys: Enter, Esc, and stop that keeps the recording

The web composer's dictation keys do not do what the boxholder expects, and
stopping a dictation can throw away its recording. This plan makes Enter send
from the mic button, makes every stop (mic button, Edit, Esc) keep the
recording and its HQ transcript, keeps Esc away from dictation while it closes
an overlay, and shows the keys while recording.

**Issues addressed:** none. Searched `issues/` for "escape", "esc key", "stop
recording", "edit before sending", "mic button", "keyboard shortcut" crossed
with dictat/mic/voice/transcri: no open item covers this. Related, not
addressed: `issues/bugs/2026-09-20-ios-composer-has-no-keyword-hints.md` (iOS).

## Design

The boxholder (2026-12-06): "I thought Enter submitted the audio text, but it
seemed to... do something else. In general I can't tell what the keyboard
shortcuts for speech are, or they don't work as I expect." And: "stopping
recording like that is bad. I was using diarized transcription, and that just
plain broke it. The keyboard focus issue was bad." Decided with the boxholder
in the handoff: Esc stops and keeps what was said; discarding stays an explicit
control; Esc that closes an overlay does not touch dictation.

### Situations

- When I click the mic to start and then press Enter, I want the spoken words
  sent, so I can keep talking without reaching for the mouse.
- When I stop a long diarized dictation to fix a name, I want the HQ
  (speaker-labeled) text in the composer, so I can edit and send it.
- When I press Esc to close the session menu while dictating, I want only the
  menu to close, so my dictation keeps going.
- When I press Esc during a dictation, I want it to stop and keep my words.
- When I really want to throw a dictation away, I click the discard (×)
  control. Esc never does this.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Recording on desktop | Show "Enter sends · Esc stops" | Mic status cluster above the mic | Background |
| Stopped, HQ pending | Show "Transcribing recording…" with the HQ status line | Same cluster position | Background |
| HQ fails and there was no live text | Toast error | Toast | Interrupts |

### Spirit

- **Serves:** the box keeps what you said; a key never destroys work.
- **Risks:** text in the composer changes under the person when HQ lands.
  Guard: replace only when the composer still holds exactly what the stop put
  there.

### Trust

Shows only. No new automatic action beyond replacing unedited live text with
the HQ text, which the person asked for by stopping a recording.

### When it goes wrong or does nothing

- HQ fails or times out: the live text stays in the composer. With no live
  text, a toast says the recording could not be transcribed; a permanent HQ
  failure also shows its persistent notice (`recordHqFailureNotice`).
- The person edits before HQ lands: their edit stays; the HQ text is not
  applied.
- Enter with nothing said: nothing happens (as today).

### Walkthrough

Diarized dictation with live text paused (`recordingLocal`). The person
presses the red stop button. The mic closes and the recording is sealed with an
HQ request. The composer is empty (no live text) and the cluster shows
"Transcribing…". About a minute later the HQ text arrives with speaker labels
and fills the composer. The person edits a name and presses Enter; it sends as
typed text. The recording stays on the box under the 7-day staging retention.

## Smallest fix and budget

Smallest fix for the lost recording: replace `transcription.cancel()` with
`transcription.stop()` in the mic button and desktop Edit button. That keeps
the audio on the box but never produces its text, so a diarized dictation with
paused live text still ends with an empty composer. Chosen design: four
tracks below. Estimate: about 300 changed lines of source and tests, about 20
of authored docs (`docs/chat/composer.md`), no generated output.

Changed signatures and their uses:
- `PendingSend` (`transcription-keywords.ts:17`): 3 construction sites
  (`transcription-keywords.ts:115`, `hook.ts:155`, `hook.ts:319`), all in the
  frontend.
- `VoiceIntent` (`input/voice-intent.ts:27`): 1 consumer switch
  (`voice.ts:167`); searched `onVoiceIntent` across `src` and `test`: only
  `voice.ts:166`.
- `ComposerRowProps.onStopDictation` (`composer-row-props.ts:20`): renamed to
  `onStopForEdit`; uses: `InteractiveChat/view.tsx:233,256`,
  `InteractiveChat-composer/view.tsx:146,197,317,346`,
  `InteractiveChat-mobile-row.tsx:22,67`, `InteractiveChat-voice-button.tsx:22,59`,
  `pages/dev/components/ComposerStatesHarness.tsx:163,184`.

## Stated preferences this plan trades against

- Boxholder decision above: Esc stops and keeps, never discards.
- Memory "Minimize invented concepts; prefer primitives": the Esc overlay check
  uses the existing escape-layer stack (`lib/escape-layers.ts`) and
  `overlayOpen` (`shortcuts.ts:37`), not a new registry.
- `plan:resilient-voice-recording`: every segment's recording gets exactly one
  seal or discard (`voice-stager.ts:35-38`). The edit path keeps that rule.

## What already exists

- Enter-while-recording send: `shortcuts.ts:58-66` `isVoiceSendEnter` accepts
  only the body or a composer textarea: `if (target === target.ownerDocument.body
  || ...) return true; return isComposerInput(target);`. Reuse; widen.
- Mic button stop: `InteractiveChat-voice-button.tsx:55-62`: `onStopDictation();
  const text = transcription.transcript; transcription.cancel();`. Rebuild.
- Desktop Edit: `InteractiveChat-composer/view.tsx:143-152`, same `cancel()`.
  Mobile Edit: `InteractiveChat-mobile-row.tsx:64-77`, `void transcription.stop()`
  (keeps audio, `hook.ts:182` seals with `hq: null`, no HQ). Rebuild both.
- Esc: `voice.ts:255-262`: `if (e.key === "Escape") handleCancelTranscription();`
  with no overlay or `defaultPrevented` check. Rebuild.
- Finalize-and-hand-off: `hook.ts:312-326` `submitSegment` parks a
  `PendingSend` and STOPs; `hook.ts:160-177` fires the `submit` intent with the
  segment's `recording` once idle, and marks it handed off so `hook.ts:180-188`
  does not seal it `hq: null`. Reuse with a new `purpose`.
- HQ wait: `lib/audio/await-hq.ts:59` `awaitHq({ recordingId, emissionId,
  budgetMs, onProgress })` → `HqWaitOutcome`. Reuse as-is.
- Seal with HQ: `voice-keyword-send.ts:126` `recording.seal({ emissionId:
  prepared.id, hq: { emissionId: prepared.id, sessionId } })`. The box refuses
  a mismatched pair: `webapp/routes/capture/finalize-voice.ts:94` `if (hq !==
  null && hq.emissionId !== emissionId)`. The edit path uses one fresh id for
  both.
- The box delivers nothing on its own after HQ: `hq-wait.ts:14-15` "After a
  fallback the HQ result stays on the box ... it is never delivered as a later
  message." So an HQ request with an id no message carries is safe.
- Escape layers: `useDismiss.ts:38-39` consumes Escape (`e.preventDefault()`)
  for the topmost layer; `useModalDialog.ts:28` pushes one too.
- Hint surface: `MicStatus.tsx` (status cluster above the mic) and
  `KeywordHint.tsx:10` `'"send message" or Enter'`.

## Prior art (external)

No design decision depends on an external premise beyond DOM key handling.
One premise checked by test rather than search: `preventDefault()` on an Enter
keydown at the document stops a focused `<button>` from firing its click
(HTML activation behavior runs as the keydown's default action). Covered in the
shortcuts test with happy-dom and in the browser check (Chromium).

## Ontology

- **Stop for edit** (new name for an existing intent): end the segment, keep
  its recording with an HQ request, and put its text in the composer to edit.
  Replaces "stop dictation" in the row props. Not a send; not a discard.
- **`PendingSend.purpose`** (new field, `"send" | "edit"`): what the parked
  segment end becomes.
- **`VoiceIntent` `edit`** (new kind): `{ kind: "edit"; text; recording }`.
  The file header's "four spoken commands" becomes "four spoken commands and
  the manual stop-for-edit".
- **Edit HQ id**: a fresh id (`crypto.randomUUID()`) naming the HQ request of
  a stopped segment. No message carries it.
- **Discard dictation**: the × control (`handleCancelTranscription`,
  `voice.ts:244`), relabeled from "Cancel dictation (Esc)".

## Tracks / scope

### Track 1 — Enter from the mic button

- **What:** `isVoiceSendEnter` also accepts a target that is the mic button.
- **Why:** focus stays on the mic after a click to start; Enter clicks it,
  which stops instead of sends.
- **Direction:** accept `target instanceof HTMLButtonElement &&
  target.hasAttribute("data-mic")` (`InteractiveChat-voice-button.tsx:36`
  `data-mic=`). The listener already `preventDefault`s, which suppresses the
  button's Enter activation.
- **Depends on:** `data-mic` is on every `VoiceToggleButton` render
  (`InteractiveChat-voice-button.tsx:36`, unconditional attribute).
- **First chunk:** the predicate change plus a shortcuts test: Enter on the
  mic sends with `closeMic: false` and is prevented; Enter on another button
  is not taken.

### Track 2 — Stop for edit keeps the recording and its HQ text

- **What:** one handler for the mic button stop, both Edit buttons, and Esc.
- **Why:** `cancel()` discards the recording; with live text paused the
  person loses everything said.
- **Direction:**
  - `hook.ts`: `stopForEdit(): boolean` parks `{ processedTranscript:
    transcript, matchedPhrase: "", closeMic: true, purpose: "edit" }` and
    STOPs, like `submitSegment`. If a send is already parked, it leaves it (the
    keyword send wins, as `submitSegment` does). Idle effect: `purpose ===
    "edit"` emits `{ kind: "edit", text, recording }`.
  - `voice.ts`: `handleStopForEdit()` sends `STOP_DICTATION` to the composer
    machine, plays `recordingStop`, and calls `transcription.stopForEdit()`.
    The `edit` intent runs `runDictationEdit` (new
    `InteractiveChat/voice-edit.ts`).
  - `runDictationEdit`: `base = inputStore.get()`; `inserted =
    joinTranscript(base, text)`; set it; `clearDraftRef.current()`. No
    recording: done. Else seal with the edit HQ id and `sessionId`, report
    status through `onStatus(line | null)`, `await awaitHq(...)`. Then, only
    if `stillHere()` (the chat that stopped is mounted and its
    `conversationKey` is unchanged; the emission store outlives a
    conversation switch, `BoxConversationShell/view.tsx:43`):
    - HQ with non-blank text and live text present: replace only if
      `inputStore.get() === inserted`; else the person's edit stays.
    - HQ with non-blank text and blank live text: append the HQ text to the
      current composer text (the words exist nowhere else; same conversation).
    - Blank HQ text counts as a fallback (as `voice-intent.ts:149` does for
      sends). Fallback with blank live text: `toastError`; a permanent
      failure also `recordHqFailureNotice`.
  - `stopForEdit` in `connecting` sends CANCEL: the machine has no STOP there
    (`realtimeTranscriptionMachine.ts:312` lists only CANCEL) and nothing is
    captured yet. A parked send is kept but gets `closeMic: true`, so the stop
    is not undone by `runKeywordSend`'s `transcription.start()`
    (`voice-keyword-send.ts:62`).
  - The spoken "microphone off" (`transcription-keywords.ts:122`, today
    `send({ type: "CANCEL" })`, which discards the recording and its words)
    takes the same stop-for-edit path. It is a stop, not a discard; "cancel
    message" stays the spoken discard.
  - Mobile Edit also opens typing mode, so the phone row stays up after the
    stop unmounts its transcribing-only row (`ChatComposerSection.tsx:164`).
  - Rows: `onStopDictation` → `onStopForEdit` (wired to `handleStopForEdit`);
    the rows no longer touch the transcript, `cancel()` or `stop()` for edit.
  - Status: `useChatVoice` keeps the latest edit wait's status line;
    `ChatInputArea` shows it in the `MicStatus` position while not
    transcribing, and the composer placeholder reads "Transcribing
    recording…" so the phone row shows it too.
- **Vocabulary lock-ins:** `stopForEdit`, `onStopForEdit`, `VoiceIntent`
  `edit`, `PendingSend.purpose`.
- **Depends on:** the facts under *What already exists* (hook hand-off,
  `awaitHq`, finalize id rule, no box-side delivery), each quoted there.
- **First chunk:** hook + intent + `voice-edit.ts` with a unit test of
  `runDictationEdit` over a fake `awaitHq` (injected): unchanged composer
  gets HQ text; edited composer keeps the edit; blank live text gets HQ
  appended; blank live text plus fallback toasts.

### Track 3 — Esc stops, never discards, and yields to overlays

- **What:** Esc while transcribing calls `handleStopForEdit`, unless an
  overlay owns Escape.
- **Direction:** skip when `e.repeat` (a held Esc that closed a menu on its
  first keydown), `e.defaultPrevented`, `isComposing(e)`,
  `escapeLayerOpen()` (new one-line export in `lib/escape-layers.ts`:
  `layers.length > 0`), or `overlayOpen(document)` (exported from
  `shortcuts.ts`). Both overlay checks: `useDismiss` consumes Escape only when
  its listener runs first; a layer opened after dictation started registers
  its listener later, so ours runs first and sees the layer on the stack.
  `overlayOpen` covers role-based overlays that use neither hook. The × label
  becomes "Discard dictation".
- **First chunk:** a test: Esc with a `role="menu"` open does not stop; Esc
  with an escape layer pushed does not stop; Esc already prevented does not
  stop; plain Esc calls stop-for-edit, never cancel.

### Track 4 — Show the keys

- **What:** `MicStatus` shows "Enter sends · Esc stops" under the keyword hint
  on desktop (`hidden sm:block`, the breakpoint the desktop composer row uses,
  `view.tsx:121`). `KeywordHint`'s first phrase drops "or Enter". No new
  `aria-keyshortcuts`: Enter keeps the mic open while the Send button closes
  it, so marking Send with Enter would claim they are the same action.
- **First chunk:** markup change, checked in the browser.

## Could this be simpler?

The simplest version is `stop()` instead of `cancel()` (see *Smallest fix*).
It fails the boxholder's actual case: a diarized dictation with live text
paused leaves an empty composer and words reachable only by hand from staging
(engineering principle: the box keeps what you said). The fuller version adds
one intent kind and one ~60-line module, and reuses the HQ wait unchanged.

## Subplans

None: no sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| HQ fails or times out, live text present | voice-edit test | live text stays | clear (text visible) |
| HQ fails, no live text | voice-edit test | toast; permanent → notice | clear |
| Person edits before HQ lands | voice-edit test | edit kept, HQ dropped | silent (by design: their edit wins) |
| Conversation switched during the wait | voice-edit test | HQ write dropped; with no live text, a toast says the transcript arrived after leaving | clear; the words are not recovered (open question) |
| Two stops with live text paused, second HQ first | voice-edit test | HQ writes ordered by stop (`createVoiceSendSequencer`) | clear |
| "turn off the microphone" dictated, then Esc | voice-edit test | strip only after a spoken stop (`matchedPhrase`), only at the end | clear |
| HQ-only stop, then a live-text stop in the same draft | no | second's HQ swap skipped (draft no longer equals its insert) | silent; live text kept, accepted |
| HQ returns blank text | voice-edit test | treated as fallback | clear |
| Stop during `connecting` | browser check | CANCEL, nothing recorded | clear |
| Tab closes during the wait | no | composer draft holds live text; recording on box 7 days | silent; accepted, same as a voice send |
| Stop while a keyword send is parked | hook keeps existing guard | send proceeds | clear (message sent) |
| Stop in `connecting` (no recording yet) | voice-edit test (null recording) | text only | clear |
| Esc while a menu is open | shortcuts/voice test | skipped | clear |

## Agent-flow / user-flow edge cases

Walk (way in): click mic → `startVoice` → machine `startMic`
(`voice.ts:135`); focus stays on the mic. Enter → `useChatShortcuts` keydown
(`shortcuts.ts:96`) → `isVoiceSendEnter` now true for the mic → `preventDefault`
→ `submitSegment({ closeMic: false })` → `runKeywordSend` (`voice.ts:172`).
Way out: Esc or stop → `handleStopForEdit` → `stopForEdit` → idle →
`edit` intent → `runDictationEdit` → composer text → wait clears its status.

- Wrong tag / wrong field: ADDRESSED — `purpose` is set by its only two
  writers (`submitSegment` "send", `stopForEdit` "edit"; keyword and
  max-duration sites "send").
- Stale ref: ADDRESSED — HQ replaces only when the composer still equals the
  inserted text.
- Two agents / hand-edit drift / fabricated value / validation UX: no agent
  or card surface is involved.
- Partial migration: none; no stored data changes.
- Stored state that never clears: the edit status line clears when its wait
  settles (`finally`); a newer stop replaces it.

## NOT in scope

- Linking the later typed send to the recording (`get-last-audio`, retranscribe):
  would need the composer to carry a recording id into the next send.
- iOS native composer: owns its own keys (`useChatShortcuts` disabled there).
- A key to discard: the × control stays the discard path.

## Open design questions

- Recovering HQ-only words after a conversation switch (the toast names the
  loss; the recording stays staged 7 days). Lean: leave until it happens.

None other open. Decided under the handoff's authorization and reported to the
boxholder: spoken "microphone off" now keeps the recording (Track 2).

## Plan review

Codex `gpt-6.2-sol`, round 1 (2026-12-06): eight findings, all adopted —
conversation binding and no blind append across chats, `connecting` stop,
parked-send re-arm, held Esc, blank HQ, mobile Edit, spoken mic-off, and a
real-key browser check. ARIA shortcut attributes cut on its advice.

Diff review, Codex `gpt-6.2-sol` (2026-12-06): six findings. Fixed: the
"microphone off" strip ran after any stop (now only a spoken stop, by its
`matchedPhrase`); a send keyword could overwrite a parked spoken stop; a stop
in `connecting` with a parked send left it re-arming; a held Enter on the mic
clicked it; two HQ-only stops could land out of order and an older wait could
overwrite the status. Surfaced, not fixed: HQ-only words after a conversation
switch (toast; recovery is the open question above).

Round 2 (verification): round-1 fixes hold. Fixed: the spoken-stop strip
now removes the phrase only at the very end of the HQ text
(`withoutSpokenStop`); a send keyword after "microphone off" keeps the mic
closed; a held Enter on the mic is consumed in the idle gap too; a new stop
clears an older wait's status line. Accepted: an HQ-only stop and a live-text
stop interleaved in one draft can leave the second's live text unswapped by
its HQ text (nothing lost; span tracking would be new machinery for a rare
ordering), and stops in different chats share one HQ write queue per tab.

Round 3 (verification): fixes 1, 3 and 5 hold. The end-only strip had
flattened line breaks (diarized text has one per speaker); it now cuts by
position, and a reworded stop ("Stop the mic.") is removed when the keyword
matcher finds it at the very end. A diarized spoken stop can leave an empty
trailing speaker label; accepted (visible, editable).

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

- `test/components/chat/shortcuts.test.ts`: Enter from the mic.
- New `test/components/chat/everywhere/InteractiveChat/voice-edit.test.ts`:
  the composer decisions, with `awaitHq` injected.
- New Esc test over the extracted predicate `isDictationStopEscape`
  (pure, in `shortcuts.ts`).
- Hook hand-off: a `useRealtimeTranscription`-level test is heavy; the
  `purpose` branch is two lines beside the tested `submit` branch. Covered by
  the browser check instead.

## Implementation order

1. Track 1 (+ test). 2. Track 3 predicate + `escapeLayerOpen` (+ test).
3. Track 2 hook, intent, `voice-edit.ts`, row rewiring (+ test). 4. Track 4
hint and ARIA. 5. `docs/chat/composer.md` Cancel/Esc line. 6. Browser check with a real
Enter keypress on the focused mic, and a stop in live-text-paused state, then
the exhibit.

## Rollout shape

Tests above first. No data shape change. Done when the tests pass, the
browser shows Enter-from-mic sending and the hint, and cross-model review is
adjudicated.
