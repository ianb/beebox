---
title: "Retire narration mode; warn when HQ transcription is not possible"
status: partial
workstream: code-accounting-survey
issues:
  - ../../../issues/features/2026-10-11-dictation-mode-spoken-commands.md
  - ../../../issues/closed/bugs/2026-09-29-ios-record-button-does-not-show-mode-or-state.md
  - ../../../issues/features/2026-08-29-listening-note-mode.md
  - ../../../issues/features/2026-09-18-hq-dictation-default-when-a-key-exists.md
---
# Retire narration mode; warn when HQ transcription is not possible

Narration mode is a switch that tells the agent to stay quiet while a person
dictates. Nobody turns it on. This plan removes the switch and has the agent
judge from the message itself. It also warns when a box cannot make high-quality
(HQ) transcripts, now that every voice message is meant to get one.

**State on 2026-12-23.** The switch is gone
([features.ts](../../src/core/chat/features.ts)), the rule is in the
[chat prompt](../../src/core/chat/session/prompts.ts), and health has the
[`hq-transcription` check](../../src/webapp/trpc/routers/health/checks/model-routes.ts).
Still open: one Track 1 case. When a ramble asks for a reminder the box cannot
set, the box says the whole filing aloud and lists a passing remark as a todo
(audit `voice-ramble-captures-silently`, known failure in
[knowledge-audits.yaml](../../src/dev/knowledge-audits.yaml)).

**Issues addressed:** the record-button issue loses its narration half. The
spoken-commands and listening-mode issues build on narration mode and need their
text changed; both stay open. The HQ issue waits on manual testing.

## Design

### Situations

- When I ramble about my day while I cook, I want the box to stay silent, so I
  can keep talking. I do not want a passing remark turned into a card.
- When I dictate a passage to keep, I want it saved in my words. A spoken "saved"
  is fine; a summary of what I just said is not.
- When I think aloud and slip in a real question, I want that question answered.
- When I talk through a decision, I want a reply. Silence here is the failure.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Rambling | nothing | chat | quiet |
| Dictating, or things to remember in passing | do it, show an `<ack>` chip; speak only if something could not be done | chat | waits to be found |
| A question inside a ramble | answer that question aloud | chat | interrupts |
| Talking through a decision | reply aloud | chat | interrupts |
| Unsure which it is | a brief spoken reply | chat | interrupts |

### Spirit

- **Serves:** the box adapts to the person; the person does not operate it.
- **Risks:** the box goes silent when an answer was wanted. The guard: the quiet
  case needs all of long or loose, no question, and nothing to talk over. When
  unsure, it answers.
- **Risks:** it writes more than was asked. The guard: the rule covers talking
  only, and says that a passing remark is not a request.

### Trust

No new action. What the agent writes follows the request and the box's own
instructions, as today; the new rule decides only whether it talks.

### When it goes wrong

It talks when silence was wanted: the person says "just listen" and it does, for
that chat. It stays silent when an answer was wanted: the person asks. Both are
one sentence to correct. A switch had to be found first.

### Walkthrough

I tap the microphone and say that I must call my mother on Saturday, that I want
cardamom in the next loaf, and that the counter is a mess. I say "send message".
The box adds two items to my list. I see two chips and hear nothing, unless a
reminder could not be set. Then I say "how long does the dough rest?" and it answers aloud.

## Smallest fix and budget

The smallest fix hides the menu row. The chosen design removes the feature.

- **Source and tests:** about 900 lines, mostly deleted. The word "narration" is
  on 427 lines of 92 source and test files, web and iOS; some of those use it in
  another sense.
- **Authored docs:** about 150 lines.
- **Generated output:** two screenshots retired, `doc-graph.md`.

## Stated preferences this plan trades against

- The boxholder, 2026-12-23: "narration mode is basically never used because it's
  too fiddly, I think it's something that the agent should just appreciate in
  context. And I've switched to hq transcription always, which I am willing to
  make a more hardened decision."
- Always-loaded guidance is at its size limit
  (`beebox/src/core/agent-guide/ledger.yaml`, `always_loaded_words`). The new text
  must be shorter than the overlay it replaces. It is, by 40 words.

## What already exists

- **Use.** In production from 2026-10-27 to 2026-12-23, all 1,194 chat messages
  that carried the switch said `narration="off"`. No landmark in any of the 8
  boxes sets it.
- **The switch does little now.** It changes the microphone icon, the voice
  chip's arrows, a label on recovered dictation, and the agent's instructions. It
  no longer affects recording or transcription: nothing in
  `beebox/src/frontend/src` reads the composer machine's `narration` value except
  the dev harness.
- **Retiring a feature has a precedent.** `RETIRED_FEATURES` in
  `beebox/src/core/chat/features.ts:79` drops a stored name without a warning;
  `hq-dictation` used it. The landmark schema parses leniently. Reuse both.
- **iOS ignores it.** `beeboxNarrationState` reaches `ChatWebView.swift:933`, and
  no caller passes a handler (`grep -rn onNarrationStateChange ios-app/BeeBox`
  finds only that file).

## Prior art (external)

No decision here depends on an external premise. The one doubt, whether a model
can tell rambling from talking something through, was tested; see Track 1.

## Ontology

No new nouns. One leaves: the `narration` chat feature.
"HQ" stays as the name of the pass that makes every voice message's text. "Live"
stays as the name of the rough text shown while speaking, and sent when there is
no HQ text.

## Tracks / scope

### Track 1: the agent judges from the message

- **What:** replace the narration overlay with a rule beside "voice in implies
  voice out". Keep the rules for recording dictated words; drop the rest.
- **Why this needs to change:** without the switch, the agent answers every
  ramble aloud.
- **Direction:** in `beebox/src/core/chat/session/prompts.ts`:

  > **Voice in implies voice out:** … **When they are not asking for anything,
  > stay silent:** a long, loose message that thinks aloud or dictates, with no
  > question and nothing to talk over, or a request to just listen. No
  > `<speech>`, before or after your work, no summary, no suggestion: an `<ack>`
  > alone (`no-response` when you did nothing). Speak only to answer a question
  > inside it, and only that, or to say that something they asked for was not
  > done. This is about talking; it does not make a passing remark a request. A
  > checkpoint stays silent whatever it holds. When you cannot tell, answer
  > briefly.

  Two neighbors change with it. "Say something before a slow step" applies when
  the user "is speaking and wants an answer". "Never answer a card from a
  `narration="on"` message" becomes "from a message that only thinks aloud".

  Delete `NARRATION_OVERLAY` and its three users. `narration-mode.md` in the
  package docs becomes `dictation.md`, read before writing down what a person
  dictated. It keeps "Capturing user content" and the meaning of the send tags.
- **Vocabulary lock-ins:** the doc name `dictation.md`.
- **Depends on:** a model following the rule. Tested 2026-12-23 with
  Opus on clones of the test box, with invented messages. Each ran twice with the
  new prompt. The first five rows also ran once with today's prompt:

  | Message | Today's prompt | New prompt (2 runs, alike) |
  |---|---|---|
  | The cat is being weird, nothing to do about it | spoken advice about cats | `no-response` only |
  | Call mom, cardamom, messy counter | spoken report, offers the counter as a todo | two list items; spoke only to say that reminders are off |
  | Dinner musing, then "how many days until the first of March?" | the answer, plus seed and pasta advice | the answer alone |
    | "Save this to a note for me", then a passage | spoken "saved" and the title | spoken "Saved, in your own words" |
  | Can't decide about repainting the fence | talks it through | talks it through |
  | A checkpoint with a question inside | not run | silent |
  | A walk, garden memories, "notes I have in here somewhere" | not run | `no-response` only; no "let me check" |
  | "That soup might want more lemon, or maybe not" | not run | `no-response` only; nothing written |

  This is a small sample of one model. The messages are shorter than a real
  dictation, and none had an earlier conversation around it. "Just listen", then
  a ramble, is the case still to run.

- **First implementation chunk:** the prompt, the doc, and the audits (see
  *Knowledge audits*).

### Track 2: remove the switch

- **What:** the feature, its menu row, icons, badge, composer state, landmark
  key and dictation-draft flag.
- **Why this needs to change:** it is a control that nobody uses, in the busiest
  menu of the chat.
- **Direction:**
  - `features.ts`: move `narration` from `FEATURE_LIST` to `RETIRED_FEATURES`.
  - `schemas/landmark.ts`: drop the key from `LandmarkChatApp` and the example.
  - Web: remove `handleToggleNarration`, `narrationEnabled`, `SET_NARRATION`,
    `NarrationMicIcon`, `FloorIcon`, and the `floor` states in
    `VoiceChip/icons.tsx`. The chip keeps "shared" arrows, mute and speaker
    labels.
  - `lib/dictation-draft.ts`: stop writing `narration`, and accept a stored draft
    that has it.
- **Vocabulary lock-ins:** none.
- **Depends on:** `prose` stays, so the feature registry and its seeding stay.
- **First implementation chunk:** the server side, then the web side.

### Track 3: say when a box cannot make HQ transcripts

- **What:** a health warning, and one bridge message removed.
- **Why this needs to change:** HQ is already the default for every recorded
  message: `docs/implemented-plans/hq-always.md` removed the setting. The
  exceptions are a failed pass, a recovered draft with no recording, and a send
  that finished before its recording did. One more is avoidable: when a box has
  no key for its HQ service, web messages silently become rough live text. Health checks the live
  service's key (`beebox/src/webapp/trpc/routers/health/router.ts:274`) and not
  the HQ service's. `serviceCapabilities` has no caller in health.
- **Direction:**
  - Health gains one check, `hq-transcription`: a warning when
    `serviceCapabilities(boxRoot).hq[hqService].usable` is false. It names the
    keys that would fix it. It says what the box can do, not what happened to a
    message, and not what the phone did: a recent iPhone can make its own HQ
    text without a key.
  - The live service's check changes its message to say what the missing key
    costs on the web: no words while speaking, and no spoken commands.
  - `beeboxNarrationState` goes from both sides; the phone ignores it today.
  - Comments that call the HQ pass "narration-mode" say "the HQ pass".
- **Vocabulary lock-ins:** the check name `hq-transcription`.
- **Depends on:** the phone tolerates a missing `beeboxNarrationState`; no code
  there reads it (see *What already exists*).
- **First implementation chunk:** the health check and message.

## Could this be simpler?

The simplest version is to delete the switch and add no rule. It fails on the
first situation: the general rule tells the agent to answer speech with speech,
so it would talk back to every ramble. The rule costs one paragraph and replaces
a longer one.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The agent stays silent when the person wanted to talk | new audit, `voice-thinking-through-gets-a-reply` | "when you cannot tell, answer" | the person notices |
| The agent talks over a ramble | new audit, `voice-ramble-gets-ack` | — | the person notices |
| A stored chat or landmark still says `narration` | `features.test.ts` covers retired names | dropped by `RETIRED_FEATURES` | silent, by design |
| A box loses its HQ key | new check in Track 3 | live text, marked `stt="live"` | silent today; a health warning after Track 3 |


## Agent-flow / user-flow edge cases

Walk, a ramble on the phone: native records → the phone's own HQ pass or the box
makes the text → the web chat assembles `<speech>` with its `<chat-app>` snapshot,
now without `narration` → the agent reads the rule → it files, commits and
replies with `<ack>` → no speech is queued → the chips show.

Walk, the way out: the next message is a question, so the general rule applies.
There is no state to clear.

- **Wrong tag:** the agent sets `<chat-app narration="on"/>` from habit in an old
  chat. ADDRESSED: retired names are dropped without a warning.
- **"Just listen for a while":** ADDRESSED: an ordinary request, kept in the
  conversation. Lost when the chat is compacted, as any request is.
- **Transition:** ADDRESSED: server and web ship together; the phone tolerates a
  missing `beeboxNarrationState`.
- **Stale ref, two agents, fabricated value, validation error:** none apply.

## NOT in scope

- **Speaker labels on request.** Already there: `bbx chat retranscribe
  --message <id> --diarize`. Since 2026-12-23 it works with an OpenAI, OpenRouter
  or Mistral key.
- **The unused fields `hqFallback` and `enabled` on the phone bridge.** They cost
  one line each. Messages saved on the phone still carry the first, and an old
  build reads the second. Remove them when that contract next changes version.
- **The phone's own transcription, and each box's stored choice of service.**
- **The "do it" keyword** from the spoken-commands issue. It never needed a mode.
- **Listening mode**, for recording other people. That is a different feature.
  Speaker labels on request now cover part of it.
- **The choice of live service.** With HQ as the rule, live text is a preview
  plus the detector for spoken commands. The key sets decide it:
  `issues/features/2026-12-06-simplify-transcription-choices-around-mai.md`.
- **The `prose` feature.** It has no switch in the web interface either. Look at
  its use before deciding.

## Open design questions

- **Should a checkpoint ("send checkpoint") stay?** It was used 26 times in the
  period. My lean is yes: it says "I am not finished", which the text alone
  cannot show.

## Knowledge audits

Six audits set `narration="on"`. Remove the attribute from
`narration-self-correction-cleanup`, `ack-no-response`, `narration-defaults-silent`,
`narration-callout-on-real-question` and `narration-capture-uses-quote-tag`,
and rename them. Their checks need more than that:

- The ramble audits must assert no `<speech>` in the whole turn. Today one says
  so only in `watch_for`, and `ack-no-response` passes with speech beside the ack.
- The question audit must expect a spoken answer in place of `<callout>`.
- New: a passing thought writes no card; "just listen" holds for the next message;
  a checkpoint with a question stays silent.

Delete `chat-app-mutation` and `narration-no-voice-out-by-default`, whose rules
are gone. `chat-app-features-list` and `search-finds-engine-doc` name the mode in
passing; edit them. Add `voice-thinking-through-gets-a-reply`.

## What will hold this after it ships

The audits, since the behavior is a model's judgment. The rest is deletion, held
by types and the existing feature, composer and contract tests.

## Implementation order

1. Track 3's health check.
2. Track 1.
3. Track 2, with Track 3's bridge message.
4. Docs: `docs/chat/composer.md` and its two screenshots, the mobile contract,
   four site pages, `docs/box/provenance.md`, and the ledger's audit names. The
   old package doc name joins the list that prunes old copies from boxes
   (`beebox/src/core/docs-gen/box-docs.ts:60`). The old design, `narration-mode.md`, still marked
   active, moves to `implemented-plans/` with a note.

## Rollout shape

All steps land together. No card or config changes shape. After two
weeks, count voice messages answered with only an `<ack>`, and voice messages
followed at once by the same question again.
