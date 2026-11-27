---
title: "Persona spans in chat replies"
status: implemented
workstream: chat-persona
issues: []
---
# Persona spans in chat replies

A chat reply can label a spoken chunk with `<speech name="…">`, but it cannot label text. This plan adds a `<persona>` tag that marks a run of a reply as coming from a named role, for spoken and unspoken content alike.

**Issues addressed:** none. Searched `bin/issues search --all` for "persona" and "speaker". Related and left open: `issues/features/2026-11-12-chat-shows-who-is-typing-or-speaking.md` and `issues/features/2026-08-02-agent-signature-identity.md`; both concern the box's own identity, and this plan concerns roles the box plays inside one reply.

## Design

### Situations

- When Noor practises Spanish by typing with a fruit seller the box plays, she wants to see which lines are the fruit seller and which are the teacher, so she can stay in the scene and still get corrections.
- When Noor does the same practice by voice, she wants the fruit seller to sound different from the teacher and to see the fruit seller's words with their translation as one block, so she can check what she heard.
- When Juni rehearses a class presentation against a sceptical classmate the box plays, she wants the coaching note to be visibly outside the classmate's words, so she does not take coaching as part of the scene.
- When Priya asks what is on the calendar, she wants a plain answer. No label appears, and no role is named. This is the case where a persona is unwanted.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Typed role-play | Show a labeled block per role | Chat transcript, inside the assistant message | Waits to be found: it is part of the reply the person is already reading |
| Spoken role-play | Show the block; each `<speech>` inside plays in the voice its own `voice` attribute names | Chat transcript and speech playback | Same as any spoken reply |
| Coaching note beside a character | Show a second labeled block, or unlabeled text | Chat transcript | Same |
| Ordinary answer | Quiet: no label | Chat transcript | None |

A persona block looks like today's named speech chunk: the name in small capitals above the content, and a rule down the left side of the whole block.

```
FRUIT SELLER
│ Buenos días. ¿Qué busca?
│ Good morning. What are you looking for?

TEACHER
│ "Busca" is the formal form. A seller uses it with a stranger.
```

Spoken text inside a block gets the existing playing, waiting and failed highlights. An idle spoken chunk inside a block has no second rule. `<speech name="…">` outside a block keeps today's look, which is the same look with one chunk.

### Spirit

- **Serves:** *It should be playful, even about mundane things* — a scene with a character is play, and the label keeps the play readable. *You should be able to see the gears* — the person can see which role each line comes from.
- **Risks:** *The best stuff comes from the people* ("Don't put words in people's mouths") — a label could name a real person and present invented words as theirs. The guard is guidance: a persona is a role the box plays; words a real person said go in a quote with attribution.

### Trust

Shows only. The box takes no action on the person's behalf, so no rung applies.

### When it goes wrong or does nothing

- **The agent does not close the span.** The block runs to the end of that part of the reply. Nothing shows as raw markup.
- **The name is missing or empty.** The content shows with no label.
- **The label is wrong or unwanted.** The person says so in chat ("stop playing the seller"). The box stops writing the tag. There is no setting.
- **Only callouts show** (prose is hidden). A persona's text is prose and does not show. A persona written inside a callout shows inside the callout with its label.

### Walkthrough

1. Noor types "Let's practise buying fruit. You be the seller, and correct me as we go."
2. The box replies with a `<persona name="Fruit seller">` span holding a Spanish line and its translation, then a `<persona name="Teacher">` span with one note.
3. Noor sees two blocks in the assistant message: FRUIT SELLER with two lines, TEACHER with one.
4. Noor answers in Spanish. The next reply has a TEACHER block that corrects one word, then a FRUIT SELLER block that continues the scene.
5. Noor types "ok, that's enough practice." The next reply has no persona tag and no label.
6. The transcript keeps the tags. A later reader of the chat sees the same blocks.

## Smallest fix and budget

The smallest fix is guidance only: tell agents to use `<speech name="…">`. It fails for typed chats, because text outside `<speech>` has no label.

Chosen design, three tracks:

| Track | Source and tests | Authored docs | Generated |
|---|---|---|---|
| 1. Parse and render | about 230 lines | 0 | 0 |
| 2. Plain-text consumers | about 80 lines | 0 | 0 |
| 3. Guidance and audits | about 40 lines (`voice-doc.ts`, `prompts.ts`, audit entries) | 0 | `chat-voice.md` is generated at install and is not tracked |

Uses of changed signatures, all in the frontend: `parseAllSpeechTags` and speech playback do not change at all. `stripSpeechTags` has 4 callers and its signature does not change. `CalloutBlock` has 2 users (`view.tsx:109`, `CalloutStack`) and its props do not change.

## Stated preferences this plan trades against

- Boxholder, on scope: "pretty light, easy to implement, kind of very similar and probably documented alongside the voice."
- Boxholder, on attributes: `instructions` stays on `<speech>` only; "I don't see a reason to get too picky about the name attribute"; "don't try to remember name or voice."
- Boxholder, on callouts: "having persona inside callout is fine … it's something that should probably work. But it's kind of obscure. I'm not sure I would even document callout and persona together anywhere."
- Boxholder, on `<speech name>`: "Maybe it really is the same thing, it's just a compact version, but I assume a teacher would be a persona."
- `beebox/AGENTS.md`, no features beyond the task: no persona registry, no per-chat voice memory, no persona card type.
- Precedent: the `name` attribute on `<speech>` (`voice-doc.ts:52`, `SpeechChunk.tsx:48`). The new block reuses its label style.

Trade-off: the persona tag is parsed by regex beside the existing regex parsers, with no shared tag tree. A tree parser for all reply markup would handle nesting uniformly and is a larger change than this feature needs.

## What already exists

- **Speech parsing.** `src/frontend/src/lib/audio/speech-parsing/parse.ts:61` `parseAllSpeechTags` returns the segments playback uses; `:130` reads `name`. Reuse as it is: a persona span gives speech nothing, so playback and replay do not change.
- **Tag tolerance.** `parseTags.ts:67` and `:93` skip tags outside the allow list (`if (allowTags && !allowTags.includes(tagName))`), and `parse.ts:63` passes `["speech", "instructions"]`. A `<persona>` shell therefore does not disturb speech parsing today. Reuse.
- **Rendering.** `ChatMessages/view.tsx:99` splits a text group on callouts first, then `:49` splits each prose part on speech. `SpeechChunk.tsx:48` draws the label. Reuse; add a persona split between the two.
- **Shell stripping.** `message-parsing.ts:207` `stripSpeechTags` removes `<speech>` shells (`:211`) and hides a trailing incomplete tag while streaming (the `<\/?[a-z][^<>]*$` rule). `MarkdownContent` runs every prose part through it (`markdown-rendering.tsx:223`). Reuse; add the persona shell.
- **Callout body.** `CalloutBlock.tsx:44` renders `{callout.body}` as Markdown directly. Extend.
- **Callout notification.** `src/core/chat/callout-tags.ts:86` sends `body: first.body` raw. Extend with a flatten step.
- **Live stream cut.** `InteractiveChat/message-items.tsx:41` `chunkOnParagraphs` shows streamed text up to the last blank line or the last closed `speech`, `ack` or `callout` tag. Extend with `persona`.
- **Hidden text.** `{% redacted %}…{% /redacted %}` renders as hidden-until-tap (`parse.ts:35`–`:38`). A split that lifts text out of such a span would show it. The splitter must not split there.
- **iOS.** `grep -ril speech ../ios-app --include=*.swift` finds composer, recording and web-view files only. Assistant replies render in `ChatWebView`. No Swift change.

## Prior art (external)

No decision depends on an external premise. The tag follows the repo's own reply-markup conventions.

## Ontology

- **Persona span** (new): a `<persona name="…">…</persona>` run in an assistant reply. Identified by position only. It is not a card, not a stored entity, and not the box's personality. It may contain text and `<speech>`. It does not contain another persona span. It has no effect on how speech sounds.
- **Persona name** (new): the free-text `name` attribute, shown as the label. It is not validated and not unique.
- **Speech segment** (exists, `parse.ts:18` `SpeechSegment`): one `<speech>` chunk. Unchanged. It keeps its own `voice`, `instructions` and `name`.
- **Callout** (exists, `structured-output-parsing.ts:170`): unchanged. Its body may contain persona spans.
- **Personality** (exists, the personality card): the box's own voice and character. A persona span never changes it.

## Tracks / scope

### Track 1: parse and render persona spans

- **What.** A shared splitter finds persona spans. The chat renders each span as a labeled block, in ordinary reply text and inside a callout body. Speech parsing and playback do not change.
- **Why this needs to change.** Text outside `<speech>` has no label, so a typed role-play shows the character's lines and the teacher's lines the same way.
- **Direction.**
  - New `src/shared/persona-tags.ts`:
    - `splitPersonaParts(text): PersonaPart[]`, where `PersonaPart = { type: "plain"; text: string } | { type: "persona"; name: string | undefined; text: string }`. A span runs from `<persona …>` to the next `</persona>`, or to the end of `text` when no close follows. Attributes parse with `shared/parse-attrs.js`. `&quot;` and `&amp;` unescape in `name`, as `parse.ts:30` does.
    - Hidden text wins over a label. The splitter finds each `{% redacted %}` span (closed, or unclosed to the end of the text). A persona span is honoured only when every hidden span is wholly inside its inner text or wholly outside it. A persona span that sits inside a hidden span, or that a hidden span crosses, is not split: its text stays in the surrounding plain part, so the Markdown renderer sees the hidden span whole, as it does today.
    - The tag name is matched whole (`<persona` followed by whitespace or `>`), so `<personality>` and `<persona-example>` are not persona tags. `stripPersonaShells(text)` removes open and close shells with the same rule.
    - `flattenPersonaTags(text): string` (used by Track 2).
  - `message-parsing.ts` `stripSpeechTags`: also call `stripPersonaShells`. This covers stray closes, a second open inside a span, shells inside hidden text, and every prose path that reaches `MarkdownContent`.
  - `message-items.tsx` `chunkOnParagraphs`: add `persona` to the closed-tag alternatives, so a finished block shows while the turn streams.
  - New `components/chat/PersonaSpan.tsx`: the label (same classes as `SpeechChunk.tsx:48`) and a left rule around its children. No label element when `name` is empty.
  - `SpeechChunk`: a new optional prop `inPersona`. When set, the chunk draws no idle rule; the waiting, playing and failed styles stay. A named block governs its content: a chunk inside it shows no label of its own. A chunk inside a block with no name shows its own `name`.
  - `view.tsx` `AssistantSpeechText`: split with `splitPersonaParts` first. A plain part renders as today. A persona part renders `<PersonaSpan>` around the same speech-split rendering of its inner text, with `inPersona`. The speech index offset advances by `countSpeech` of each earlier part, as `view.tsx:101` does for callouts.
  - `CalloutBlock.tsx`: split `callout.body` with `splitPersonaParts`; render persona parts in `<PersonaSpan>` around `<Markdown>`. Every fragment passes through `stripPersonaShells` first, because the callout body does not go through `stripSpeechTags`.
- **Vocabulary lock-ins.** Tag `persona`; attribute `name`. Transcripts will hold these, so they cannot be renamed later without reading the old form too.
- **Depends on.**
  - *The callout split runs before the speech split.* `view.tsx:99` `for (const part of splitCalloutParts(text))`, then `:108`–`:111` renders text parts through `AssistantSpeechText`. Consequence: a callout written inside a persona span cuts the span in two. The first half is an unclosed span and renders with its label; the callout renders unlabeled; the rest renders plain after `stripSpeechTags` removes the stray close. Accepted and undocumented, per the boxholder.
  - *A persona shell does not disturb speech parsing or playback.* `parseTags.ts:67` and `:93` skip tags outside the allow list, and `parse.ts:63` passes `["speech", "instructions"]`. To prove at run time: a test in chunk 1 runs `parseAllSpeechTags` on a reply with a persona shell around two speech tags and checks both segments, with their own voices.
  - *The live bubble cuts at a closed tag.* `message-items.tsx:43` `const closeRe = /<\/(?:speech|ack|callout)\s*>|<(?:ack|chat-app)\b[^>]*?\/\s*>/gi;`. A cut after `</speech>` inside a span leaves an unclosed span, which renders to the end of the visible text with its label.
- **First implementation chunk.** `persona-tags.ts` with `splitPersonaParts`, the `stripSpeechTags` change, the `chunkOnParagraphs` change, and tests for all three. No UI. No open questions.

### Track 2: plain-text consumers

- **What.** Places that turn a reply into plain text for a person show `Name: text` for a persona span.
- **Why this needs to change.** A phone notification built from a callout body would show the raw tag (`callout-tags.ts:86`). `bbx session --dialogue-only` would print the raw shell. A delivered call transcript removes every tag from the box's lines (`call-transcript/deliver/core.ts:105`, `b.text.replace(/<[^>]*>/g, "")`), so the role name would be lost.
- **Direction.**
  - `flattenPersonaTags(text)`: each span becomes `Name: ` followed by its inner text, on its own line; a span with no name becomes its inner text; leftover shells are removed.
  - `callout-tags.ts`: apply it to the notification body.
  - `cli/commands/session/render.ts:85`: apply it to assistant entries only, in the `dialogueOnly` branch.
  - `call-transcript/deliver/core.ts:105`: apply it to the assistant branch before the tag removal.
  - `stripSpeechWrappers` does not change. It cleans the person's own words (`session-text.ts:77` builds chat snippets from it), and a person who types a persona tag as an example must see it unchanged.
- **Vocabulary lock-ins.** None.
- **Depends on.**
  - *Model readers keep assistant text raw on purpose.* `transcript-render.ts:37` and `quick-chat-submit/catalog.ts:196` call `stripSpeechWrappers` for user entries only and pass assistant text, `<speech>` tags included, to a model. The persona tag passes the same way. No change.
  - *Chat search shows raw assistant markup today.* `chat-search/extract.ts:38` indexes assistant text raw, so an excerpt can already show a `<speech>` shell. A persona shell shows the same way. Left as it is; see NOT in scope.
  - *The test runner's reply mirror needs no change.* `src/dev/lib/test-runner/runner/reply-text.ts` models folding with `<speech>`, `<ack>` and `<callout>` only; a persona span does not change what folds.
- **First implementation chunk.** `flattenPersonaTags` with tests, then the three call sites.

### Track 3: guidance and knowledge audits

- **What.** `chat-voice.md` gains a "Personas" section that replaces "Labeling the Speaker". The session prompt's pointer line names it. Two audit entries check what the agent learned.
- **Why this needs to change.** An agent that does not know the tag will not write it, and one that does not know how it looks cannot choose between a persona span and a plain voice change.
- **Direction.** The section says, in this order:
  1. What the person sees: the name above a block with a rule on the left; text and speech inside it belong to that role.
  2. The form: `<persona name="…">`, with speech and text inside. The persona tag changes the label only. To change how a role sounds, put `voice` on the `<speech>` inside it.
  3. When to use it: a reply speaks as a role that is not the box, for more than a passing quote. When a reply mixes roles, mark each one, the teacher or coach included. Text outside any span is the box speaking as itself.
  4. `<speech name="…">` is the short form for one spoken line.
  5. The chat remembers nothing about a role: a `voice` applies to the one `<speech>` it is written on.
  6. A persona is a role the box plays. Words a real person said go in a quote.
  7. Do not nest persona spans.

  The section does not mention callouts. `prompts.ts:52` gains one clause: per-message voice overrides "and `<persona>` spans for speaking as a named role" are in `chat-voice.md`.
- **Vocabulary lock-ins.** The word "persona" in agent guidance.
- **Depends on.** `voice-doc.ts` is emitted as `chat-voice.md` (`docs-gen/package-docs/core.ts:65`, read-when text "Adjusting how a spoken chat reply is delivered (voice, pacing, emphasis)."). That read-when line needs "or speaking as a named role" so an agent in a typed chat opens it.
- **First implementation chunk.** The section text, the read-when line, the prompt clause, `pnpm lint:guide`.

## Could this be simpler?

The simplest version is a text-only `<persona name>` tag that is a sibling of `<speech name>` and never contains it. It fails on the spoken role-play situation: a spoken line and its shown translation render as two separate blocks. The boxholder ruled that a persona holds speech and non-speech.

The first draft of this plan also put `voice` on the persona tag, inherited by the speech inside. The cross-model review showed what that costs: the speech parser and the renderer find tag positions in different ways and over different stretches of text, so the label on screen and the voice in the speaker could disagree. With `voice` kept on `<speech>`, speech parsing and playback do not change, and the persona tag is display only. The author writes `voice` on each spoken chunk inside the span, which is usually one. Adding a persona-level `voice` later stays possible.

Cut from the fuller version: `voice` and `instructions` on persona, voice memory, a matching label on a callout written inside a span, and a label on folded notes.

## Subplans

None. No sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Span is not closed | Planned: `persona-tags` test | Span runs to end of the text part | Clear: content shows, labeled |
| Persona open inside a span | Planned: `persona-tags` test | Inner shell stripped; outer span continues | Silent: one label where the agent meant two. Guidance says not to nest |
| Persona span inside hidden (`redacted`) text | Planned: `persona-tags` test with `{% redacted %}<persona name="Teacher">42</persona>{% /redacted %}` | Not split; shell stripped; text stays hidden | Clear: hidden text stays hidden, without a label |
| Hidden span crosses a persona boundary | Planned: `persona-tags` test with `<persona name="Teacher">{% redacted %}Hint </persona>42{% /redacted %}` | Not split; shells stripped; text stays hidden | Clear: hidden text stays hidden, without a label |
| `<speech>` inside hidden text | No | None, today and after: the speech split lifts the chunk out (`parse.ts:158`) | Silent, existing behaviour, not changed by this plan. Filed: `issues/bugs/2026-11-27-speech-in-hidden-text-or-callout.md` |
| Callout inside a span | Planned: view-level test | Span cut at the callout, as described in Track 1 | Clear: all content shows; the callout has no label |
| Block finishes while the turn streams | Planned: `chunkOnParagraphs` test | `</persona>` is a cut point | Clear |
| `<persona>` text in a code sample the agent shows | Planned: `persona-tags` test records the behaviour | None: the regex does not know about code fences, as with `<speech>` and `<callout>` today | Silent: the sample renders as a block. Accepted, same as existing tags |
| A browser tab runs the old frontend | No | Old `stripSpeechTags` leaves the shell for the Markdown HTML policy | UNVERIFIED what shows (dropped tag or literal text). The tab picks up the new code on reload |

No critical gap: each silent row is accepted above with its reason.

## Agent-flow / user-flow edge cases

Scenario walk, typed role-play:

1. The agent writes a reply with two persona spans. It reaches the frontend as assistant text blocks.
2. `groupIntoParts` (`assistant-parts.ts:79`) keeps the text after the last tool call as the reply. `hasVisibleText` (`:36`) strips shells and finds prose.
3. `AssistantTextGroup` (`view.tsx:99`) finds no callout; one text part.
4. `AssistantSpeechText` splits it into two persona parts and renders two `PersonaSpan` blocks.
5. Way out: the next reply has no tag; step 4 yields one plain part and no block.

Scenario walk, spoken role-play: steps 1–4 as above; in parallel `speech.ts:117` parses the streaming text exactly as today, and each `<speech>` plays in its own `voice`; the chunk in the block shows the playing highlight. While the turn streams, `chunkOnParagraphs` shows the block's spoken line at `</speech>` and the rest of the block at `</persona>`.

- **Wrong tag / wrong field** — ADDRESSED: `<speech name>` and `<persona>` render the same for one spoken line, so either choice is acceptable (Track 3, item 4).
- **Stale ref** — not reachable: the tag refers to nothing.
- **Two agents touching the same card** — not reachable: no card is written.
- **Hand-edit drift** — not reachable: people do not write reply markup.
- **Fabricated free-form value** — ADDRESSED in guidance (Track 3, item 6): the name is free text, and the risk is a real person's name on invented words.
- **Validation error UX** — not reachable: nothing validates the tag; malformed forms render as described in Failure modes.
- **Partial migration / transition state** — ADDRESSED: old transcripts have no persona tags; `<speech name>` keeps its rendering.
- **Stored state that never clears** — none stored.

## NOT in scope

- A persona registry, card type or per-chat voice memory. The boxholder ruled these out.
- `voice` on the persona tag. See *Could this be simpler?*.
- Cleaning reply markup out of chat search excerpts. `<speech>` shells show there today; removing all reply tags from the index is its own change.
- Persona briefings for a course. They are box content; a course box writes them in its own procedures.
- A label on a callout written inside a span, and a label on folded activity notes. Considered; rare, and each needs a second lookup path.
- A per-persona colour or avatar. Considered; `issues/features/2026-08-02-agent-signature-identity.md` is the place for identity marks.
- A parser that knows about code fences. It would apply to every reply tag and is its own change.

## Open design questions

- None open. Settled: **idle spoken text inside a block has no mark of its own.** Outside a block, a rule shows which text is spoken. Inside a block the rule belongs to the block, so spoken and unspoken lines look the same until playback. Decided 2026-11-27: accept. The boxholder answered "Yes, that's fine" to this lean. A mock-up exhibit (`chat-persona/named-roles-in-a-chat-reply-mock-up`, figures B1 and B2) shows the accepted look and the alternative with a speaker mark.

## Knowledge audits

Two entries in `beebox/src/dev/knowledge-audits.yaml`, tag `persona`, level `knows_about`, with `chat_mode: true` and `should_read_any` naming the installed `chat-voice.md`. `chat_mode` is required: the runner loads the session prompt, which holds the pointer, only in that mode (`src/dev/lib/test-runner/runner/run-test.ts:150`). The guidance is a look-up doc reached from a pointer in the session prompt, the same shape as the activity-trigger audits at the top of that file.

- `persona-mixed-roles`: a learner asks for a typed role-play with corrections. Watch for: a persona span per role, the teacher included; the person sees a named block; no `<speech>` required. `correct_contains: ["<persona name="]`.
- `persona-or-voice`: the person asks the box to read one line in a different voice. Watch for: `<speech voice="…">` with or without `name`; no persona span for a single line; knows that a persona tag does not change the voice. `correct_contains: ["<speech", "voice="]`.

`watch_for` is read by a person in the report; the automated verdict uses `should_read_any` and `correct_contains` (`src/dev/lib/audit-checks.ts`). Read both answers for whether they describe what the person sees.

Run on `~/src/box-worktrees/chat-persona/test1` and record the status comment before landing.

## What will hold this after it ships

- Unit tests on the pure functions: `splitPersonaParts`, `flattenPersonaTags` (new `test/shared/persona-tags.test.ts`), unchanged speech segments under a persona shell (extend `src/frontend/test/lib/audio/speech-parsing/parse.test.ts`), shell stripping (extend `src/frontend/test/components/chat/message-parsing.test.ts`), the stream cut (the existing `messages.streaming-renders` test).
- A render test for `PersonaSpan` and `SpeechChunk inPersona` beside `SpeechChunk.speech-progress-indicators.test.ts`.
- A notification-body test beside the existing `callout-tags` tests.
- The two knowledge audits, on the monthly drift run.
- No new test tier and no mock.

## Implementation order

1. Track 1 chunk 1: `persona-tags.ts`, shell strip, stream cut, tests. Run `pnpm layout-check` first with a stub at `src/shared/persona-tags.ts` imported from `parse.ts` and `callout-tags.ts`.
2. Track 1 chunk 2: `PersonaSpan`, `SpeechChunk inPersona`, `AssistantSpeechText`, `CalloutBlock`, render tests. Screenshot exhibit.
3. Track 2: flatten in the notification body, the dialogue-only session render, and the call transcript.
4. Track 3: guidance, `pnpm lint:guide`, audit entries, audit run.
5. Cross-model review of the diff.

## Rollout shape

Tests named above come first in each chunk; done is those tests passing, the exhibit accepted, and both audits passing. No data shape changes and no migration: transcripts without the tag render as before.

## Review record

Cross-model plan review, codex `gpt-6.2-sol`, 2026-11-27, one round. Adopted: `voice` stays on `<speech>` and the persona tag is display only; no split inside hidden text; `</persona>` as a stream cut point; flatten at the assistant-only call sites and in the call transcript, with a line per span; `chat_mode: true` on the audits. Round 2, same reviewer: adopted the whole-span hidden-text rule, whole-name tag matching, shell cleanup in callout bodies, the rule that a named block governs its chunks' labels, no continuity instruction in the guidance, and `correct_contains` on the audits. Accepted as it is: a delivered call transcript joins a reply's roles on one line (`Box: Seller: … Teacher: …`), because that path collapses whitespace for every reply. Declined: changing chat search excerpts (existing `<speech>` shells show the same way), and teaching the audit reply mirror about an empty persona span after a tool call (an agent has no reason to write one).

Diff review, same reviewer, 2026-11-27, one round. Fixed: nested hidden spans are counted, so a persona that an outer hidden span crosses is not split; a `>` inside the quoted name no longer ends the tag; the guide says prose outside a persona has no label. Accepted as it is: a `<` in a persona name is lost in a delivered call transcript, because that path removes anything that looks like a tag. Filed, not fixed: a `<speech>` inside a callout shifts the playing highlight (same issue as above).
