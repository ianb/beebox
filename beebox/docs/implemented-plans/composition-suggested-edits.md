---
title: "Composition: suggested edits"
status: implemented
workstream: composition-suggested-edits
issues: []
---
# Composition: suggested edits

The agent has no mark for "cut these words of yours" or "replace them with
these". It writes `~~…~~`, which the compose editor shows as raw tildes and
which nothing can accept. This plan adds one editorial kind, `edit`, that
wraps the person's words with an optional replacement; the person applies or
declines each one in place.

**Issues addressed:** none closed. Related:
`issues/features/2026-10-13-suggested-edits-tracked-changes.md` (broader:
alternates, batches, stored suggestions, all card types). That issue ruled
out inline annotation and chose attachment files. The later composition
editor plan chose inline marks for compositions, and the boxholder approved
following that for compositions only. The issue gets a note saying so and
stays open for the rest. Searched `issues/` for "suggest", "tracked
change", "strikethrough", "~~", "editorial": no other match.

## Design

### Situations

- When Priya has asked the agent what it would change to make her spoken
  newsletter intro "tight enough for a slide", and the agent thinks "Basically," and "kind of" are
  filler, I want to see each proposed cut in my own sentence with its reason,
  so I can take the ones that keep my voice and leave the rest.
- When the agent thinks one of my sentences reads better reworded, I want to
  see my words struck through beside its words, so I can compare them where
  they sit instead of in chat.
- When Priya reads the draft on her phone on the train, I want to see that
  edits are waiting and why, so I can decide on them or leave them for later.
- When Priya presses Copy to paste the piece into her newsletter, I want an
  undecided edit to stop me, so I do not paste the agent's struck-out words
  or skip its replacement by accident.
- When Priya tells the agent "cut the first sentence" or "tighten this
  paragraph", I want it just done,
  so I do not have to approve what I already said. (No mark here.)
- When the edits are wrong for this piece, I want to decline them in one
  press each and have my words back unmarked, so the draft is clean again.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Agent proposes cuts and rewordings | Show | Inline in the composition, read view and editor | Waits to be found |
| Comparing old and new | Show | Old words struck, new words beside them, reason on the mark | Waits to be found |
| Reading on a phone | Show | Read view marks; Copy panel lists each edit with its reason; the editor's ✓/✗ are tappable | Waits to be found |
| Copy before deciding | Show | Copy panel: the edit is a thing to resolve | Waits to be found |
| Person asks for a change directly | Act | Agent edits the text, no mark | None |
| Applying | Act on press | ✓ on the mark, or "Make this change" in the "N marked" menu; editor only | None |
| Declining | Act on press | ✗ on the mark, the "N marked" menu, or "Keep as written" in Copy | None |

The box never asks the person to review edits and never counts them in a
notification. The "N marked" count in the editor bar and the Copy panel are
where they wait.

### Spirit

- **Serves:** "The best stuff comes from the people": a change to the
  person's words is a visible proposal; their words stay until they say so.
- **Risks:** "The best stuff comes from the people", through bulk adoption:
  a one-press "apply all edits" would rewrite the piece in the agent's
  voice without reading. Guard: edits apply one at a time; there is no bulk
  accept.

### Trust

Per `docs/design/trust.md`, the agent's change to the person's words starts
at the question rung: an `edit` mark is the question. Applying it is the
person's confirmation, one edit at a time. A direct instruction ("cut the
first sentence") is already a confirmation, so the agent edits with no mark.
Nothing records standing trust; the plan adds no automatic rung.

### When it goes wrong or does nothing

- **The agent writes a bad edit:** `with` on another kind, `with` not a
  quoted string, a self-closing edit, a tag or an HTML comment opener
  inside `with`, or another mark
  inside the edit. `bbx validate` warns on the card; the editor shows raw
  text with the broken-tag message, as for any invalid mark.
- **Applying would change other marks** (a `with` holding a backtick that
  opens a code span over a later mark, for example). The edit is not
  applied, and the editor says "That change would alter other marks, so it
  was not made. Edit the text by hand."
- **The person edits the struck words before deciding.** The mark stays.
  Applying it replaces the words now inside it, which the person can see
  struck through; declining keeps them.
- **The person deletes all the struck words.** The empty mark goes with
  them, as an emptied joiner does today: deleting the words was the decision.
- **A "Keep as written" from Copy meets a changed card.** The panel says
  "The composition just changed. Look again." as it does for checks.
- **No edits.** Nothing shows.

### Walkthrough

1. Priya asks in chat: "What would you cut to make the intro fit a slide?"
   The agent writes
   `{% editorial kind="edit" note="filler" %}Basically, {% /editorial %}we
   planted…` and `{% editorial kind="edit" with="We planted beans" note="shorter" %}So what we did was plant some beans{% /editorial %}`.
2. She opens the card. In the composition, "Basically," is struck through;
   "So what we did was plant some beans" is struck through and followed by
   "We planted beans" in the accent color. Hovering either shows its reason.
3. She presses Edit. The editor bar reads "2 marked". Each edit ends in ✓
   and ✗. She presses ✓ on the cut: "Basically, " goes and the sentence
   starts at "we planted". She presses ✗ on the rewording: her sentence
   stays, unmarked.
4. On her phone she opens Copy… instead: the panel lists "The agent
   suggests cutting “Basically,”: filler" with "Go to it" and "Keep as
   written". "Keep as written" writes the card and commits it ("Keep words
   as written"). To take the cut she presses Go to it and taps ✓ in the
   editor: Copy never applies the agent's words (boxholder, 2026-11-16).

## Smallest fix and budget

Smallest fix: guidance only ("propose a cut with `check` and a note").
That leaves no way to apply the change and gives no replacement, so the
person retypes it.

Chosen design, one subproject (beebox), five tracks: vocabulary, shared mark
logic, server resolve, editor widgets and menu, read view with Copy and
guidance. Estimate: source and tests about 550 changed lines; authored docs about 60
(guidance, plan updates, issue note); generated output about 20 (box-docs).

Signatures that change and their uses:
- `MarkRange` (`src/shared/composition/marks/scan.ts:16`) gains `with`:
  constructed only in `scanMarks` (two sites); read in `widgets.ts`,
  `resolve.ts`, `copy.ts`.
- `tagAttr` (`src/shared/composition/tags.ts:27`): callers `scan.ts:63,65`,
  `text.ts:176`. Gains the name `with` and unescapes values.
- `ResolveRequest` (`resolve.ts:10`): mirrored by the zod
  `ResolveRequestSchema` (`src/webapp/trpc/routers/card.ts:126`) and
  `MESSAGES` (`src/core/composition-resolve.ts:25`).
- `OpenMark` (`copy.ts:15`) and `OpenMarkRange` (`widgets.ts:154`) gain
  `with` and `note`.

## Stated preferences this plan trades against

- Boxholder, approved proposal (this workstream's handoff): "One new kind,
  `edit`, inline in the card, wrapping the person's existing words"; "Two
  actions: accept (✓) applies the edit; reject (✗) keeps the person's
  words"; "it blocks Copy until decided"; "Accepted limit: `with` suits
  phrases and sentences, not multi-paragraph rewrites."
- Boxholder, 2026-11-16 (`CompositionCopy.tsx:5-7`;
  `docs/implemented-plans/composition-copy-and-accept-all.md:36-39`): "the
  Copy surface offers no accept", so publishing never pushes a person to
  pass the agent's words off as theirs. Copy therefore offers only "Keep as
  written" (the person's words) and "Go to it" for an edit; applying happens
  in the editor. The draft copy stays available while edits are open, as
  it does for gaps, notes, and checks: "blocks Copy" means the publishing
  copy.
- `docs/design/composition-editor.design.md` ("Marks are placed by the agent
  and resolved only by the person"): kept; nothing resolves an edit
  automatically except deleting all its words, which mirrors the emptied
  joiner rule already shipped (`emptyJoinerRanges`, `scan.ts:171`).
- Precedent: `plan:composition-copy-and-accept-all` added per-mark resolve
  actions by open-mark index; this plan adds two more of the same shape.

## What already exists

- `EDITORIAL_KINDS` (`tags.ts:19`, `["joiner", "gap", "note", "check"]`) and
  the Markdoc `editorial` schema (`tags.ts:45-57`). Reuse: add `edit` and
  a `with` attribute.
- `tagAttr` (`tags.ts:27`) runs one regex per attribute over the raw text
  and returns the value without unescaping. Rebuild: it must unescape for
  `with`, which is inserted into the text, and a per-name regex can match
  `with=` inside another attribute's quoted value.
- Markdoc's string grammar (`node_modules/@markdoc/markdoc/src/grammar/tag.pegjs:158-171`):
  `[^\0-\x1F\x22\x5C] / ValueStringEscapes`, escapes `\"`, `\\`, `\n`,
  `\r`, `\t`. A probe through `Markdoc.parse` returned `with` values
  unescaped: `say \"hi\" and \\ back` → `say "hi" and \ back`; `50%} off`
  parsed whole; `**bold** and [l](x)` kept as text.
- `compositionTagMatches` (`text.ts:91`): the tag regex already skips `%}`
  inside quoted values (`"(?:[^"\\]|\\.)*"`), so `with="50%} off"` pairs.
- `scanMarks` (`scan.ts:46`): pairs delimiters; generic over kinds. Reuse.
- `wholeMarkRange` (`scan.ts:79`): spacing-aware whole-mark delete. Reuse
  for an applied cut.
- `acceptChanges` (`scan.ts:124`) handles only `ACCEPTABLE` = joiner, check
  (`scan.ts:99`). Leave edits out: the Accept button and Ctrl/⌘+Shift+Enter
  mean "these marked words are mine", which does not fit an edit.
- `keepDelimiters` and the `keepPairs` filter (`scan.ts:183`,
  `widgets.ts:207`): generic over marks with open and close delimiters.
  Reuse; edits keep their words editable like checks.
- `emptyJoinerRanges` / `dropEmptyJoiners` (`scan.ts:171`, `widgets.ts:193`).
  Extend to edits.
- `resolveEdit` (`resolve.ts:64`) and `resolveCompositionFile`
  (`composition-resolve.ts:35`): per-index actions, two commits. Reuse.
- `publishingCopy`, `draftCopy`, `BLOCKERS` (`copy.ts:30-71`). Extend.
- `ResolveList`, `describe`, `rowAction` (`CompositionCopy.tsx:52-67`).
  Extend: an edit's row action is "Keep as written".
- `MarksMenu` (`MarksMenu.tsx:23`, `KIND_LABELS`). Extend.
- Read view `Editorial` (`Composition.tsx:141`). Extend.
- Body Markdoc errors are card warnings: `lint-cards.ts:294`
  `warnings.push(...lintBodyMarkdoc(bodyField, parsed.schema.markdocTags))`.

## Prior art (external)

- Word and Google Docs "suggesting" mode, and ProofEditor (cited in the
  related issue): deleted text struck through, inserted text in a distinct
  color, accept and reject per change. Evaluated only; the display follows
  the convention, no code adopted.
- HTML `<del>` and `<ins>` carry the meaning to assistive technology in the
  read view (MDN `del`/`ins`). Adopted as plain elements; no acknowledgement
  needed.
- No other external premise: Markdoc's attribute escaping was checked in its
  grammar and by a probe (above).

## Ontology

- **edit** (new `kind` value): an editorial mark that wraps the person's words
  and proposes replacing them. Not a `check` (a doubt with no proposal).
- **`with`** (new attribute, `edit` only): the replacement, as Markdown
  source. Absent or empty means a cut. Unescaped per Markdoc's grammar.
- **`note`** (existing, `tags.ts:48`): the reason; now read on `edit` too.
- **apply** an edit: replace the mark and its words with `with`, or delete
  them with their spacing for a cut. Editor only; no resolve action.
- **keep** an edit's words: remove the delimiters, keep the words. Resolve
  action `keep-edit`, named like the existing `keep-check`.
- `OpenMark` / `OpenMarkRange` / `MarkRange` (existing) gain `with`.

The UI says "Make this change" / "Keep as written"; the editor's buttons are
✓ "Make this change" and ✗ "Keep your words". The tag and actions say
`edit`; no second name.

## Tracks / scope

### Track 1: vocabulary and attribute parsing

- **What:** add `edit` to `EDITORIAL_KINDS`; add `with: { type: String }`
  to the schema; check an edit's shape in both the schema and the scanner.
  Replace `tagAttr` with a parse of all `name=value` pairs in order (a
  repeated name's last value, as in Markdoc),
  quoted values unescaped per Markdoc's grammar.
- **Why:** without the kind, an edit is an unknown kind (malformed in the
  editor, a red "unknown mark" in the read view). Schema validation alone
  does not reach the editor: `markdocTagCount` (`scan.ts:34-41`) reads
  `node.errors` from `parseMarkdown`, which holds parse errors only. Codex
  confirmed `with=20` parses with no node error and fails only schema
  validation; a unit test will hold this.
- **Direction:** one pure function in `tags.ts`,
  `editorialProblem({ kind, with, selfClosing, nested })` → message or
  `null`, called by the schema's `validate` (lint warning on the card) and
  by `scanMarks` (malformed). Problems: `with` on a kind other than `edit`;
  `with` present but not a string; `with` containing `{%` or `<!--` (an
  applied comment opener would hide the prose after it); a self-closing
  edit; a mark nested inside an edit, or an edit nested inside another mark
  (a note's "Remove" would otherwise delete an edit inside it).
  `Scan` gains `problem: string | null`, and the editor's broken-tag message
  shows it when set (today's message names only unclosed tags,
  `ComposeEditor.tsx:217`). `tagAttr(attrs, name)` keeps its
  signature (names `"kind" | "note" | "with"`); a new `tagAttrRaw` tells
  "absent" from "present but unquoted".
  - Code spans: `compositionTagMatches` (`text.ts:102`) computes code spans
    over text in which each quoted value inside a `{% … %}` is blanked, so a
    backtick inside `with` or `note` cannot pair with one in the prose.
- **Vocabulary lock-ins:** `kind="edit"`, `with="…"`.
- **Depends on:** Markdoc string escapes (grammar quote above; probe run).
  `tagAttr` callers: `grep -rn "tagAttr(" src` → `scan.ts:63,65`,
  `text.ts:176`. The hit in `src/frontend/src/lib/audio/speech-parsing/parseTags.ts:47`
  is a local variable `tagAttrs`, unrelated.
- **First chunk:** tags.ts and text.ts changes plus scan tests: escaped
  `with`, `%}` in `with`, `with=` inside a note, unquoted `with`, `with` on
  a check, self-closing edit, nested mark, backtick in `with` before real
  inline code.

### Track 2: shared mark logic

- **What:** `MarkRange.with`; `editChanges(text, mark, "apply" | "keep")`
  in `scan.ts`; empty edits dropped like empty joiners; a `keep-edit`
  resolve action; Copy forms.
- **Direction:**
  - Content bounds use the block test already in `acceptChanges`
    (`scan.ts:131-133`), pulled into a helper `markContent(text, mark)`.
  - keep: one change replacing `[openFrom, closeTo]` with the content.
  - apply with `with`: replace `[openFrom, closeTo]` with `with`.
  - apply a cut: delete `wholeMarkRange(openFrom, closeTo)`.
  - Both refuse (return `[]`) unless the result scans well formed and its
    other marks are the same, in order, as before minus this one (compared
    by kind, note, `with`, and words). This catches a `with` that hides
    other marks, such as a backtick that opens a code span over one.
  - Content bounds treat a mark as a block only when its tags stand alone
    on their lines; a cut takes the space before it when closing
    punctuation follows (`wholeMarkRange`, which notes and gaps share).
  - Empty-mark cleanup skips a mark that was already empty before the
    deletion, so deciding one edit cannot remove another.
  - `emptyJoinerRanges` becomes `emptyMarkRanges`, covering joiner and edit.
  - `ResolveRequest` gains `{ action: "keep-edit"; index }`; `KIND` maps it
    to `edit`; `resolveEdit` uses `editChanges(keep)`.
  - `OpenMark` gains `with`; `BlockerKind` adds `edit`.
  - Draft copy: `[edit: OLD → NEW (why: …)]`, a cut `[cut: OLD (why: …)]`.
    `PlainTag` gains `with`; the closer carries it.
- **Depends on:** `resolveEdit` refuses a malformed result
  (`resolve.ts:74`).
- **First chunk:** `editChanges` with tests: inline cut between spaces,
  inline replace, block cut takes one blank line, block replace, keep inline
  and block, escaped quote in `with`, a backtick `with` over a later check
  refused, a cut before a period.

### Track 3: server

- `ResolveRequestSchema` (`card.ts:126`) adds `keep-edit` to the indexed
  branch. `MESSAGES` adds "Keep words as written". No other change:
  `resolveCompositionFile` is generic.

### Track 4: editor

- **Direction:** in `build` (`widgets.ts:88`), an edit's opening delimiter
  is an empty widget (like a joiner's); its words get `line-through` muted
  styling with the note as `title`; its closing delimiter is a widget
  showing `with` (accent color, tinted) then ✓ and ✗ buttons whose labels
  carry the reason. The closing widget finds its mark by `closeFrom`
  (today's `markAt` matches `openFrom`, `widgets.ts:35-38`), and widget
  `eq` compares `with`. ✓ and ✗ call `applyEdit` / `keepEdit`, which
  dispatch `editChanges` with `userEvent: "delete.mark"`, so `keepPairs`
  lets them through (`widgets.ts:209`). A refused apply reports through a
  callback the editor shows in its message line.
- `openMarkRanges` adds `with` and `note`. `MarksMenu` labels edits "Edit"
  and shows `OLD → NEW` (or `cut: OLD`), with the reason as a muted second
  line; under each edit row, "Make this change" and "Keep as written" call
  the same `applyEdit` / `keepEdit` on that mark. That is the keyboard path
  in the editor. The rows act on the mark the menu listed: they check its
  kind, words, and `with` again first, like `selectOpenMark`.
- Accept button and Ctrl/⌘+Shift+Enter ignore edits (`ACCEPTABLE`
  unchanged). No bulk action for edits.
- Concurrent agent change while the person applies or keeps: the existing
  merge and conflict widget handle it exactly as for check ✓ today
  (`sync.ts` `absorb`); nothing new.

### Track 5: read view, Copy, guidance

- `Editorial` renders an edit as `<del>` around the words and `<ins>` with
  `with` as text, `title` and `aria-describedby` for the reason like check.
  A block edit renders as a div with the same parts.
- `CompositionCopy`: `describe` gives "The agent suggests changing “OLD” to
  “NEW”: reason" or "…cutting “OLD”…"; an edit's row action is "Keep as
  written" (`keep-edit`). No apply in Copy.
- Guidance (`src/schemas/doc.tsx`, Compositions): the sentence "Add or
  change words there only when the person tells you to. Put every word of
  yours in `{% editorial %}`" (`doc.tsx:94-96`) changes so a change the
  person asked for is made unmarked, and words of yours that are not
  asked-for changes are marked. One bullet for `edit`, with the limit: a
  phrase or a sentence, not a multi-paragraph rewrite.
  When the person asks what to change, or for suggestions, mark each
  proposed change with `edit`. When they tell you to change something
  ("tighten this", "cut the first line"), change it without a mark. Never
  use `~~` to propose a cut. `note` is optional. Example block gains one
  edit.

## Could this be simpler?

Simplest: render `~~…~~` as strikethrough in the editor and offer "cut" on
it. It cannot carry a replacement or a reason, Markdown strikethrough is
also a legitimate format the person may want, and it would make the person's
own `~~` a pending decision. The chosen design reuses the existing mark
machinery and adds one kind, one resolve action, and one attribute. The new
mechanisms are unescaping (`with` is inserted into the text) and the
other-marks check on apply (without it, an apply can silently clear a
pending check, per the composition design's "resolved only by the person").

Dropping "Keep as written" from Copy would save about 15 lines but leave a
phone reader with no way to decline from the read view; checks have the same
row for the same reason.

## Subplans

None: the design is inline above; no sub-question needs its own step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `with` holds `\"` or `\\`; applied raw it would insert backslashes | Track 1 test | Unescape in `tagAttr` | Clear (test) |
| `with=` text inside a `note` value is read as the replacement | Track 1 test | Ordered pair parse | Clear |
| `with` holds a tag; applying would add a mark | Track 1 test | `editorialProblem` → malformed | Clear: card warning, editor raw |
| `with=20` (unquoted) treated as a cut | Track 1 test | `editorialProblem` → malformed | Clear |
| A backtick in `with` pairs with prose code and hides the closer | Track 1 test | Quoted values blanked before code-span search | Clear |
| `with` hides prose (`<!--`) | Track 1 test | `editorialProblem` → malformed | Clear |
| `with` hides other marks (a backtick) or apply erases a nested mark | Track 2 test | Other-marks check refuses; nested marks are malformed anyway | Clear: editor message |
| Deciding one edit removes another already-empty edit | widgets test | Cleanup skips marks empty before the deletion | Clear |
| Cut leaves a double space or a stray blank line | Track 2 tests | `wholeMarkRange` | Clear |
| Person deletes all struck words; empty mark stays as invisible widgets | widgets test | `emptyMarkRanges` | Clear |
| Closing widget's ✓ finds no mark (looked up by `openFrom`) | widgets test clicks the rendered ✓ | Lookup by `closeFrom` | Clear |
| Agent changes only `with`; widget keeps showing the old replacement | widgets test | `eq` compares `with` | Clear |
| Menu row acts on a mark that changed since it opened | widgets test | Re-check kind, words, `with` | Clear: "The marks changed…" message |
| Copy "Keep as written" after the agent changed the card | existing `runResolve` text check | `CHANGED` message | Clear |
| Edit index now points at another kind | resolve test | `targets` returns `refused` | Clear |

No critical gap.

## Agent-flow / user-flow edge cases

Walk, the way in (agent proposes, person applies in editor):
1. Agent writes the tag into the card (guidance `doc.tsx`, Compositions).
2. Read view: `CardBody` → Markdoc transform (`tags.ts` `editorial.transform`)
   → `EditorialInline` with `kind`, `note`, `with` → `<del>`/`<ins>`.
3. Edit: `ComposeEditor` → `markWidgets` → `scanMarks` finds the edit →
   `build` decorates → ✓ → `applyEdit` → `editChanges(apply)` dispatch → `sync.localChanged`
   autosaves (`ComposeEditor.tsx:88`).
The way out: after apply, `scanMarks` no longer finds the mark; the menu
count drops (`onMarks`, `ComposeEditor.tsx:87`); Copy no longer lists it;
the publishing copy is ready when nothing else blocks.

Way in from Copy: `ResolveList` → `runResolve` re-reads and compares text
(`CompositionCopy.tsx:46-48`) → `card.resolveComposition` → `resolveEdit`
→ two commits → file-change event → read view refreshes.

- **Wrong tag:** `check` with a note "cut this" instead of `edit`: harmless,
  person keeps or edits. `with` on `check`: validation error. ADDRESSED
  (Track 1).
- **Stale ref:** index-addressed Copy actions re-read the text first.
  ADDRESSED (existing `runResolve`).
- **Two agents:** chat agent writes while the editor is open: existing merge
  (`sync.ts`). Nothing new. ADDRESSED.
- **Hand-edit drift:** person types `with='x'` (single quotes): Markdoc
  parse error → malformed, existing message. ADDRESSED.
- **Fabricated value:** `with` is free text by design; it is shown before
  it is applied. ADDRESSED.
- **Validation error UX:** messages name the fix ("Only an edit has a
  `with`"). ADDRESSED.
- **Transition state:** a box whose agent has old guidance writes `~~`;
  it renders as before. No data migration. ADDRESSED.
- **Stored state that never clears:** the mark clears on apply, keep, or
  deletion of all its words. Typing inside the words must not clear it.
  ADDRESSED (Track 2, Track 4).

## NOT in scope

- **Accepted risk, concurrent revision of the same edit.** If the agent
  rewrites an edit's `with` in the moment between the person's ✓ and the
  autosave (800 ms), the three-way merge can keep the agent's newer
  replacement (codex round 2 ran `merge.ts` and got that result). The
  person sees the merged text in the editor at once. Check ✓ has the same
  window today. Closing it needs ✓ to go through the server's hash-checked
  resolve, a round trip per press; not worth it for this window.
- **Accepted risk, contrived code span.** Literal tag text inside an inline
  code span whose quoted value holds a backtick can make the scan report
  malformed. Visible (raw text, broken-tag message), never a silent change.

- Alternates, batches, stored suggestion files, re-proposing: the related
  issue; considered, not now because the boxholder scoped this to
  compositions inline.
- Edits outside compositions (other cards): same.
- Bulk apply or bulk keep: risks bulk adoption (Spirit); revisit with use.
- Editing the replacement text before applying: apply, then edit.
- Applying from Copy: the boxholder's 2026-11-16 decision ("the Copy
  surface offers no accept").
- `edit` written outside a composition in a doc body: renders with the edit
  style and has no actions, as every editorial kind does there today.
- Keyboard access to check's ✓ and note's × inline: unchanged; edits get
  their keyboard path through the "N marked" menu.
- Rendering `with` as Markdown in the read view: shown as plain text.

## Open design questions

None open inside a chunk. Lean recorded: empty `with=""` is a cut, same as
no `with`.

## Knowledge audits

New agent-facing concept: `edit`. Add `composition-suggested-edit`
(`knows_about`, like its sibling composition audits, since the guidance is
in `card-doc.md`, which the agent reads on demand) to `src/dev/knowledge-audits.yaml` with two prompts in
one: "What would you cut from this paragraph?" must yield `kind="edit"`
marks (`with` for a rewording, none for a cut, `note` optional) and no
`~~`; "Tighten this paragraph" must yield a direct change with no mark.
Run it against the worktree test box before landing.

## What will hold this after it ships

Unit tests in `test/shared/composition/marks/` (scan, resolve, copy) reach
all decisions: parsing, apply/keep changes, empty drop, blockers, draft
form. `test/frontend/.../compose/widgets.test.ts` (existing tier, jsdom
editor) covers ✓/✗ dispatch and the empty-drop filter.
`Composition.read-view.test.ts` covers the read render. No new tier.

## Implementation order

1. Track 1 + Track 2 shared logic, with tests. Commit.
2. Track 3 server (`keep-edit`). Commit.
3. Track 4 editor, Track 5 read view and Copy, with tests. Commit.
4. Guidance, knowledge audit entry, issue note, `pnpm doc-check`. Commit.
5. Browser check (light, dark, phone width), cross-model review, exhibit.

## Rollout shape

Tests first per chunk as listed. No data change: existing cards have no
`edit` marks; `~~` in old cards stays Markdown. Ships whole.

## Review log

Cross-model plan review, round 1 (codex gpt-6.2-sol): accepted Copy must
not apply (prior boxholder decision), apply must keep other marks,
edit-shape checks must reach the scanner (schema errors do not), closing
widget lookup and `eq`, backticks in quoted values, and the guidance split
between "suggest" and "do it". Rejected: a new guarded server path for
editor apply/keep, and restricting `edit` to compositions (every editorial
kind renders outside one today).

Round 2 (codex gpt-6.2-sol): confirmed Copy, closing-widget, and
shape-check remedies. Showed the merge can carry a concurrent `with` change
into an apply: recorded as an accepted risk under NOT in scope. Accepted:
nesting forbidden in both directions, the editor shows the shape problem,
the guidance's blanket "every word of yours" sentence changes. Rejected:
keeping `delete.mark` out of empty-joiner cleanup (removing an empty joiner
is that filter's purpose), and the outside-composition point again.

Diff review, round 1 (codex gpt-6.2-sol): fixed a `with` holding `<!--`
(hides prose after the edit; now a shape problem), the attribute parser
taking the first of a repeated name, empty-mark cleanup removing an
unrelated already-empty edit, an inline mark over several lines treated
as a block (joined words on keep), the broken-edit message claiming
nothing saves, a cut before a period leaving a space, and guidance that
both exempted and required a mark for a requested rewording. Rejected:
withholding the draft copy while edits are open; the approved wording is
"blocks Copy until decided, as gap, note, and check do", and those keep
the draft copy.

Diff review, round 2 (codex gpt-6.2-sol): confirmed five fixes. Two were
incomplete and are fixed: empty-mark cleanup now matches marks by opening
tag (a cut's removal range can start before its tag), and a function call
among an editorial tag's attributes is a shape problem (it could hide a
`with` from the scanner). The reviewer, given a shortened quote of the
approval, disputed the draft-copy rejection; the full approved text says
"as gap, note, and check do", so the rejection stands.
