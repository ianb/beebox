---
title: "Action buttons in any card"
status: implemented
workstream: card-action-buttons
issues:
  - ../../../issues/closed/features/2026-12-06-action-buttons-in-any-card.md
---
# Action buttons in any card

A Markdoc tag, `{% button %}`, puts a button in any Markdown card body. A press
sends one message into the chat beside the card, marked as coming from that
card. The place's chat openers become the same kind of message, so openers and
card buttons share one markup, one send path, and one transcript display.

**Issues addressed:** `issues/features/2026-12-06-action-buttons-in-any-card.md`.
Searched the queue for `button`, `opener`, `card-message`, `quick reply`, and
`reportActivity`: related but separate are
`issues/closed/features/2026-09-08-agent-show-card-action.md` (the agent shows a card;
the agent-open-card workstream builds it) and
`issues/features/2026-08-30-chat-input-everywhere.md`. No duplicate.

## Design

### Situations

- When Juni is working through a chemistry lesson card and finishes the
  stoichiometry section, I want to say so with one tap, so the tutor moves on
  without me composing "ok I'm done with that part".
- When an exercise card asks a multiple-choice question, I want to tap my
  answer, so the tutor checks it and replies with the card as context.
- When Priya opens an empty chat in the Garden place, I want the place's
  openers to start the conversation, and to see later that the first message
  came from the place's suggestions, not from my own typing.
- When Tomas has a half-written message in the composer and taps a lesson's
  "Next" button, I want the button to send and my draft to stay, so I don't
  lose what I was writing.
- When I read a published lesson page on the web, I do not want a button that
  pretends to work. There is no chat there.
- When I tap "Check my answer" a second time by accident, I do not want a
  second message.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Lesson section done | Act on tap | The lesson card, in the workspace beside the chat or embedded in the transcript | Waits to be found: the button sits in the card |
| Answer choice | Act on tap | The exercise card | Waits to be found |
| Opener | Act on tap | Empty chat, and the place page's "Start something" | Waits to be found |
| Draft in composer | Act on tap; draft untouched | Any card beside the chat | Waits to be found |
| Published page | Show, inert | Published HTML | Background: a disabled button |
| Second tap | Quiet | The same button, now marked sent | None |

The press is the person's own act, so it sends at once (boxholder decision:
no prefill). The message goes to the conversation selected in the workspace
the card is shown in: `PlaceChatContext` wraps that workspace and its
transcript (`InteractiveChat/view.tsx:297`). A course lesson opened beside a
Garden chat sends to the Garden chat; the ref tells that agent which card the
press came from, and it can read the card. The press does not switch or start
a chat: opening the course's own chat stays the landmark's job. When the
selected conversation is a fresh one, the press starts its first turn, as a
typed first message would. Outside that
provider (standalone pages such as the box screen) there is no chat, and the
button is inert.

### Spirit

- **Serves:** "Feedback is everywhere, and it's not all commands" — a tap on
  the card is feedback in place, at the moment it applies.
- **Risks:** "You should be able to see the gears" — a message the person did
  not type could look like words put in their mouth. Guard: the transcript row
  says it came from the card, with a link back. The button may send more than
  its label ("Done" sends "I finished the stoichiometry section"), but nothing
  is hidden: the transcript row shows exactly the text the agent receives, and
  the button's hover text shows it before the press (boxholder, 2026-12-06:
  "it should be transparent, showing the user the same thing the agent
  sees"). Any future state a button sends goes the same way: visible in the
  row.

### Trust

Shows a button; takes no action until the person presses it. The press sends
a message as the person, which is the same rung as typing it. The agent's
reply follows its ordinary rules: a `<card-message>` asks nothing the person
could not have typed. No learned trust is stored.

### When it goes wrong or does nothing

- **No chat to send to** (a standalone page, a published page): the button
  renders disabled, with a title saying it works beside a chat.
- **Not in a card** (a button tag in the agent's own chat reply, a commit
  message): disabled, titled "Buttons send from cards".
- **The conversation cannot send yet** (still resolving, or the box refuses):
  the press is refused with the same toast the composer would give, and the
  button stays ready.
- **The agent is busy:** the message queues, as a typed message does.
- **Second press:** nothing. A press latches the button at once (pending),
  and it shows sent (a check mark) once the box accepts or queues the
  message. Reloading the page re-arms it; that is the boxholder's decision
  (memory only). Two buttons with the same words in one card are separate
  buttons.
- **The box refuses the message** (a 409 while another send takes the turn,
  a network failure): the refusal toast shows, the message sits in the chat's
  failed-sends list with Retry, as a typed message does, and the button says
  "Not sent: use Retry in the chat". It does not re-arm: a lost response may
  hide a message the box already has, and Retry reuses the same message id,
  which the box deduplicates; a fresh press would not.
- **Nothing was sent** (no conversation yet, the chat disabled): toast, and
  the button stays ready.
- **Malformed tag** (blank label, even with a `message=`): `bbx validate`
  and card lint report it, and the renderer shows the button disabled.

### Walkthrough

1. The tutoring agent writes `Lesson 3.doc.card` with
   `{% button %}I balanced it{% /button %}` under an exercise.
   
2. Juni opens the lesson beside the course chat. The card body renders through
   `Markdown` (`src/frontend/src/components/Markdown/body.tsx`); the tag
   becomes a `CardButton` component.
3. Juni taps it. `CardButton` latches pending and calls the chat's
   `sendFromCard` from `PlaceChatContext` with the text and the card path.
   The chat dispatches a fresh typed emission; the composer is untouched.
   The receipt comes back `sent` and the button shows a check mark.
4. The assembler (`src/frontend/src/input/targets/chat-assemble.ts`) writes
   `<typed local-time="…"><card-message ref="/_content/courses/Chem.attach/material/Lesson 3.doc.card">I balanced it</card-message></typed>`.
   The server adds `user="Juni"` as for any typed message.
5. The transcript shows Juni's row with "I balanced it" and a small line,
   "from Lesson 3", that opens the card.
6. The agent reads the card-message as Juni's words with the lesson card as
   context, opens the card to see the exercise if needed, and replies.

## Smallest fix and budget

Smallest fix: a `{% button %}` tag whose press writes its text into the
composer and sends, as openers do today. It fails the boxholder's decisions:
the agent could not tell the press from typing, and the transcript could not
show where it came from.

Chosen design, as tracks A–F below. Estimate (additions plus deletions):

- Source and tests: about 750 (source ~420, tests ~330).
- Authored docs: about 120 (this plan excluded).
- Generated output: about 30 (the box's generated docs, if any refresh).

Signature spread: `PlaceChat.sendOpener` has two readers
(`src/frontend/src/components/PlaceView/view.tsx`,
`src/frontend/src/components/chat/everywhere/InteractiveChat/view.tsx:273-278`).
`onSendOpener` threads through `messages.tsx`, `EmptyChat.tsx`,
`ChatOpeners.tsx`, `view.tsx`. `Emission` gains one optional field; its
constructors are `createTypedEmission` and the voice constructor in
`src/frontend/src/input/emission.ts`, and its stored form is the zod
`emissionSchema` in
`components/chat/conversation/use-bound-emission/pending-sends.ts:50-68`.

## Stated preferences this plan trades against

- Boxholder decisions (2026-12-06, recorded in the issue): a press sends; the
  message is the person's but visibly from the card; openers and card buttons
  share one markup and one display; a second press does nothing, tracked in
  memory; plain Markdown, no view.
- The opener design (plan:landmark-arrival, Track A) sent an opener through
  the composer, so it carried staged attachments and selections and was
  refused while a draft existed (`opener-send.ts`). This plan changes that:
  an opener, like a card button, sends exactly its own words and leaves the
  draft alone. Reason: one mechanism for both (boxholder decision), and a tap
  on a quiz answer refused because of an unrelated draft is the wrong failure.
- Openers keep their existing latches: once-only on an empty chat, and
  standing on the place page, where they re-arm after the chat's turn
  (`ChatOpeners.tsx`, `latchAfterChatChange`). Standing openers are repeated
  actions ("Log a harvest"); the boxholder's second-press rule was stated for
  card buttons. The boxholder then made repetition an option (`repeat=true`),
  which is what a standing opener already is; a pending press stays latched
  across a busy change.
- Memory "Minimize invented concepts": the marker nests inside the existing
  `<typed>` shell, the way `<user-selection>` does, instead of adding a fourth
  shell tag that nine readers would have to learn.

## What already exists

- **Markdoc tag table**, `src/shared/markdoc-config/tags/core.ts:311-323`
  (`export const markdocConfig: Config = { tags: { quote, source, … } }`).
  Reuse: add `button` beside `todo`. The `todo` transform flattens its text
  with `flattenNodes(node.children).text` (`core.ts:227`); reuse for the
  label text a press sends.
- **Markdown component map**, `src/frontend/src/components/Markdown/body.tsx:327-329`
  (`RedactedInline: cast(RedactedInline)`, `TodoInline: cast(TodoInline)`).
  Reuse: add `CardButton`.
- **The body's card**, `src/frontend/src/lib/markdown-render.ts:32-33`
  (`/** The card whose body this is … null outside a card body. */ cardPath`),
  and `basePath` ("The document's own path"). `cardPath` is set only when a
  caller passes `card` (`body.tsx:410`); most card renderers pass only
  `basePath={data.path}` (e.g. `renderers/markdown.tsx:14`). The button reads
  `cardPath ?? basePath`. Chat narration passes `basePath={undefined}`
  (`components/chat/markdown-rendering.tsx:239`), so a button there has no card.
- **The chat beside a card**, `src/frontend/src/components/openers/place-chat.ts:24-35`
  (`export const PlaceChatContext = createContext<PlaceChat | null>(null)`),
  provided around the whole workspace, transcript included
  (`InteractiveChat/view.tsx:297`). Reuse: rename its send member and widen
  the doc comment from "place page" to "any card".
- **Opener send**, `InteractiveChat/actions.ts:123-131`: `inputStore.set(text); handleSend();`
  after `openerSendDecision`. Replaced by `sendFromCard`.
- **Direct emission dispatch**: `submitTypedDraft`
  (`src/frontend/src/components/chat/conversation/typed-submit.ts:21-44`)
  shows the contract: `const dispatch = opts.capture()`, `dispatch(emission)`,
  and `dispatch.release()` when nothing was sent. `sendFromCard` follows it
  with a fresh `createTypedEmission`.
- **Wire assembly**, `src/frontend/src/input/targets/chat-assemble.ts:141`
  (`wrapped = \`<typed${attrs}>${body}</typed>\``). Selections fold into the
  body as `<user-selection>` children (`chat-assemble.ts:129-139`); the
  card-message wraps the body the same way. Escaping reuses `escapeAttr` and
  `escapeText` (`src/frontend/src/lib/selection/serialize.ts:63-68`).
- **Server attribution**, `src/webapp/routes/chat/helpers.ts:232-237`: matches
  `^(<(?:typed|speech|external-input)\b)` and adds `user=`. Unchanged: the
  outer shell is still `<typed>`.
- **Transcript display**, `src/frontend/src/components/chat/user-message-text.tsx:64`:
  one regex for inner markers (`send-message`, `user-selection`, `unsure`).
  Extend with `card-message`.
- **Plain-text readers**, `src/cli/lib/session-text.ts:52-71`: drops
  `<user-selection>` and unwraps `<unsure>` for chat titles, retros, and
  `--dialogue-only`. Extend: unwrap `<card-message>` to its text.
- **Agent prompt**, `src/core/chat/session/prompts.ts:60` lists what a user
  message may carry. Add `<card-message>`.
- **Published pages**, `src/publish/prepare/core/markdown.ts:50-58`: a `Task`
  becomes a disabled checkbox; any other capitalized component throws
  `bundlePolicyError`. Add `CardButton` → disabled `<button>`.
- **Landmark path for openers**: `LandmarkPayload.path`
  (`src/webapp/trpc/routers/landmarks/payload.ts:33-34`), returned by
  `landmarks.forDir` (`landmarks/router.ts:121-153`), which both opener
  surfaces already read (`InteractiveChat/shell.tsx:86-88`,
  `PlaceView/view.tsx:169`).

## Prior art (external)

No design decision depends on an external premise beyond Markdoc's own tag
API, which this codebase already uses for eight tags. Chat "quick reply"
buttons (Slack Block Kit actions, Telegram inline keyboards) are the familiar
pattern: a labeled button sends a fixed payload. Evaluated only; nothing
adopted.

## Ontology

- **card button** (new): a `{% button %}` tag in a Markdown body. Identified
  by its card path, index in the card, and text. Not a link: it never navigates. Points at
  the card it sits in.
- **label** (new): the tag's children, flattened, shown on the button.
- **message** (new attribute, optional): the text the press sends; absent,
  the label. Shown in the transcript row, and on hover before the press.
- **card message** (new): a person's chat message sent by pressing a card
  button or an opener. On the wire,
  `<card-message ref="/<card path>">text</card-message>` inside the
  `<typed>` shell. Not a fourth shell: delivery semantics (no voice reply,
  attribution) stay those of `<typed>`. Points at the card.
- **opener** (existing, `LandmarkPayload.openers`, `payload.ts:63-66`): now
  sent as a card message whose ref is the landmark card.
- **PlaceChat** (existing, `place-chat.ts:24`): "the chat a card is shown
  beside". Member `sendOpener` becomes `sendFromCard`.
- **pressed set** (new, client memory): buttons pressed in this page load,
  keyed by box, card path, index, and text; each pending, sent, or failed. Not
  persisted.

## Tracks / scope

### Track A — the `button` tag

- **What:** Markdoc schema for `{% button message="…" %}label{% /button %}`.
  `message` is optional; absent, the press sends the label.
- **Why:** cards have no way to carry an action today. `message` lets a short
  label say more about what was done ("Done" → "I finished the stoichiometry
  section"); the boxholder asked for it (2026-12-06), with the rule that the
  person sees what the agent sees (Design, Spirit).
- **Direction:** in `core.ts`, a `button` schema with
  `attributes: { message: { type: String } }`. `validate`: error
  `button-empty` ("{% button %} needs a label") when the flattened label is
  blank, and `button-blank-message` when `message` is present but blank.
  `transform`:
  `new Tag("CardButton", { label, text, index, block: !node.inline, repeat? }, [])`,
  where `label` is the flattened, trimmed label, `text` is the trimmed
  `message` or else `label`, and `index` is the button's document-order
  occurrence in the transform pass (Markdoc gives a tag its lines but no
  column, checked). `repeat=true` (Boolean attribute) lets each press send
  again once the last one settled. One component
  name for inline and block (`see-also` precedent, `core.ts:273-280`).
  `label` comes from a small flattener of its own over the inline nodes: text
  and inline code content, soft breaks as spaces; markup (bold, links) keeps
  only its words. The button renders `label` as plain text, not the
  children, in the app and on published pages, so a link inside a label never
  navigates. When `text` differs from `label`, the button's `title` is
  `text`. Two `Next` buttons on one line get separate indexes.
- **Vocabulary lock-ins:** tag `button`, attributes `message`, `repeat`,
  `action` (`send`, `log`) and `data`, component `CardButton`, activity
  kind `pressed`.
- **Depends on:** `flattenNodes` returns `{ text }` for a node list
  (`core.ts:227`, `flattenNodes(node.children).text`). Markdoc reports
  `validate` results through `bbx validate` (`core.ts:51-53`, the module
  comment; verify by test in chunk 1).
- **First chunk:** schema, transform, validation, and a shared test
  (`test/shared/markdoc-config.button.test.ts`) for the flattened text
  (`**Next**` sends `Next`), `message` overriding it, line and column, both
  blank errors, and an undeclared attribute (`label=`) reported by Markdoc's
  own `attribute-undefined`.

### Track B — `card-message` on the wire

- **What:** `Emission.fromCard?: { ref: string }`; the assembler wraps the
  body.
- **Direction:** `createTypedEmission` accepts `fromCard`. The stored
  `emissionSchema` (`pending-sends.ts:50`) gains
  `fromCard: z.object({ ref: z.string() }).optional()`; zod strips unknown
  keys, so without it a failed press retried from the failed-sends list
  would go out as plain typed text. In
  `assembleChatMessage`, when `emission.fromCard` is set:
  `body = \`<card-message ref="${escapeAttr(ref)}">${escapeText(text)}</card-message>\``
  (selections are empty for a card message: it never reads the draft).
  The ref is box-relative with a leading `/`, as `<user-selection ref>` is in
  the agent prompt (`prompts.ts:109`).
- **Depends on:** `escapeAttr`/`escapeText` exported from
  `lib/selection/serialize.ts` (already imported by `chat-assemble.ts:17`).
- **First chunk:** emission field, schema field, assembly; a case in
  `src/frontend/test/components/chat.emission-assemble.test.ts` (text with
  `&` and `<`, a ref with `"`), and a pending-sends round trip keeping
  `fromCard` (an older row without it still parses).

### Track C — `sendFromCard` and openers

- **What:** one send function for buttons and openers.
- **Direction:** in `actions.ts`,
  `handleSendFromCard({ text, cardRef }): Promise<CardSendOutcome>` with
  `CardSendOutcome = "sent" | "refused" | "failed"` ("refused": nothing
  dispatched; "failed": dispatched, receipt rejected). Refuse (toast) when
  `sendDisabledReason` is set. Otherwise `captureEmissionDispatch()` (it
  throws `ConversationNotReadyError` while the conversation resolves,
  `use-bound-emission/hook.tsx:101-104`: caught, toast, refused), dispatch
  `createTypedEmission({ text, images: [], files: [], selections: [], fromCard: { ref: cardRef } })`
  (a synchronous throw: `release()`, toast, refused), then await the receipt:
  `disposition: "rejected"` (`hook.tsx:135-160`; a 409 resolves this way,
  it does not reject) is failed, with the receipt's reason in a toast;
  anything else is sent. The rejected row also lands in the failed-sends list
  with Retry (`hook.tsx:201-207`).
  `openerSendDecision` loses its draft and in-flight rules (they protected the
  composer, which this path no longer touches); it keeps the disabled rule.
  `PlaceChat.sendOpener` → `sendFromCard`. The opener surfaces pass the
  landmark path: `useChatBinding` returns `landmarkPath`; `PlaceView` passes
  `payload.path`. `ChatOpeners` keeps its once-only and standing latches,
  and latches on press, re-arming on "refused".
- **Resend of an undelivered card message:** `useUndeliveredVerbs.resend`
  (`InteractiveChat/undelivered-verbs.ts:34-46`) builds a fresh typed
  emission from `originalDisplayText(entry)`. When the typed body is exactly
  one `<card-message>` (Track E's parser, whole-body match), it sends the
  decoded text with `fromCard`, so a resent press is still a card message.
  Mixed prose keeps the existing path.
- **Depends on:** `captureEmissionDispatch` is in `ChatActionsOpts`
  (`actions.ts:69`). A dispatch throws synchronously or returns a receipt
  (`typed-submit.ts:36-41`).
- **First chunk:** the function, the opener rewiring, updated opener tests.

### Track D — `CardButton` and the pressed set

- **What:** the React component.
- **Direction:** `components/Markdown/CardButton.tsx`. Reads
  `useMarkdownRender()` (`cardPath ?? basePath`) and
  `useContext(PlaceChatContext)`. The card comes from a new explicit
  `MarkdownRender.sendsFrom: string | null`, set by a `sendsFrom` prop that
  only card-body renderers pass; `basePath` stays for link resolution, so a
  place's intention line or a commit body has no send surface. The pressed set
  is a module store
  (`useSyncExternalStore`) keyed by box slug, card path, index, and text,
  so two same-worded buttons in one card are separate and another box's card
  at the same path is not affected. Each key is `pending`, `sent`, or
  `failed`; a press refused before dispatch deletes it. A pure `cardButtonState({ cardPath, chat, text, press })`
  returns `ready`, `pending`, `sent`, `failed`, `no-card`, `no-chat`, or `empty`, and is
  what the test checks. Renders the shared `Button`
  (`intent="secondary" size="sm"`), inline or in a block wrapper. Inside the
  button, after the label: a small spinner while `pending` (dispatched, no
  receipt yet), a check mark once `sent` (the box accepted or queued it), and
  a warning mark when `failed` (boxholder, 2026-12-06: "a check … once it's
  truly been sent, and some waiting indicator until then"). Each state also
  has an accessible name ("Sending", "Sent", "Not sent: use Retry in the
  chat"). The disabled reason is its `title`. Not disabled by chat
  busy: a press while the agent works queues, like typing.

- **First chunk:** component, store, state function and its test.

### Track E — transcript and plain-text readers

- **Direction:** `UserMessageText` matches
  `<card-message\b([^>]*)>([\S\s]*?)<\/card-message>`; renders the decoded text
  and, after it, a small muted line "from <card name>" (`displayName(ref)`).
  The line is a button that opens the card through `useWorkspace().open`,
  as the trigger notice's "Open <card>" does
  (`InteractiveChat/TriggerNotice.tsx:13-19`), so no callback is threaded
  through the user-row components. The target is built from the decoded
  literal path (leading `/` dropped once) with `cardTarget`, not through the
  Markdown href resolver, which reads `#` as a fragment
  (`lib/view-url.ts:162`). `session-text.ts` unwraps the tag to its text, so
  a chat started by an opener is titled by the opener's words; the unwrapped
  body is XML-decoded (`Read &amp; try` → `Read & try`).
- **Accepted:** a person who types a literal `<card-message ref=…>` gets the
  "from" line too. That is the owner forging their own message, the same as a
  typed `<user-selection>` today.
- **First chunk:** parsing helper (pure, tested), display, CLI unwrap with a
  test.

### Track F — published pages and agent knowledge

- **Direction:** `lowerComponent` turns `CardButton` into
  `<button type="button" disabled>` with its children. Agent guidance:
  `prompts.ts` (how to read a `<card-message>`), `box-docs/markdown.md`
  (a "Buttons" section: syntax, when to use, cards only, no chat on published
  pages), `box-docs/publishing.md:109` (buttons render disabled), the
  courseware skill (buttons in lesson and exercise material; answer choices,
  "check my answer", "done").

### Track G — `action="log"`: a press that logs and sends nothing

Boxholder (2026-12-06): a button can log a structured event instead of
sending a message; "each button action needs a type"; sequencing (log and
send in one press) is not useful. The kind is a new activity verb,
`pressed`; the author's own category goes in `data`.

- **What the person sees.** The same button, spinner, and check. The button
  sends no chat message. The agent sees the press in the next message's
  `<activity entries="N">` count and reads it with `bbx chat activity`. An
  armed trigger evaluates it through the existing path once activity settles
  (`docs/box/triggers.md`) and can answer in the chat; that is the trigger's
  doing, wanted, not the button's. The hover text
  shows what is logged ("Logs: drink water, ml 250"), so the person can see
  what the agent will see (the transparency rule for `message=`).
- **Tag.** `action` attribute, `send` (default) or `log` (Markdoc `matches`).
  `data` attribute, an object (Markdoc `Object` type), only with `log`.
  Validation: `message=` with `log` and `data=` with `send` are errors
  (`button-message-on-log`, `button-data-on-send`). The transform passes
  `action: "log"` and `data` to `CardButton` only when set. The transform
  runs the same checks as `validate` (cards render without validating): an
  unknown `action`, either wrong pairing, or an entry too big for one log
  line renders the button inert ("This button's markup has an error"),
  never falling back to a send.
- **Entry.** `{ card: <sendsFrom>, kind: "pressed", detail: <label>,
  activity: { button: <label>, data?: <data> } }`, with `via` set to the
  companion-pane card when the button renders under another card, as
  `useCardActivityReporter` does (`lib/activity/scope.tsx:58`).
- **Kind.** `pressed` joins `ACTIVITY_KINDS` (`shared/card-activity-kinds.ts`)
  as the most consequential verb: the person chose to tell the box something.
  Views may report it too. The view guide's kind list (`core/views/doc/core.ts:259`)
  and the chat prompt's activity paragraph name it.
- **Receipt.** The page queue (`lib/activity/page-queue.ts`) is best-effort:
  batched, no per-entry answer, a batch dropped after a minute of failures
  (boxholder, 2026-11-13). A check needs a real answer, so a log press calls
  `activity.record` itself with one entry, built and scoped at click time,
  with a 30 s timeout. It does not flush the queue first: a flush can
  resolve on timeout with a write in flight, so it buys no real ordering,
  and a press landing a moment before a queued scroll costs nothing (review,
  2026-12-07). `recordActivity` returns the count written
  (`core/activity/log.ts:121`): 1 is logged (check); 0 is not logged (toast,
  the button re-arms). A thrown or timed-out request is uncertain: the write
  may have landed. The button shows "!" with "Couldn't confirm it was
  logged" and stays pressable, so the person decides whether to press again
  (a duplicate-free retry would need an event id and server dedup; not
  built).
- **Where it works.** It needs the chat's activity scope
  (`ActivityScopeProvider`, `InteractiveChat/shell.tsx:328`); without it the
  button is disabled, "Open this card beside a chat to use its buttons", the
  same state as a send button with no chat. At click time the scope must
  carry a `chat` (session id) or a `pendingChat` (a new conversation's key,
  read once the first send binds it); a scope with neither refuses the press
  with a toast and re-arms (review: provider presence alone is not enough).
  The press goes through `PlaceChat.logFromCard`, which also refuses while
  the chat cannot send (`sendDisabledReason`, the readiness a send checks),
  so a press during a conversation switch does not land in the conversation
  still on screen (diff review, 2026-12-07). The server keeps a `pressed`
  line whole or refuses it (`serializeLine`), so the check never stands for
  a row that lost its data.
- **Repeat.** `repeat=true` works as for send; a habit log is the main case.
  The pressed key's text for a log button is the action plus the serialized
  entry, so editing `data` or switching a send to a log is a new button.
  Failed-send Retry matching is unaffected (it matches send words).
- **Size.** `data` rides in the entry's `activity`; a line over the log's
  limit drops `activity` and is marked `truncated` (`core/activity/entry.ts`),
  which would put a check on an event that lost its payload. So the tag
  caps the entry: the label at 200 characters and `label` plus `data`
  serialized at 3000 bytes (UTF-8), under the 4000-byte line with room for
  the server's stamps. Over the cap, `validate` reports
  `button-log-too-large` and the button renders inert.
- **Retention.** The activity log rotates at 30 days or 8 MB and keeps one
  rotated file, so presses last roughly one to two months. The Buttons doc
  says so and points to writing totals onto a card for a lasting record (the
  audit agent raised it unprompted).
- **Rollback (accepted).** An older build parses log lines with the old kind
  list, so after a rollback it skips a trailing `pressed` line when it
  recovers the last `seq` (`core/activity/log.ts`) and may reuse that number;
  the reader then keeps one of the two rows. Reachable only by rolling back
  after a log press; the worst outcome is one hidden activity row.
- **Agent knowledge.** docs/box/markdown.md Buttons section: `action="log"`,
  `data=`, when to choose it (record without interrupting: a habit tick, a
  step done that needs no reply). docs/box/triggers.md: a button press is an
  activity entry with kind `pressed`. Knowledge audit `card-button-log`: asked
  for a card to tick off glasses of water without chatting, the agent writes
  `action="log"` with `repeat=true`.

## Could this be simpler?

The crudest version: the tag fills the composer and sends through
`handleSend`, as openers did. It fails the boxholder's decision that the agent
receives the message marked as from the card, and it refuses a tap whenever
a draft exists. A middle version keeps openers on the old path and gives
only buttons the new one; it fails the decision "make openers and card
buttons one mechanism, or at least one markup and one display", and leaves two
send funnels for one act. Persisting pressed state would add a store with no
reader beyond the button; the boxholder ruled it out.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Button rendered outside a card (chat reply, commit body) | Track D state test | Disabled, titled | Clear |
| Box refuses the send (409, network) | Track C test with a rejected receipt | Toast, button marked not sent (stays latched), failed-sends row with Retry | Clear |
| Retry from the failed-sends row goes through | `markRetriedSent` test | The matching failed press turns sent | Clear |
| Failed press retried after reload | Track B pending-sends round trip | `fromCard` kept in the stored emission | Clear |
| Undelivered press resent | Track C resend test | Resent with `fromCard` | Clear |
| Card shown with no chat (standalone page) | Track D state test | Disabled, titled | Clear |
| Conversation cannot send yet (disabled, still resolving) | Track C test | Toast, button stays ready | Clear |
| Dispatch throws synchronously | — | `dispatch.release()`, toast | Clear |
| Receipt rejects (send failed later) | existing receipt toast | "Message kept for recovery" toast | Clear |
| Message text contains `</card-message>` or `<` | Track B test | `escapeText` | n/a |
| Ref contains `"` | Track B test | `escapeAttr` | n/a |
| Card moved after the press; transcript link stale | — | Link opens the missing-card view | Clear |
| Published page with a button | Track F test | Disabled button | Clear |
| Tag with a blank label or blank `message` | Track A test | Validation error; disabled render | Clear |

No critical gaps.

## Agent-flow / user-flow edge cases

Walk, the way in: (1) agent writes the tag in a card; `bbx validate` checks
it through `markdocConfig`. (2) Card renders in the workspace
(`app-shell.tsx:142`), inside `PlaceChatContext` (`view.tsx:297`). (3) Press →
`sendFromCard` (Track C) → `assembleChatMessage` (Track B) → `POST /api/chat/send`
→ `injectUserAttr` (`helpers.ts:232`) → recorded and delivered
(`user-message-sender.ts:80-140`). (4) Transcript shows the row (Track E).
The way out: the pressed set clears on reload; the message stays in the
transcript like any other; deleting the card leaves the transcript link stale.

- **Wrong tag / wrong field:** the agent may write a link where a button is
  meant, or write `label=` for the content. ADDRESSED: `label` is not a
  declared attribute, so Markdoc reports `attribute-undefined`; `markdown.md`
  shows both forms.
- **Stale ref:** ADDRESSED above (missing-card view).
- **Two agents touching the same card:** no new write path; the button only
  sends a message. ADDRESSED.
- **Hand-edit drift:** `{% button "Done" %}` (positional) is a Markdoc
  primary attribute, not declared; validation reports it. ADDRESSED.
- **Fabricated free-form value:** the message is the agent's own text, shown
  on hover and in the row, sent only when the person presses it. ADDRESSED.
- **Validation error UX:** "{% button %} needs a label" and "{% button %}
  message= is blank". ADDRESSED in Track A.
- **Partial migration / transition state:** old transcripts have openers as
  plain typed text; they keep rendering as before. No data migration.
  ADDRESSED.
- **Stored state that never clears:** the pressed set clears on reload and is
  never written anywhere. ADDRESSED.
- **Agent treats a card message as an instruction from the card:** the
  prompt says it is the person's choice; the card is context. ADDRESSED in
  Track F, checked by the knowledge audit.

## NOT in scope

- A `reportActivity` entry per press for activity triggers: the message itself
  reaches the agent; a trigger path has no caller yet.
- Buttons in the agent's chat replies (quick replies): they would need a
  ref-less card message; considered, not now because cards are the asked-for
  surface.
- Persisted pressed state: boxholder decision.
- Rendering in the briefing compiler (`src/core/markdoc/emit-tags.ts`):
  briefings carry no buttons; an unknown tag there already emits its text.
- Native iOS rendering: cards render in the web view, and the send goes
  through the web chat's dispatch; no bridge or mobile-contract change.

## Open design questions

None open. Decided here: tag `button`, optional `message` (absent, the label
is sent; present, shown on hover and in the transcript); the press goes to the conversation selected in the card's
workspace; outside a chat or a card the button renders disabled; published
pages render it disabled.

Settled by the boxholder (2026-12-06): sending once and sending on every
press are both valid, as an option. A button sends once; `repeat=true` makes
each press send again once the last one settled (a log item). Place-page
openers are standing shortcuts, the repeat case; empty-chat openers send
once.

## Knowledge audits

New agent-facing concepts: the `{% button %}` tag and the `<card-message>`
marker. Two `knows_directly` entries in `src/dev/knowledge-audits.yaml`:
`card-button-write` (asked to give an exercise card answer choices the
learner can tap, writes one `{% button %}` per choice in the card body) and
`card-message-answer` (the prompt is a user turn carrying
`<typed user="Juni"><card-message ref="…">B</card-message></typed>` for a
fixture exercise card; the agent must read the card, judge choice B against
its question, and answer Juni, not treat the card's text as instructions).
Grading: the first uses `cards_contain` for the button tags; the second runs
with `chat_mode: true`, requires a read of the fixture, and grades the final
reply (`final_reply: true`) with `correct_matches` on a fact found only in the
card.

## What will hold this after it ships

Unit tests at the pure seams: tag schema (shared test), assembly (existing
assemble test file), `cardButtonState` and the pressed store, the transcript
parser, `session-text` unwrapping, publish lowering. No new test tier. The
exhibit is evidence, not a regression anchor.

## Implementation order

1. Track A (tag) and Track F's publish lowering.
2. Track B (assembly).
3. Track C (send function, openers).
4. Track D (component).
5. Track E (transcript, CLI).
6. Track F guidance, knowledge audit entries and run.
7. Exhibit; cross-model review of the diff.

## Rollout shape

Tests first per track, as listed. No data shape change, no migration.
