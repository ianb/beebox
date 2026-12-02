---
title: "On-device live text by default in Chrome"
status: implemented
workstream: live-text-default
issues:
  - ../../../issues/features/2026-09-18-chrome-web-speech-stt-no-key.md
  - ../../../issues/closed/bugs/2026-11-19-on-device-live-text-silent-stall.md
---
# On-device live text by default in Chrome

A Chrome device that has the on-device speech pack uses it for live text
unless the person on that device chose the box's streaming service. A Chrome
device without the pack gets a one-time offer to download it. The on-device
recognizer also gets a guard for its silent stall, because the default makes
more people meet it.

**Issues addressed:**
[chrome-web-speech-stt-no-key](../../../issues/features/2026-09-18-chrome-web-speech-stt-no-key.md)
(advanced, stays open: the real-voice check and `liveService` provenance remain);
[on-device-live-text-silent-stall](../../../issues/closed/bugs/2026-11-19-on-device-live-text-silent-stall.md)
(resolved by Track 3). Searched `issues/` for "on-device", "live-engine",
"live text": the other hits (iOS on-device HQ, quick-chat HQ, Apple speech
bias, HQ default) are about iOS or the HQ pass and are out of scope.

## Design

### Situations

- When Diana opens the box in Chrome on her laptop and starts dictating a
  grocery list, I want live text to come from her laptop, so her voice is not
  streamed to a provider while she talks and live text works even when the
  box has no streaming key.
- When James dictates in Chrome for the first time and his Chrome has no
  speech pack, I want one plain offer after he finishes, so he can choose the
  220 MB download once and not be asked again.
- When Rosa tried on-device live text and found the box's service more
  accurate, I want her choice of the box's service to stay, so a new default
  does not undo it.
- When Mateo is on a metered connection and does not want a 220 MB download,
  I want "No thanks" to end the offer for good, so he is not nagged.
- When Sofia uses Safari or the iOS app, nothing changes.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Pack installed, no stored choice | Act: on-device engine | Voice settings shows "This device" checked; "Live: This device" on the chip menu | Background |
| Pack not installed, no stored choice | Show the offer once, after the first segment ends | A banner in the chat's status-banner area, above the composer | Waits to be found; dismissible |
| Stored "service" | Quiet | Box service row checked | Background |
| Unsupported browser | Quiet (as today) | No "This device" row | None |
| Recognizer stalls mid-segment | Act: restart it | Nothing visible; live text resumes | Background |

The offer shows after the segment ends, not while the person speaks: the
person is reading their live text during the segment, and the click starts a
download, which is a separate decision from the sentence they are saying.
It goes in the status-banner area because the chip's voice notices are for
problems that will not fix themselves (`VoiceNotices.tsx:6-10`), and an offer
is not a problem.

### Spirit

- **Serves:** "It should feel possible": dictation works in Chrome with no
  provider key and no setup beyond one click.
- **Risks:** "You should be able to see the gears": a silent default could
  hide where live text comes from. Guard: Voice settings and the chip menu's
  "Live:" summary show the engine in use, including a default choice.

### Trust

- Using an installed pack: automatic. It sends nothing off the device, so it
  needs no rung below. The person moves it down by picking a box service row,
  which is stored per device as `"service"`.
- Downloading the pack: question (the offer). Only a click on "Download"
  starts it; the browser also requires that click. "No thanks" is recorded per
  device and the question is not asked again. The Voice settings row stays
  available for a later change of mind.
- Restarting a stalled recognizer: automatic; it changes no data.

### When it goes wrong or does nothing

- Default engine cannot start (the pack check fails, the track or `start`
  throws): the segment uses the box's service, as if the device had no pack.
  The person did not opt out of the service, so falling back sends nothing
  they refused. For the rest of the page the default resolves to the service,
  so Voice settings shows the box service row checked, which is the engine
  in use.
- A device that explicitly chose "This device" keeps today's behavior: no
  live text and a notice when the engine cannot run
  (`transcription-browser-speech.ts:214-216`).
- The download fails or the browser refuses: an error toast, the offer
  closes, and the Voice settings row still says "First use downloads about
  220 MB".
- A stall that the guard cannot cure (a fourth stall in one segment): the
  link gives up through its existing error path, so the person sees a notice
  that live text stopped; the recording continues and HQ runs as usual.

### Walkthrough

James, Chrome, no pack, no stored choice. He taps the mic. The actor calls
`startBrowserSpeech`; it finds no stored choice and availability
`downloadable`, returns "use the service", and marks the offer eligible. The
actor opens the Voxtral socket as today; live text arrives from Voxtral. He
says "send message"; the segment ends (the mic may re-arm at once). The
status-banner area shows "Chrome can make live text on this device instead of
using the box's live service. It downloads about 220 MB once. [Download] [No
thanks]". Once shown, it stays for the rest of the page, through later
segments, until he answers it. The device records that it showed the offer. He clicks Download. The banner reads "Downloading on-device
speech…". When `install()` resolves true, the banner reads "On-device live
text is ready." with a dismiss control. His next segment finds availability
`available` and no stored choice, and uses the on-device engine. Voice
settings shows "This device" checked. He reloads: no offer appears again.

## Smallest fix and budget

Smallest fix: change `liveEngine()` so no stored value plus an installed pack
means "browser". That alone fails decision 1 (a person who picked the box's
service has no stored value today, `live-engine.ts:97-98` removes the key),
decision 2 (no offer), and decision 3 (the settings check reads the stored
value, `panels.tsx:153-156`).

Chosen design, four tracks. Estimate in changed lines (additions plus
deletions):

- Source and tests: about 450 (engine resolution 80, settings 50, offer 110,
  stall guard 70, tests 140).
- Authored docs: about 30 (this plan aside; the issue updates and the
  module header comments).
- Generated output: none.

Uses of the signatures this changes, all in `beebox/src/frontend`:
`liveEngine()` has one caller (`transcription-browser-speech.ts:209`);
`useLiveEngine()` one (`view.tsx:225`); `setLiveEngine()` two
(`device-speech-option.tsx:64`, `view.tsx:229`); `startBrowserSpeech()` one
(`transcription-actor.ts:344`). Searched with
`grep -rn "startBrowserSpeech\|liveEngine\|useLiveEngine\|setLiveEngine"` over
`beebox/src/frontend/src`.

## Stated preferences this plan trades against

- Boxholder decisions for this work (paraphrase of the handoff): default to
  on-device when supported and installed unless the device explicitly chose
  the service, and store that choice; when supported but not installed, use
  the service and prompt once per device, dismissible; the settings show the
  engine in use; unsupported browsers unchanged; HQ and new-box
  `_config/transcription.json` out of scope.
- The 2026-10-30 decision in the no-key issue: a device that opted in does not
  fall back to the box's provider. This plan keeps that for an explicit
  "browser" choice and adds a fallback only for the default, where the person
  never opted out.
- Memory "minimize invented concepts": the stored value stays one
  `localStorage` key with one more value; the offer's once-only mark is one
  more key. No registry.
- Memory "stop over-engineering rare failures": the stall guard has a cap and
  a fixed threshold; no adaptive calibration.

## What already exists

- Per-device choice: `lib/audio/live-engine.ts:84-87` reads
  `localStorage["bbx:live-engine"] === "browser" ? "browser" : "service"`;
  `setLiveEngine` at `:96-106` writes `"browser"` or removes the key. Reuse;
  extend to three states.
- Availability and install: `browserSpeechAvailability` and
  `installBrowserSpeech` at `live-engine.ts:69-80`. Reuse.
- The qualifying check: `isLocalRecognizer` at `live-engine.ts:52-56`
  requires `available` and `processLocally`, so Safari and the iOS WKWebView
  return `unavailable`. Reuse unchanged; this is what keeps decision 4.
- Engine start: `startBrowserSpeech` at
  `transcription-browser-speech.ts:204-235`, returning `"not-opted-in"` at
  `:209`. Rebuild its decision as a pure function so tests reach it.
- Actor wiring: `transcription-actor.ts:344-355` calls `beginLinking()` on
  `"not-opted-in"`. Reuse; the new "use the service" result takes that path.
- Settings: `panels.tsx:151-156` checks a box row only when
  `deviceEngine === "service"`; `DeviceSpeechOption` at
  `device-speech-option.tsx:36-89` fetches availability in local state.
  `view.tsx:143` shows the "Live:" summary from `deviceEngine`;
  `view.tsx:226-233` clears the device choice when a box row is picked.
  Change these to read the effective engine.
- Status banners: `InteractiveChat/view.tsx:299-310` renders
  `ChatStatusBanners` inside a `statusBanners` fragment. Add the offer as a
  sibling there.
- Mic level: `getMicLevel()` at `lib/audio/mic-level.ts:25-27`, from
  `MicCapture.readLevel` (`mic-capture/core.ts:110-116`). Reuse for the
  stall guard.
- Recognizer adapter: `BrowserSpeechLink` with a 200 ms tick
  (`transcription-browser-speech.ts:85-88`) and the guarded restart in
  `onEnd` (`:131-140`). Extend.
- Tests: `test/machines/realtime-transcription-live/transcription-browser-speech.test.ts`
  drives `BrowserSpeechLink` with a fake recognizer and clock. Extend.

## Prior art (external)

The decisions rest on Chrome's `SpeechRecognition.available()` and
`install()` with `processLocally`, measured in
[research/browser-live-stt](../../../research/browser-live-stt/README.md)
(evaluated-only). That `install()` needs a user gesture is recorded at
`live-engine.ts:76`. No other external premise: the offer and the stall guard
are this app's own UI and logic.

## Ontology

- **Stored choice** (`bbx:live-engine`, existing key): `"browser"`,
  `"service"`, or absent. Absent is "no choice on this device". New: the
  `"service"` value. NOT the box-wide `_config/transcription.json` service.
- **Effective engine** (new, `LiveEngine` existing type `live-engine.ts:82`):
  `"browser"` or `"service"`, from the stored choice plus availability.
  What the settings show and what a segment uses.
- **Default** (new term): an effective engine with no stored choice. A
  default `"browser"` falls back to the service on failure; a chosen
  `"browser"` does not.
- **Availability** (existing `BrowserSpeechAvailability`,
  `live-engine.ts:20-21`).
- **On-device offer** (new): the one-time banner. Its mark is
  `localStorage["bbx:live-engine-offer"] = "shown"`. Eligible when a segment
  resolved by default to the service with availability `downloadable`.
- **Stall** (new term): the recognizer returned no result while the mic heard
  speech for {@link STALL_MS}.

## Tracks / scope

### Track 1: engine resolution

- **What:** a pure `resolveLiveEngine(stored, availability)` and the
  three-state stored choice.
- **Why:** today the stored value cannot tell "picked the service" from
  "never chose" (`live-engine.ts:97-98`), and the decision lives inside an
  async function that reads `window`, so no test reaches it.
- **Direction:** in `live-engine.ts`:
  ```ts
  export type StoredLiveEngine = LiveEngine | null;
  export function storedLiveEngine(): StoredLiveEngine; // reads the key; anything else → null
  export function setLiveEngine(engine: LiveEngine): boolean; // writes "browser" or "service"
  export type LiveEngineDecision =
    | { engine: "browser"; chosen: boolean }
    | { engine: "service"; offer: boolean };
  export function resolveLiveEngine(stored: StoredLiveEngine, availability: BrowserSpeechAvailability | null): LiveEngineDecision;
  ```
  Rules: stored `"browser"` → `{browser, chosen: true}`; stored `"service"` →
  `{service, offer: false}`; null + `available` → `{browser, chosen: false}`;
  null + `downloadable` → `{service, offer: true}`; null + anything else
  (including `null` while unknown) → `{service, offer: false}`.
  `startBrowserSpeech` returns `"use-service"` (renamed from
  `"not-opted-in"`) when the decision is service, or when a default browser
  decision cannot start (no ctor, no track, track creation or `start`
  throws; track creation moves inside the same try, since today
  `opts.track()` at `:219` runs outside it and builds Web Audio nodes). A
  default start failure sets a per-page `onDeviceFailed` flag in the store;
  `resolveLiveEngine` takes it and resolves a default to the service, so the
  settings show the engine in use. `startBrowserSpeech` takes an optional
  `env` (`stored`, `availability`, `ctor`) so a test reaches each result. It sets the offer
  eligible when `offer` is true. A chosen browser keeps the existing
  `{ unavailable, notice }` results.
- **Vocabulary lock-ins:** stored value `"service"`; the
  `bbx:live-engine-offer` key.
- **Depends on:** `liveEngine()`'s only caller is
  `transcription-browser-speech.ts:209` (grep above). The actor handles the
  string result at `transcription-actor.ts:349`:
  `if (speech === "not-opted-in") this.beginLinking();` — one site to rename.
  Existing devices with the key absent: since 2026-11-19 (commit `6876e14af`),
  picking a box row removed the key, so those devices now resolve by default.
  Accepted: the opt-in is nine days old and those devices cannot be told
  apart.
- **First chunk:** `resolveLiveEngine`, `storedLiveEngine`, `setLiveEngine`
  writing `"service"`, `startBrowserSpeech` using them, the actor rename, and
  the decision-table test.

### Track 2: settings show the effective engine

- **What:** the check mark and the "Live:" summary follow the effective
  engine.
- **Why:** decision 3; today both read the stored value
  (`panels.tsx:153`, `view.tsx:143`).
- **Direction:** a module-level availability store in `live-engine.ts`
  (`useBrowserSpeechAvailability()`: fetches once per page, `refresh()` after
  an install). `useLiveEngine()` returns the effective engine from
  `resolveLiveEngine(useStoredLiveEngine(), useBrowserSpeechAvailability())`.
  `DeviceSpeechOption` reads the store instead of local state and refreshes it
  after an install. Picking a box row always stores `"service"` (even when the
  row was already the box's service), because that is the explicit choice.
  Picking "This device" stores `"browser"` even when the row is already
  checked by default (today `device-speech-option.tsx:64` skips the write when
  `chosen`). A browser with no local recognizer skips the `"service"` write,
  so a storage failure there cannot block the box-wide change (decision 4).
  The offer's "Download" only installs the pack and leaves the stored choice
  absent: the default then picks on-device once the pack is available, and
  the service keeps live text working during the download.
- **Depends on:** `DeviceSpeechOption`'s availability fetch is in local
  state at `device-speech-option.tsx:37-45`; the panel passes
  `chosen={deviceEngine === "browser"}` at `panels.tsx:156`.
- **First chunk:** the store, the hook change, the two components.

### Track 3: stall guard

- **What:** restart a recognizer that stops returning results while the mic
  hears speech, per the issue's sketch.
- **Why:** the research measured a silent stop in 1 of 8 long runs; as the
  default, more segments meet it, and the stall also stops spoken keywords.
- **Direction:** `BrowserSpeechLink` takes `heard: () => boolean`. On each
  200 ms tick, while `heard()`, add the tick to `unansweredMs`; any result or
  a new recognizer sets it to 0. At `STALL_MS = 4000`, if
  `stallRestarts < MAX_STALL_RESTARTS (3)`, drop the recognizer's handlers,
  abort it, fold its text, increment `stallRestarts`, and `spawn()` through
  the same try/catch `onEnd` uses. The actor passes
  `heard: () => !this.held && getMicLevel() >= SPEECH_LEVEL` with
  `SPEECH_LEVEL = 0.5` (about 15/255 average frequency magnitude through
  `readLevel`'s curve). `abandonLive` also sets `this.browserSpeech = null`.
  A stall after the cap calls `giveUp`, so the person gets the existing
  notice instead of silence. A stall restart logs one `console.warn` so a real-mic check can see it.
- **Depends on:** `held` mutes the recognizer's track but not the analyzer
  (`mic-capture/core.ts:169-171` sets the speech gain only), so `heard` must
  exclude held time. The rapid-restart cap counts restarts within 1 s
  (`transcription-browser-speech.ts:32-33`), so it does not bound 4 s
  restarts. `SPEECH_LEVEL` is UNVERIFIED against a real microphone; it is a
  tunable constant and the boxholder's real-dictation check is its
  calibration.
- **First chunk:** the guard in `BrowserSpeechLink`, the actor's `heard`, the
  `abandonLive` line, tests with a fake `heard`.
- **Changed later:** the guard fired in a quiet room, and its give-up left a
  recording with no live text open. Speech is now a level above the
  trailing 10 s noise floor (held time excluded), quiet ticks drain the
  stall time, a result or 10 s with no speech resets the cap, and the
  give-up closes the mic like the idle close
  ([issue](../../../issues/closed/bugs/2026-12-01-on-device-live-text-stall-guard-fails-badly.md)).

### Track 4: the on-device offer

- **What:** a once-per-device banner after a segment that used the service by
  default with a downloadable pack.
- **Why:** decision 2.
- **Direction:** a small external store in `lib/audio/on-device-offer.ts`
  (the machine sets it, so it cannot live under `components/`), and the banner
  `components/chat/everywhere/InteractiveChat/OnDeviceOffer.tsx` beside its
  only importer (a second entry in `VoiceChip/` would force that directory's
  unit move, per `pnpm layout-check`). The store holds `eligible` (set by
  `startBrowserSpeech`), `shown` (read from
  `bbx:live-engine-offer`), and a per-page phase `offer | downloading | ready |
  closed`. `OnDeviceOffer({ idle })` first appears when eligible, not shown on
  an earlier page, the stored choice is still absent, availability is still
  `downloadable`, and `idle` is true. Once it has appeared it stays for the
  page whatever `idle` does, so a spoken send that re-arms the mic at once
  (`useRealtimeTranscription/hook.ts:134`) cannot spend the offer unseen. An
  effect writes the mark after the first commit.
  "Download" calls `installBrowserSpeech` in the click handler, then refreshes
  the availability store; true → "ready", false or a throw → `toastError` and
  "closed". "No thanks" → "closed". Placed in
  `InteractiveChat/view.tsx`'s `statusBanners` with
  `idle={voice.transcription.state === "idle"}`. The text says "the box's live
  service", so the component needs no config query.
- **Depends on:** `TranscriptionState` includes `"idle"`
  (`machines/transcription-events.ts:27`); `voice.transcription` is in scope at
  `InteractiveChat/view.tsx:189`.
- **First chunk:** the component and its store, the placement.

## Could this be simpler?

The simplest version is Track 1 alone with a settings-only "download" (no
banner). It fails decision 2, which asks for a prompt. A banner shown during
the segment would skip the `idle` gate; it fails the design's reason for
waiting (the person is reading live text). Track 3 could wait for its own
change; the boxholder's lean and the wider exposure keep it, and it is about
70 lines. The availability store replaces a per-component fetch only because
two components (the root summary and the panel) now need the same value.

## Subplans

None: no sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `available()` rejects for a device with no stored choice | Planned (decision table: `unavailable`) | Yes, `.catch` → `unavailable` → service | Silent; correct behavior |
| Default browser: track null, track creation or `start` throws | Planned (`startBrowserSpeech` with `env`) | Planned: fall back to service, per-page flag | Settings show service |
| Stall after the cap | Planned | Planned: `giveUp` | Clear (notice) |
| Storage write fails on a browser with no local recognizer | No | Planned: skip the device write | Box change proceeds |
| Mid-segment fatal error under default | No | Yes: `abandonLive`, notice | Clear (notice) |
| Stall: no results while speaking | Planned | Planned: restart, cap 3 | Silent restart; after cap, live text stops |
| Loud non-speech triggers false stall | Planned (cap) | Cap 3 per segment | Silent; bounded |
| Install resolves false or throws | No (UI) | `toastError`, banner closes | Clear |
| Storage throws on read | Existing pattern | Read → null (default) | Silent; correct |
| Storage throws on write of offer mark | No | Banner still shows this page; may show again next page | Accepted |

No critical gap.

## Agent-flow / user-flow edge cases

Walk (new device with pack, no stored choice): mic tap →
`transcription-actor.ts:344` `startBrowserSpeech` → `storedLiveEngine()` null
→ `browserSpeechAvailability` `available` → `resolveLiveEngine` →
`{browser, chosen:false}` → `BrowserSpeechLink.start` → actor sets
`browserSpeech`, sends `WS_CONNECTED` (`:353-355`). Way out: STOP →
`browserSpeech.finish()` (`:370`).

Walk (opting out): Voice settings → a box row → `setLiveEngine("service")`
→ stored `"service"` → next segment resolves service → `beginLinking`.

- Wrong tag / wrong field: no agent-facing surface. ADDRESSED (n/a by design).
- Stale ref: none stored. ADDRESSED.
- Two agents: two tabs share `localStorage`; the existing `storage` listener
  (`live-engine.ts:112-115`) updates the stored hook. The offer may show in
  two tabs opened before either wrote the mark. Accepted.
- Hand-edit drift: an unknown stored value reads as null (default).
  ADDRESSED in `storedLiveEngine`.
- Fabricated value: n/a.
- Validation error UX: n/a.
- Transition state: devices whose key was removed by a service pick before
  this change now default. DEFERRED, accepted in Track 1.
- Stored state that never clears: `bbx:live-engine-offer` never clears; that
  is the once-only rule. Clearing site data clears it, which allows one more
  offer. `bbx:live-engine` changes only on a settings click.

## NOT in scope

- The HQ pass (`hqService`): a separate setting (boxholder).
- New boxes' `_config/transcription.json`: separate question (boxholder).
- `liveService` provenance on messages: remains in the no-key issue.
- Switching a default segment to the service after a mid-segment fatal error:
  rare, and the segment still records for HQ.
- iOS: the WKWebView fails `isLocalRecognizer`; no HTTP or bridge contract
  changes, so bbx-ios-overlap does not apply.

## Plan review (codex gpt-6.2-astra, round 1)

Accepted and folded in: settings show the service after a default start
failure; track creation inside the start boundary, with a startup test; a
device-row click writes `"browser"` even when checked by default; the offer
survives an immediate re-arm and rechecks before showing; a stall after the
cap gives up visibly; no device write on browsers without a local
recognizer. Not changed: an explicit "This device" choice with no pack keeps
the 2026-10-30 decision (no fallback); the boxholder's handoff calls this
deliberate. Kept as a rollout risk for the boxholder: devices whose earlier
service pick removed the key now resolve by default.

## Diff review (codex gpt-6.2-sol, round 1)

Fixed: an open offer closes when a choice is made in Voice settings, and the
"ready" text no longer promises on-device use when the device chose the
service; a failed download whose recheck also fails no longer leaves the row
on "Downloading". Accepted as rare, transient windows: a recognizer that
fails asynchronously right after a default start abandons live text for that
segment instead of falling back; one default start failure keeps the page on
the service until reload; a pack that finishes downloading during a segment
flips the settings check before that segment ends. Not changed: an explicit
"This device" choice without the pack keeps the 2026-10-30 no-fallback
decision. For the boxholder: devices whose earlier service pick removed the
key now resolve by default (see Track 1).

## Open design questions

None blocking. `SPEECH_LEVEL` and `STALL_MS` need the boxholder's real-mic
check; the lean is to ship the constants and tune from that check.

## Knowledge audits

No new agent-facing concept: this is browser UI and per-device state.

## What will hold this after it ships

- `startBrowserSpeech` with `env`: chosen browser + `downloadable` →
  `unavailable` notice; default + throwing `start` → `"use-service"` and the
  per-page flag; stored service → `"use-service"`.
- The decision table (every stored value × availability, with the offer
  count) runs through `startBrowserSpeech` with `env` in the same test file,
  so it covers `resolveLiveEngine` and the start path together.
- `BrowserSpeechLink` stall tests in the existing test file with a fake
  `heard` and clock: restarts after 4 s heard without results; resets on a
  result; does not count unheard time; stops at 3 restarts; keeps text across
  the restart.
- The offer and settings UI: a browse check against the worktree's test1
  clone. No new test tier.

## Implementation order

1. Tracks 1–4 with their tests, in one commit: they share
   `live-engine.ts` and the start path. To keep `transcription-actor.ts`
   under the 300-line limit, `startServiceConnection` moves from the actor
   into `transcription-connections.ts`.
5. Issue updates; browse check; cross-model diff review.

## Rollout shape

Frontend only; no data migration. The `"service"` value is additive: older
code reads it as "service" too (`live-engine.ts:86`), so a rollback is safe.
Done when the tests above pass, the browse check shows the settings check and
the offer, and the diff review is adjudicated.
