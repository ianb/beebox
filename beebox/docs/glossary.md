# Glossary

The Proper Nouns of beebox. Two kinds of entries belong here:

1. **Names we coined** — terms that only mean something inside this project (Card, Box, Wakeup Cycle, Procedure, Connector).
2. **General words we've narrowed** — common words we've given a specific meaning that differs from or is sharper than the everyday sense (Attachment, Asset, Service, Inbox).

If a term is just normal English used in its normal sense, it doesn't belong here. If a term is specific to one corner of the codebase and doesn't need shared vocabulary, it belongs in that area's docs instead.

When a term here conflicts with how code or other docs use it, the glossary is the source of truth — update the code/docs to match, or update this file if the term has genuinely shifted.

Keep entries short. One paragraph max. Link to deeper docs rather than restating them.

## User-facing register

Most of these terms are for operating the system, not for showing to users.
Each entry below carries a **User-facing:** line saying what a user-visible
surface (UI label, agent reply) says instead: the same word, a different word,
or *internal — never shown*. UI copy and the agent guide's "Speak the User's
Language" section (SPEAKING in `src/core/agent-guide/guide.md`) defer to these lines;
to change a user-facing word, change it here first. Decisions recorded
2026-09-02 (`docs/implemented-plans/vocab-glossary-sweep.md`).

**Open question — capitalization.** Proper nouns in English are normally capitalized. We may want to write "Asset" and "Card" with initial caps in prose to signal "this is the project term, not the everyday word." Not yet decided; entries below use lowercase pending that call. See [issues/decisions/2026-05-21-glossary-proper-nouns.md](../../issues/decisions/2026-05-21-glossary-proper-nouns.md).

## Storage and files

**box** — A single user's working directory under `~/src/boxes/` (or `/var/lib/beebox/<slug>/box/` on the server). Contains the user's cards, config, and state, and is also its own npm package (`package.json`, `src/`) and git repo — one root, `boxRoot` — see `docs/box-layout.md`.
*User-facing:* same — "your box" is the user's box, the totality of their stuff. Never the app's name for itself (no "box assistant"), and never a bare place label: the root place is named for the box (its slug, so a fleet's tabs differ). "Home" is the pill's label for a chat bound to no place (`HOME_PLACE` in `src/frontend/src/lib/place-label.ts`).

**boxholder** — The human a box belongs to. Used in shared prose where "the user" is ambiguous (since agents are also "users" of the system). See AGENTS.md note on avoiding personal names.
*User-facing:* internal — never shown. The agent addresses the boxholder as "you".

**card** — A typed file validated by a schema from `beebox/cards`. The atomic unit of data in a box. Named `Title.type.card` (e.g. `Trip_Notes.doc.card`). Every card is YAML frontmatter + markdown body — the legacy XML card *file format* and its loader are gone (see the `cardworks` entry below). That doesn't mean XML-shaped markup is gone from card content: pseudo-XML elements like `<ack>` and `<callout>` still show up as a live pattern embedded *within* markdown bodies and chat text — a different thing from the on-disk file format. See `docs/cards/schemas.md` and `docs/cards/format.md`.
*User-facing:* prefer the thing's own name — "your recipe", "the note" — over "the card"; "card" is acceptable when nothing more specific exists. Filenames and paths go inside links, never as the noun of a sentence.

**quantity / measurements** — The record schema's two number-carrying fields (`src/schemas/record.tsx`). `quantity` is a single `{value, note?}` answering "how much/many of it do I have" ("3 items", "10 ounces", "roughly 15–20"); `measurements` is a `{value, note?}` list of facts about the thing itself ("7 feet", "45 pounds", "1200 USD"). Values are natural language carrying number and unit together. (Renamed from `measures`, 2026-09; migration `record-measurements`.)
*User-facing:* these are field names users may see on card views; the words were chosen to read as plain English.

**attach scope** — A directory named `<basename>.attach/` sitting next to a card with the same basename. Holds the card's attached files. Cards reference into it via `<filename ref="attach/...">`. Nested cards have nested attach scopes.

**attachment** — Any file inside a `.attach/` scope, regardless of how it's stored in git. A markdown sidecar, a notes file, a photo — all attachments. Commits to git normally unless it's also an asset.
*User-facing:* same — "attachments" is fine (email trained everyone); introduce it in context ("the photos and files saved with this recipe"). A machine-derived companion file (a transcript next to a voice memo, timing data next to a clip — informally a "sidecar") gets no umbrella noun with users: name the kind ("the transcript").

**via / origin** — Two words for how something arrived, kept apart on purpose. `via` is on a card: how its content or media came into the box (`via.channel`: `microphone`, `apple-share-extension`, `telegram`; on media cards also `via.at`, when it was captured). `origin` is on an interactive emission in the frontend: whether one chat input was `typed` or `voice` (`src/frontend/src/input/emission.ts`). A new card field for "how did this arrive" is `via`; a new interactive surface uses `origin`. Neither is `source`, which is reserved for what content was derived from (`sources`).
*User-facing:* internal — say it plainly ("you recorded this", "shared from Safari").

**asset** — a photo, scan, audio, or video file inside a `.attach/` directory, tracked by git-annex: git records a small pointer, git-annex holds the bytes keyed by SHA-256. See `docs/media/assets.md`.
*User-facing:* internal — say what the file is ("the photo", "the recording"). The dashboard's storage accounting is labeled "Storage", not "Inventory" (that word belongs to the user's own inventorying jobs).

**asset manifest** — the *superseded* mechanism: a `manifest.json` in each `.attach/` directory recording every asset's size, mtime, and sha256, with the assets themselves gitignored. Still on disk in any box not yet migrated with `bbx attachments to-annex`. See `docs/implemented-plans/asset-manifests.md`.

## System concepts

**wakeup cycle** — One full sync-and-process pass. `bbx engine wakeup` preprocesses inbox items → housekeeping + on-wakeup scripts → runs connectors (creating job cards) → one reactor cycle over pending jobs → pushes to the box's git remote. Recurring wakeups are fired by `bbx tick` (`docs/scheduler.md`); outbound cards are flushed by `bbx engine finalize`, not by an "execute commands" step. See `docs/design/processing.md`.

**reactor** — The main processing loop (`src/core/reactor/DESIGN.md`): find job cards in `_bookkeeping/jobs/` → agent processing (batch jobs in one session; chat jobs with per-thread resumable sessions) → `bbx engine finalize`. The wakeup cycle's engine.

**connector** — Code that syncs an external service (Gmail, Google Calendar, Google Drive) with the box filesystem. Implements `Connector.sync()`. See `src/connectors/AGENTS.md`.

**procedure** — A multi-step workflow defined as a `*.procedure.card` (YAML frontmatter, no body). Config in `_config/procedures/`, runs in `_bookkeeping/procedure/runs/`. See `docs/procedure-implementation.md`.

**service** — A typed interface wrapping an external dependency, with real and fake implementations. Fakes have observable state for testing. See `src/services/AGENTS.md`.

**cardworks** — A former standalone card library, now removed. Its frontmatter-card primitives (`cardSchema()`, parsing, serialization, Zod-based validation, the frontmatter splitter) were absorbed into `src/cards/` in this repo and are exposed to box-local schemas via the public `beebox/cards` specifier. Its XML-card support (`element()`) was not carried forward — the XML file format went away with the package, not into `src/cards/`. See `docs/implemented-plans/remove-cardworks-package.md`.

**retrospective** — The `process-retrospective` procedure (driven by `bbx engine retro`): mines recent chat sessions for what the boxholder implicitly taught the agent and integrates it into personality/guide cards as `basis: inferred` beliefs, confidence set by recurrence (1 session = hypothesis, 2–3 = low, 4+ = medium — the ceiling for inferred). Authoritative changes (briefing corrections, conflicts with `user-stated` beliefs) become question cards. Audit trail: run reports in `_content/reviews/retro/`, ledger in `.beebox/retro/`, commits trailered `Retro-Run: <runId>`. See `docs/implemented-plans/box-retrospectives.md`.

**inbox** — `_content/inbox/`. Where new cards land before processing.

**archive** — `_bookkeeping/archive/`. Where processed cards move after the wakeup cycle finishes with them.

## Chat and navigation

**session** — One resumable chat thread: the Agent SDK session behind it, its transcript, its registry entry (`src/core/chat/session/`). See `docs/chat/sessions.md`.
*User-facing:* **"chat"** — "New chat", "Recent chats", "this chat". Bare "session" never appears in UI labels ("chat session" in running prose is fine).

**agent** — The Claude Code (or Codex) process working inside a box: the thing the reactor invokes and the chat talks to.
*User-facing:* internal — never shown. The UI says "Thinking…" for a busy turn, and the assistant speaks as "I", never "the agent" or "your box assistant".

**landmark** — A curated navigation anchor for a box directory (`*.landmark.card`): symbol, label, bookmarks, routing destinations. See `docs/landmarks.md`.
*User-facing:* same — kept deliberately (boxholder decision, pending a better word); the agent introduces it with a gloss the first time ("your Landmarks page — the short list of places you jump to most"). The menu row and the Landmarks page carry the same gloss: "the places you jump to most".

**place** — The app bar's notion of where the user is: the pill's label plus the directory it resolves to (`src/frontend/src/lib/place-label.ts`).
*User-facing:* internal — the pill shows the place's *name*; the word "place" itself appears in no label. The root place is named for the box (its slug); **"Home"** labels a chat bound to no place.

**now / later** — The two states of an open todo a person sees: *now* (past its `due`, past its `start`, or undated) and *later* (before its `start`). A card's line reads "3 todos now · 1 later"; overdue is called out separately. The code's field is `plateState` with values `escalated | on-plate | quiet`, an older metaphor the screen no longer uses (`docs/box/todos.md`). The box-wide list is the **Todos** page, the stock `todo-view` card at `_content/plate.todo-view.card`.
*User-facing:* "now", "later", "overdue", "Todos"; never "plate".

**question** — A `*.question.card` in `_bookkeeping/questions/`: something the box is waiting to hear from the person, with a `prompt`, a `memo` saying why, and a `directive` for the answer (`docs/questions.md`). The newest pending one opens beside a new root chat; a new box starts with one. "Later" puts one away; "Decide for me" hands it to the box, which records a provisional decision, never an answer.
*User-facing:* "a question" or "something I wanted to ask you"; never "question card". The Questions page is "the questions waiting for you".

**companion pane** — The chat page's split view: a card opened beside the conversation (full-screen flip on mobile). Tab-shaped and transient (`CompanionViewPanel`, `useChatTabs`).
*User-facing:* no coined noun — say "the tab" or the card's own name ("open it beside the chat").

## Tools and commands

**bbx** — The CLI. The universal interface to a box. Every operation an agent does in a box goes through `bbx` or through direct file edits.

**bbx attachments** — Umbrella command for asset/manifest maintenance: `verify`, `migrate`, `init-gitignore`, `untrack-assets`, `add`, `overwrite`. Operates on the attach scope as a whole even though most subcommands target the asset subset.
