---
title: "Google Docs tabs: pull per tab, push per tab, never flatten"
status: implemented
workstream: gdoc-tabs
issues:
  - ../../../issues/closed/bugs/2026-11-26-google-docs-tabs-lost-on-push.md
---
# Google Docs tabs: pull per tab, push per tab, never flatten

The Drive connector treats every Google Doc as one Markdown file. A push of a
doc with tabs deletes every tab except the first. This plan makes the docs
handler pull each tab into its own file, count lossy features in every tab,
push an edited tab back into that tab only, and refuse any push it cannot do
safely, with the reason on the card.

**Issues addressed:** `issues/bugs/2026-11-26-google-docs-tabs-lost-on-push.md`.
Searched `issues/` for "tab" together with "google doc" / "gdoc"; the other
hits (`2026-09-16-drive-doc-round-trip-destroyed-by-lint-driven-whitespace-edit`,
closed; `2026-08-21-trashing-or-deleting-a-google-drive-card…`, closed) are
related history, not duplicates. Context only, out of scope:
`issues/exploration/2026-11-24-paired-documents-reject-one-sided-edits.md`.

## Design

No design section: the person-facing change is a sync data layout (one file
per tab, following the existing gsheet per-tab precedent) plus one new card
field that states why a push was refused. No new surface, view, notification,
or proactive behavior. The refusal reason reuses the places a conflict already
shows (card frontmatter, `bbx drive status`, the Drive child-state label).

## Smallest fix and budget

**Smallest fix:** read the doc with `includeTabsContent=true`; when it has more
than one tab, or the tab count is unknown, refuse the push and say so on the
card. About 150 changed lines. It stops the data loss but leaves tabbed docs
read-only and their Markdown concatenated. The boxholder asked for full tab
handling, so this plan ships the smallest fix as its first track (a usable
checkpoint on its own) and then builds per-tab pull and push on top.

**Tracks:** (1) service + fake gain tab reads, per-tab export, scratch import,
and `batchUpdate`; (2) refuse-on-tabs safety net with a visible reason; (3)
per-tab pull; (4) Markdown-to-tab copier (pure); (5) per-tab push; (6)
consumers of `content.ref` learn `tabs`; (7) agent guidance.

**Estimate (additions + deletions):** source and tests ≈ 2,100; authored
docs ≈ 150; generated output ≈ 0 (the agent guide regenerates from schema
instructions, a few lines). **BIG CHANGE.** The size comes from three places:
the copier and its fixture tests (≈ 450), the per-tab pull with its layout
transitions and identity rules (≈ 600 with tests), and the per-tab push with
its revision precondition, scratch lifecycle, and refusals (≈ 550 with tests).
The boxholder approved the scope ("full tab handling") and, asked about
the size on 2026-11-26, chose "Full size". Tracks 1–2 (≈ 450) end the data loss and are worth
landing even if the rest is cut.

**Spread of changed signatures** (searched `beebox/src` and `beebox/test`):
- `GoogleDriveService` interface (`src/services/google-drive/types.ts:99`):
  implementers are `createGoogleDriveService` (`core.ts:80`) and
  `createFakeGoogleDrive` (`fake.ts`). New methods only; no existing method
  changes shape except `getDocument`, whose return type gains `tabs`.
  `getDocument` callers: `handlers/docs/handler.ts` (`tryGetDocument`,
  `requireDocument`) only — `grep -rn "getDocument(" src` returns those two
  plus the definitions.
- `PushResult` (`connectors/google-drive/types.ts:38`): unchanged; the
  refusal reason travels in `FileState.extra` (see Track 2).
- `GdocSchema` (`src/schemas/gdoc.tsx:42`): gains optional `tabs` and
  `sync_problem`; `content` becomes optional. Readers of `content.ref`:
  `core/search/extract/core.ts:100-107,215-219`,
  `core/connector-owned-markdown.ts:31-52` (by filename),
  `connectors/google-drive/tracking.ts:252` (summary). Frontend reads only
  `conflict` (`frontend/src/lib/drive-card-display.ts:51`).

## Stated preferences this plan trades against

- Boxholder, via the handoff: "Never silently flatten a tabbed doc"; "Full
  tab handling: pull each tab so its content and boundaries survive … and push
  edits back per tab"; "Single-tab docs keep working as today; don't regress
  them"; Docs API off → "fail safe (refuse push when the doc might have tabs)
  and say so; don't guess."
- Engineering principle 4 (resilient and never silent): every refusal and
  every failed tab export is visible on the card and in the log; nothing
  degrades quietly.
- Principle 3 (validate at boundaries): per-tab export responses are checked
  for status and content type, because the endpoint returns a 429 HTML page.
- Principle 10 (testability): the copier and the layout decision are pure
  functions so unit tests reach them without the API.
- Memory "bias toward strict": the copier fails closed on any Docs element it
  does not know, rather than writing an approximation.
- Boxholder decisions on 2026-11-26, asked during plan review: scratch
  import docs in My Drive, tagged and swept and excluded from mirroring —
  "Acceptable"; loss of images, footnotes and comment anchors in an edited
  tab — "Same as today + per-tab warning"; layout conversion by sync with no
  migration script — "Sync converts"; single-tab upload race — "Accept
  narrow race"; size — "Full size".
- Trade-off taken against "one way to do each thing" (principle 8):
  single-tab docs keep today's whole-doc Drive upload, and multi-tab docs use
  the new per-tab path. Two push paths exist on purpose: the boxholder ruled
  out regressing single-tab docs, and the Drive import round-trips constructs
  the Docs API cannot write (horizontal rules, code blocks, checked boxes).
- Precedent: the gsheet handler (`handlers/sheets/handler.ts`) writes one
  file per sheet tab and keys state by file with a `tabGids` map in
  `state.extra`.

## What already exists

- **Docs handler** `src/connectors/google-drive/handlers/docs/handler.ts`.
  Pull exports the whole doc: `service.exportFile(file.id, MARKDOWN_MIME)`
  (handler.ts:220). Push uploads over the whole doc:
  `await service.updateFileContent(file.id, { mimeType: MARKDOWN_MIME, content: localContent })`
  (handler.ts:437-440). Conflict and whitespace refusals park
  `<basename>.remote.md` via `parkUpstream` (handler.ts:400-408). Reuse: the
  single-tab path stays as is; the multi-tab path reuses `parkUpstream`'s
  pattern per tab.
- **Lossy tally** `tallyLossyFromDocument(doc)` (handler.ts:77) walks
  `doc.body?.content`. Reuse: call it once per tab body and sum.
- **Service** `getDocument` calls `documents/<id>` with no query
  (`core.ts:191-197`). Rebuild: add `includeTabsContent=true`.
- **Docs API failure diagnosis** `handlers/docs/api-failure.ts`
  (`diagnoseDocsApiFailure`, `DocsApiOutcome`). Reuse for every new Docs API
  call (`batchUpdate`) so a disabled API reads the same way.
- **Sheets per-tab precedent** `handlers/sheets/handler.ts:61-155`:
  `safeFilename(tabTitle, "sheet")`, state key = bare filename, `tabGids` in
  `state.extra`, stale tab files unlinked. Reuse the shape (state keyed by
  file, tab id map in `extra`); the doc version adds nesting and an edit guard
  on deletion.
- **Card template** `createGdocTemplate` (`src/schemas/gdoc.tsx:140`). Extend.
- **Connector-owned Markdown** `connectorOwnedFilenames(owner)` returns
  `[\`${owner}.md\`, \`${owner}.remote.md\`]` (`core/connector-owned-markdown.ts:31-33`).
  Extend to tab files.
- **Search** `declareInputFiles` returns the single resolved `content.ref`
  (`core/search/extract/core.ts:100-107`); `bodyTextFor` reads `declared[0]`
  (`core.ts:215-219`). Extend to every tab ref.
- **Drive status** `driveCardSummary` already has a `tabs: string[]` field,
  filled from gsheet `sheets` (`tracking.ts:252-260`). Fill it from gdoc
  `tabs` too, and add the refusal reason.
- **Sync order** `syncDriveFile` runs `handler.push` then `handler.pull` on
  every pass for every synced file (`file-sync.ts:42-47`), and the pull
  exports every time (handler.ts:217-221). The per-tab export must not run on
  every pass (see Prior art: rate limit).
- **Fake** `createFakeGoogleDrive` (`src/services/google-drive/fake.ts`):
  documents hold `structure`, `exports` by MIME, `comments`. Extend with tabs.

## Prior art (external)

All verified on 2026-11-26 with live calls from a scratch probe, using an
OAuth grant with the box scopes (`drive`, `documents.readonly`), against
throwaway docs and one real tabbed doc the boxholder shared (read only; its
copies were deleted).

- **Drive Markdown export concatenates tabs with no boundary.** A 3-tab doc
  (one nested) exported as `# First heading … Beta paragraph in tab two.\n\nGamma paragraph in child tab.` —
  no marker between tabs. Adopted as a fact: the Drive export cannot feed a
  per-tab pull.
- **Drive Markdown upload over a tabbed doc deletes the other tabs.** After
  `PATCH upload/drive/v3/files/<copy>?uploadType=media` with Markdown, the doc
  had one tab: `tabs after upload: [["Tab 1",0,3]]`. The issue says "flatten";
  the real effect is deletion of every tab but the first, with their content.
- **Per-tab Markdown export exists but is undocumented.**
  `GET https://docs.google.com/document/d/<id>/export?format=md&tab=<tabId>`
  with the bearer token returns 307 to `*.googleusercontent.com`, which returns
  `200 text/x-markdown; charset=utf-8`. For a single-tab doc its output is
  byte-identical to the Drive export (`drive export == per-tab export: true`).
  Adopted for multi-tab pull only. Risk: Google can change it; the pull fails
  closed when it does (Track 3).
- **The per-tab export is rate limited.** Paced at 10 s: 12 of 12 returned
  200. Paced at 3 s: `1s:200 4s:200 7s:200 11s:429 14s:429 17s:200 20s:429 …`.
  The 429 body is an HTML page and there is no `Retry-After` header. A burst of
  30 got 4 × 200 and 26 × 429. Adopted: export only when Drive `modifiedTime`
  changed, pace calls, retry 429 with backoff, and never treat a non-Markdown
  body as content.
- **The Docs API reads tabs and writes one tab with only the `drive` scope.**
  `includeTabsContent=true` returns `tabs[]` with `tabProperties`
  (`tabId`, `title`, `index`, `parentTabId`, `nestingLevel`), `documentTab`
  (`body`, `lists`, `inlineObjects`, `footnotes`) and `childTabs`; without it,
  the response has a single `body` equal to the first tab. `documents:batchUpdate`
  with `tabId` in every `location`/`range` succeeded (200) with a token
  holding `drive` + `documents.readonly`, so no new OAuth scope is needed.
  https://developers.google.com/workspace/docs/api/how-tos/tabs
- **Google's own Markdown round trip is not exact.** For each tab of the real
  doc, export → import → export differed only in whitespace: trailing spaces
  on line ends, table delimiter rows `| ----- |` → `| :---- |`, cell padding.
  Today's single-tab push has the same drift. Evaluated only; the plan does not
  try to fix it.
- **What the Docs API cannot write** (probe, evaluated): horizontal rules (no
  request inserts one); fenced code blocks (Google's import marks them with
  private-use characters ``; inserting those and the monospace style
  exported as inline code `` `code line` ``, not a fence); checked checkboxes
  (the API structure carries no checked state — `'checked' anywhere in structure: false` —
  yet the export prints `[x]`); images from Markdown (`insertInlineImage` needs
  a public URL). The copier refuses a tab push that contains any of these.
- **Bullet glyph.** Google's Markdown import makes a `-` glyph list; no
  `bulletPreset` produces it, so a copied list uses `BULLET_DISC_CIRCLE_SQUARE`
  and exports as `*`. Bullets a person types in Google Docs are discs already.
  Accepted as a visible but harmless difference.
- **The scratch-import-and-copy approach round-trips real content.** For the
  real 5-tab doc, pushing each tab's own Markdown back into a throwaway copy:
  three tabs matched Google's own import exactly (one with 4 tables, 567
  requests), one improved on it (a link to another tab survived as `?tab=t.0`
  where the import dropped it to `()`), one table tab matched after a fix.
  Links between tabs export as `?tab=<tabId>` and import as `link.tabId`, valid
  when the target is the same doc.

- **Drive's `modifiedTime` lags a write by about two seconds** (found
  2026-11-27 by the live check, probe p17: `0.1s changed=false`,
  `1.8s changed=true` after a `batchUpdate`; the single-tab live check showed
  the same after an import). The pull right after this connector's own push
  records a time that then moves, which read as a remote edit at the next
  push (a false conflict; single-tab docs had it before this work). Adopted:
  wherever a Docs revision is stored, divergence and the per-tab export gate
  go by revision; `modifiedTime` stays only as the fallback for a card
  synced while the Docs API was unavailable.

No prior art found for a published Markdown → Docs `batchUpdate` converter
that matches Google's own Markdown dialect; the plan uses Google's importer as
the parser for that reason.

## Ontology

- **Doc** — a Google Doc (`application/vnd.google-apps.document`),
  identified by `drive.id`. Existing (`gdoc.tsx`).
- **Tab** — one tab of a Doc, identified by Google's `tabId` (`t.0`,
  `t.kau4wodb3akp`); has `title`, order, optional `parentTabId`. A tab is not a
  heading or a section. New in this codebase.
- **Single-tab doc / tabbed doc** — a Doc with exactly one tab, or more than
  one (counting child tabs). Decided at each pull from the Docs API; unknown
  when the Docs API fails.
- **Tab file** — the Markdown file in the card's attach scope that mirrors one
  tab of a tabbed doc: `<basename>.attach/tabs/<title path>.md`. Not used for a
  single-tab doc, which keeps `<basename>.md` (existing).
- **Tab layout / single layout** — which of the two file layouts a card is in;
  derived from the card's fields (`tabs` present or not), never stored
  separately.
- **Tab record** — `{ id, title, ref, parent? }` in the card's new `tabs:`
  list and the same data in `state.extra["docTabs"]` keyed by state file key.
- **Scratch doc** — a temporary Google Doc created by importing one tab
  file's Markdown through Drive, read once, then deleted. Never synced, never
  referenced by a card.
- **Tab copy** — the `batchUpdate` request list that rebuilds a target tab
  from a scratch doc's body. Produced by a pure function.
- **Conflict** (existing) — remote changed since the last pull; upstream is
  parked as `.remote.md`; card `conflict: true`.
- **Sync problem** — new: a push refusal or an incomplete tab read. A push refusal is a local edit the connector will not push right
  now, for a reason that is not a remote divergence (tab count unknown, tab
  content the copier cannot write, a leftover concatenated file). Nothing is
  parked; the edit stays pending; the card's `sync_problem:` holds the reason.
  Recomputed on every sync, so it clears itself when the cause goes away.
  Not a conflict: the person fixes the cause, not a merge.

## Tracks / scope

### Track 1 — Service and fake: tab reads and per-tab export

- **What.** Teach `GoogleDriveService` to read tabs and export one tab. The
  write calls (`importMarkdownAsDocument`, `deleteFile`,
  `batchUpdateDocument`) are specified here but land with Track 5, their
  first user.
- **Why.** `getDocument` sees only the first tab, and nothing can export or
  write one tab.
- **Direction.**
  - `getDocument(fileId)` requests `includeTabsContent=true`.
    `DocumentStructure` gains `tabs?: DocumentTab[]` where
    `DocumentTab = { tabProperties: { tabId: string; title: string; index?: number; parentTabId?: string; nestingLevel?: number }; documentTab?: { body?; inlineObjects?; footnotes?; lists? }; childTabs?: DocumentTab[] }`.
    The zod schema in `schemas.ts` gains the same, recursive through
    `childTabs`. With `includeTabsContent=true` the top-level `body`,
    `inlineObjects`, `footnotes` are absent (probe: top-level keys
    `title, revisionId, suggestionsViewMode, documentId, tabs, commentsViewMode`),
    so every reader goes through `tabs`.
  - `exportDocTab(fileId, tabId): Promise<string>` — the undocumented
    endpoint. Requires a 2xx response whose `content-type` starts with
    `text/x-markdown` or `text/markdown`; anything else throws
    `TabExportError` (`status`, `rateLimited: boolean`). Retries 429 up to 3
    times with 5 s / 10 s / 20 s waits.
  - A 200 Markdown body does not prove the right tab came back: if Google
    started ignoring `tab=`, every tab would get the first tab's Markdown. The
    handler checks each export against the structured read of the same tab
    (Track 3, `checkTabExports`).
  - `importMarkdownAsDocument(name, markdown): Promise<string>` — Drive
    multipart create with `mimeType: application/vnd.google-apps.document` and
    `appProperties: { bbxScratch: "1" }`; returns the new file id. The file
    lands in the account's My Drive root.
  - Folder mirroring never sees scratch docs: `DRIVE_FILE_FIELDS`
    (`core.ts:48-50`) adds `appProperties`, and the folder planner skips a
    child with `appProperties.bbxScratch === "1"` before it plans a card
    (`folder-plan.ts:216` emits `createFiles` today). Without this, a mount of
    My Drive's root would mirror an orphaned scratch doc into the box and its
    git history.
  - `listScratchDocuments(olderThan)` — Drive query
    `appProperties has { key='bbxScratch' and value='1' } and modifiedTime < …`,
    for the sweep in Track 5.
  - `deleteFile(fileId)`.
  - `batchUpdateDocument(fileId, { requests, requiredRevisionId? })` — Docs
    `documents/<id>:batchUpdate` with `writeControl.requiredRevisionId`.
  - Fake: `FakeDocument` gains `tabs?: FakeTab[]` (`id`, `title`, `parentId?`,
    `markdown`, `body?`, `inlineObjects?`, `footnotes?`). `getDocument` builds
    `tabs` from them. A doc without `tabs` presents one tab `t.0` carrying
    `structure.body`, `structure.inlineObjects` and `structure.footnotes`, so
    existing lossy tests keep their meaning. `exportDocTab` returns the tab's
    `markdown`; `failTabExport` lets a test inject 429s or a wrong-tab body.
    `getFile` returns a copy, so a test sees stale metadata the way the real
    sync does (finding: the fake hid the same-pass staleness by mutating the
    shared object). Track 5 adds: `importMarkdownAsDocument` stores a scratch
    doc whose body is one paragraph per Markdown line; `batchUpdateDocument`
    checks `requiredRevisionId`, records `{ fileId, tabIds, requests }` in
    `batchUpdateLog`, bumps `revisionId` and `modifiedTime`. Tests set the
    resulting remote tab Markdown themselves; the copier's correctness is held
    by its own fixture tests and the live check.
- **Vocabulary lock-ins.** `exportDocTab`, `importMarkdownAsDocument`,
  `deleteFile`, `batchUpdateDocument`, `TabExportError`, `DocumentTab`.
- **Depends on.**
  - `getDocument`'s only callers are in the docs handler: `grep -rn "getDocument(" beebox/src`
    → `core.ts:191` (definition), `fake.ts` (definition),
    `handler.ts` `tryGetDocument` and `requireDocument`. Verified.
  - Endpoint behavior and scopes: Prior art, probes p1, p2, p13, p14 (verified
    live).
  - `ky` follows the 307 and the signed `googleusercontent` URL needs no
    header: a `ky` client with the same `beforeRequest` auth hook as
    `createAuthedApi` returned `200 text/x-markdown; charset=utf-8` (probe p15,
    verified live).
- **First chunk.** Lands together with Track 2, because the
  `includeTabsContent` flag removes the top-level `body` the lossy tally reads
  today (`handler.ts:84-91`): types, zod schema, `getDocument` flag, fake tabs
  with the single-tab default, `exportDocTab`, and the tally rewritten to walk
  every tab including child tabs, recursing into table cells (today's walker
  skips equations and suggestions inside cells, `handler.ts:91-109`). Test: a
  synthetic doc whose child tab has a footnote and whose table cell holds an
  equation counts both.

### Track 2 — Safety net: refuse a push that could delete tabs, and say why

- **What.** Before any single-layout push, confirm the doc has exactly one
  tab. Otherwise refuse and record the reason.
- **Why.** This alone stops the data loss, and it covers the Docs-API-off
  case the per-tab path cannot help.
- **Direction.**
  - Push order for an edited single-layout `.md` becomes: no edit → return;
    unresolved `.remote.md` → skip (today); **conflict check → park** (today;
    by `modifiedTime` only when no revision is stored, see Prior art);
    whitespace check → park (today); **tab check** (new); upload. The conflict
    check runs before any refusal so a refusal can never hide a divergence
    (see the baseline rule below).
  - Tab check: `getDocument` is moved to be the last call before
    `updateFileContent` (today it runs before the whitespace export,
    handler.ts:390-421). It keeps today's revision comparison: a
    `revisionId` different from the stored one parks `.remote.md` as a
    conflict, exactly as `remoteDiverged` does today (handler.ts:395-399);
    only then is the tab count checked. If the read fails, refuse: "Could not confirm this Google
    Doc has only one tab (<diagnosed Docs API failure>); a push could delete
    its other tabs." If it reports more than one tab, refuse: "This Google Doc
    now has N tabs; pushing <basename>.md would delete all but the first."
    Track 3 replaces this sentence with the move instruction ("Move the edit
    in <basename>.md into the matching file under tabs/, then delete
    <basename>.md"), in the same commit that starts writing tab files, so no
    committed state tells the person to do something the connector cannot.
  - **Accepted residual race (boxholder decision, 2026-11-26: "Accept narrow
    race").** Drive's media upload is unconditional: a probe sent
    `If-Match: "bogus-etag"` and got 200 with the content replaced (probe p16).
    A tab added in the moment between the tab check and the upload is deleted,
    the same class as today's overwrite of a concurrent text edit. The
    atomic alternative (single-tab docs through the Docs API path) was declined
    because it refuses horizontal rules, code blocks, checked boxes and images.
  - **Baseline rule (pull).** The baseline is `lastModified`,
    `headRevisionId`, and Track 3's `tabsExportedRevision`. Pull sets it to the
    remote state it just read only when every content file is clean. When a
    push parks upstream, it records `state.extra["parked"] = { modifiedTime,
    revisionId }` of the parked copy; while any `.remote.md` exists, the
    baseline is that parked state and does not advance. When the person
    merges and deletes the `.remote.md`, the next push compares the remote
    against the revision they merged, so an edit made upstream during the
    merge parks again instead of being overwritten. With a pending edit and
    nothing parked, the baseline stays at the last reconciled state.
    `parked` is deleted when no `.remote.md` remains. Today's pull advances
    unconditionally (handler.ts:280-287), which is safe only because today's
    push never refuses before its conflict check, and which lets a merge of
    an R2 copy push over an R3 edit made during the merge.
  - Docs API failure at pull: single layout keeps today's behavior (Drive
    export; `headRevisionId` deleted, so the next push falls back to the
    `modifiedTime` check, as `remoteDiverged` does today). Tab layout leaves
    the whole baseline untouched, because no tab content was read; after
    recovery a clean card refreshes, and a dirty one is checked against the
    last revision it was exported from.
  - Refusal plumbing: push sets `state.extra["pushRefused"] = reason` and
    returns; every push starts by deleting that key, so it holds only the
    current pass's reason. Pull computes its own `pullProblem` (Track 3: tabs
    could not be read) for the pass. The card's `sync_problem:` field holds
    the non-empty reasons joined. It is named for both because a first
    `drive add` that cannot read the tabs has no push to refuse.
    `console.warn` the same sentences.
  - `syncDriveFile` refetches `getFile` after a push that wrote upstream
    (`pushResult.pushed` includes the content file), so the pull in the same
    pass records the post-push `modifiedTime`. Today it reuses the pre-push
    `file` (`file-sync.ts:28,42-47`), which records a stale `lastModified`
    after every successful push and makes the next edit's push see a false
    divergence.
  - Schema: `sync_problem: z.string().optional()` on `GdocSchema`, with
    instructions. Visibility: `driveCardSummary` gains `syncProblem`; `bbx
    drive status` prints it (text and JSON) like `Conflict:`; the browse
    response that projects `conflict` (`webapp/trpc/routers/status.ts:178`)
    also projects `syncProblem`; `drive-card-display.ts` maps it to a new
    child state `sync-problem` labelled "sync problem", and the gfolder child
    badge (`frontend/src/renderers/gfolder.tsx:62`) shows the reason as its
    title text.
- **Vocabulary lock-ins.** Card field `sync_problem`; `state.extra` keys
  `pushRefused`, `parked`; child state `sync-problem`.
- **Depends on.**
  - Push runs before pull in the same pass: `file-sync.ts:42-47`
    (`const pushResult = await handler.push(…); const pullResult = await handler.pull(…)`).
    Verified by reading. The only other `handler.pull`
    caller is `add-file.ts:124` (`grep -rn "handler.pull" beebox/src`), the
    first pull of a newly added file, where no reason exists yet.
  - `FileState.extra` persists across passes: `state.ts` merge keeps a
    writer's whole `FileState` (`state.ts:87-95`). Verified by reading.
  - `tryGetDocument` returns `{ doc: null, outcome }` on failure
    (handler.ts:161-176). Verified.
- **First chunk.** With Track 1. Tests: tabbed fake doc + single-layout edit
  → no `updateFileContent`, card has `sync_problem`; Docs API failing →
  refused with the diagnosed message; Docs API off while both sides edit, then
  back on → the next push parks `.remote.md` and does not upload (the baseline
  rule); push then pull through `syncDriveFile` with copied metadata → the
  stored `lastModified` is the post-push time; single-tab doc → pushes as
  today. One existing test changes on purpose: "a Docs API failure on push
  falls back to the modifiedTime conflict check"
  (`test/connectors/google-drive/handlers/docs.test.ts:655`) expects an upload
  while the Docs API is off; under the boxholder's fail-safe rule it now
  expects a refusal.

### Track 3 — Per-tab pull

- **What.** For a tabbed doc, write one tab file per tab and a `tabs:` list
  on the card.
- **Why.** Tab boundaries are lost today, and per-tab push needs a per-tab
  baseline.
- **Direction.**
  - Pure function `planTabFiles({ tabs, previous, dirty })` in
    `handlers/docs/tab-layout.ts`. Input: the tab tree in document order; the
    previous mapping `docTabs: { [file]: tabId }`; the set of files with a
    pending local edit. Output: `{ id, title, parent?, file }[]` for current
    tabs plus `orphans: { file, tabId }[]`. Rules:
    - A file is bound to one tabId for as long as it exists. A clean file
      follows its tab's title (rename = delete old file, write new path). A
      dirty file keeps its path and its tabId, even if the tab was renamed;
      the push writes by tabId, so a rename upstream does not strand the edit.
    - A dirty file whose tabId no longer exists is an orphan: kept, its mapping
      kept, its path reserved, and the push refuses it ("tab 'Menu' was
      deleted in Google Docs; its edit in tabs/Menu.md cannot be pushed").
    - New paths: `tabs/<safe title>.md`, child tabs under
      `tabs/<safe parent title>/<safe title>.md`; a path already reserved by
      another tabId, or a duplicate title at one level, gets `_2`, `_3`
      (`safeFilename` already turns spaces into underscores).
      So a new tab named like a deleted one never inherits the deleted tab's
      pending edit.
  - **Export check** (`checkTabExports(tabs, exports)`, pure), aimed at
    the realistic failure: the undocumented endpoint starts ignoring `tab=`
    and returns one tab's Markdown for every tab. Two rules, either failing
    the whole export like a 429: (a) for each tab, the words of its text from the
    Docs structure appear in order among the words of its export (words,
    not characters: the exporter inserts link URLs, footnote markers and
    escapes between them, which a character comparison would reject); (b) two tabs
    whose structure plain text differs at all (compared unreduced, so `C++`
    and `C--` count as different) must not receive identical exports. Push
    uses rule (a) on every export it consumes (conflict park, whitespace
    check).
    A wrong tab whose text happens to contain the target's text passes (a);
    that needs Google to return a *different specific* tab, which no observed
    or plausible endpoint failure does. Accepted.
  - Pull, tabbed doc: export tabs only when the Docs `revisionId !==
    state.extra["tabsExportedRevision"]`, a tab file is missing, or the tab set
    changed. Exports run one at a time, 2 s apart. If any export fails, the
    pull writes no tab file, keeps the baseline (`lastModified`,
    `headRevisionId`, `tabsExportedRevision`) at its old values, and records
    `pullProblem` = "Could not read every tab of this Google Doc (<reason>);
    retrying on the next sync." On a first pull (`drive add`, no previous
    files) the card is still written, with `tabs:` from the structured read,
    no `content`, and that reason, so the person sees why the files are
    missing. On success it writes each tab file under the same rule as
    today's single file (never overwrite a local edit), with the baseline
    rule of Track 2, records hashes in `state.contentHashes` keyed by
    `tabs/...`, `docTabs`, and `tabsExportedRevision`.
  - Unknown provenance: a tab path that exists on disk with no stored hash
    (bookkeeping lost, or a file an agent wrote there) and different content
    is not overwritten. The pull writes the export beside it as
    `<path>.remote.md` and marks the card `conflict: true`, the existing
    "merge, then delete `.remote.md`" flow. Same rule for the old
    `<basename>.md` during a layout change.
  - Layout change single → tabbed: the old `<basename>.md` is deleted when it
    is clean and kept when it is dirty (Track 2 refusal names it). Tabbed →
    single: clean tab files are deleted, `<basename>.md` is written by today's
    code, dirty tab files are kept and refused. An existing `.remote.md`
    anywhere in the attach scope is never deleted by a layout change.
  - Lossy: the Track 1 tally, per tab and summed. The card's `lossy:` holds
    the sum; each `tabs:` entry also carries its own non-empty `lossy:` so an
    agent editing one tab sees what that tab's push would replace.
  - Card: `content` omitted for a tabbed doc; `tabs:` list of
    `{ id, title, ref: attach/tabs/…, parent? }`. Schema: `content` becomes
    optional; a refine requires exactly one of `content` or `tabs`.
- **Vocabulary lock-ins.** `tabs/` subdirectory in the attach scope; card
  field `tabs` with `id`, `title`, `ref`, `parent`; `state.extra` keys
  `docTabs`, `tabsExportedRevision`.
- **Depends on.**
  - `safeFilename` exists (`src/lib/safe-filename.ts:10`) and is what sheets
    use. Verified.
  - Attach-scope moves carry subdirectories: the move renames the whole
    attach directory, `await fs.rename(from, to)`
    (`src/core/card-files/move-phase2.ts:102`). Verified by reading.
  - Rate limit numbers: Prior art (verified live).
- **First chunk.** `planTabFiles` with table tests (nesting, duplicate
  titles, clean rename moves the file, dirty rename keeps path and tabId,
  deleted tab with dirty file becomes an orphan, and: delete `Menu`, create a
  different `Menu`, two passes with the old file dirty → the new tab gets
  `Menu_2.md`); `checkTabExports` tests (escaped `\+`, table pipes, a
  link `[guide](https://example.test)`, every tab given the first tab's
  Markdown → fails). Then the pull and card
  change with fake-based tests: first pull of a 3-tab doc; unchanged
  `modifiedTime` → zero exports; one 429 → no files written, baseline not
  advanced, card says why; first `drive add` with a 429 → card written with
  the reason; local edit in one tab survives a remote change to another; an
  unknown-provenance file at a tab path → `.remote.md`, not overwritten.

### Track 4 — Markdown-to-tab copier (pure)

- **What.** `buildTabCopy({ scratch, targetTabId, existingTabIds })` in
  `handlers/docs/tab-copy.ts` returns either `{ ok: true, requests }` or
  `{ ok: false, unsupported: string[] }`.
- **Why.** The Docs API is the only way to write one tab, and it takes
  requests, not Markdown.
- **Direction.** The spike in the session scratchpad (`copier.mts`, about 130
  lines) is the starting point. It builds back to front: every insertion lands
  at the start of the tab, so ranges computed for one block never shift when an
  earlier block is inserted later. Per block:
  - paragraph runs: one `insertText`; `deleteParagraphBullets`, then
    `updateParagraphStyle` (namedStyleType, alignment, indents, spacing), then
    `updateTextStyle` with `fields: "*"` per run; a list run gets leading tabs
    per nesting level and one `createParagraphBullets` (preset from the list's
    level-0 glyph: numbered → `NUMBERED_DECIMAL_ALPHA_ROMAN`, symbol →
    `BULLET_DISC_CIRCLE_SQUARE`, neither → `BULLET_CHECKBOX`). Order matters:
    the spike lost blockquote indents until `deleteParagraphBullets` moved
    before `updateParagraphStyle`.
  - tables: `insertTable`, reset the paragraph it creates, then fill cells last
    to first. Cell paragraph index measured live: table at `at+1`, first row
    at `at+2`, each row `1 + 2 × columns`, cell paragraph at `cellStart + 1`.
    The source's empty paragraph before a table is dropped because
    `insertTable` makes its own.
  - the last paragraph merges into the tab's final newline.
  - links with `tabId` are kept only when the id is in `existingTabIds`;
    otherwise the result is unsupported ("link to a tab that no longer exists").
  - anything else — `horizontalRule`, `inlineObjectElement`,
    `footnoteReference`, `equation`, `pageBreak`, `richLink`, `person`,
    private-use characters (code blocks), any unknown key — is reported in
    `unsupported` with a readable name.
  - checked checkboxes are invisible in the structure, so the handler checks
    the tab file's Markdown for `- [x]` list items before importing (Track 5).
  - fields copied are an explicit allow-list: paragraph style (the seven
    named above) and text style (`fields: "*"` with the run's whole
    `textStyle`). A paragraph-style key outside the allow-list that differs
    from the default is reported as unsupported rather than dropped, so
    whatever the importer produces that the copier does not reproduce stops
    the push. A `sectionBreak` other than the body's first element is
    unsupported.
  - Scope of the refusal, stated plainly. The copier sees only what the
    edited Markdown carries. Features of the *current* tab that Markdown never
    carried (images, footnotes, comment anchors, drawings) are replaced by the
    push, exactly as today's single-tab push replaces them for the whole doc;
    the per-tab `lossy:` entry is the warning, as it is today. Images *written
    in the Markdown* (`![](…)`) are refused.
- **Vocabulary lock-ins.** `buildTabCopy`, `TabCopyResult`.
- **Depends on.** Live round trips (Prior art): synthetic doc and the real
  doc's tabs. Fixtures for unit tests are recorded from the synthetic probe doc
  (generic text), never from the real doc.
- **First chunk.** The function plus unit tests on recorded scratch bodies:
  paragraphs and styles, nested lists, a table, a blockquote, a tab link, and
  each unsupported element.

### Track 5 — Per-tab push

- **What.** Push each edited tab file into its tab, atomically, after the
  same conflict and whitespace checks as today.
- **Why.** The boxholder asked for per-tab push.
- **Direction.** For a card in tab layout with edited tab files. Let
  `base` = the stored `headRevisionId` (the revision the tab files were
  exported from, under Track 2's baseline rule).
  1. Unresolved `.remote.md` anywhere in the attach scope → skip (today's
     rule, widened to the scope).
  2. One `getDocument`. If it fails → refuse (Track 2 plumbing), never
     write. Edited files whose tabId is not in the returned tree are orphans
     → refuse naming them, before any export (an orphan's tab cannot be
     exported). No `base` → refuse; under Track 2's rule a tab-layout card
     only lacks `base` if it never completed a tab export, so this is the
     first-pull-failed case.
  3. Conflict check: diverged when the read's `revisionId` differs from
     `base` (by revision only: see "Drive's modifiedTime lags" in Prior art).
     each edited tab and park it as `tabs/<…>.remote.md`, record `parked`;
     card `conflict: true`.
  4. Refuse when: the old concatenated `<basename>.md` is dirty; an edited
     file has a checked checkbox.
  5. Whitespace check per edited tab against a fresh export of that tab
     (the remote is at `base`, so the export is the text the edit started
     from), as today's `stripsUpstreamTrailingWhitespace` does for the whole
     doc (handler.ts:414-428); park that tab on refusal.
  6. Sweep: delete scratch docs tagged `bbxScratch` older than one hour
     (`listScratchDocuments`), so a crash between create and delete leaves an
     orphan for at most one hour plus one sync.
  7. For each edited tab: `importMarkdownAsDocument("Bee Box scratch — safe to delete", markdown)`,
     `getDocument`, `deleteFile` in `finally`; `buildTabCopy`. Any
     `unsupported` → refuse the whole push, naming the tab and the constructs
     ("tab 'Menu' contains a horizontal rule and a code block, which the
     Google Docs API cannot write into a tab").
  8. One `batchUpdateDocument` for all edited tabs, with
     `requiredRevisionId: base`. Per tab, a `deleteContentRange` over the
     tab body read in step 2 (after step 3 that read is at `base`, so its ranges are the
     ranges the precondition protects), then its copy requests. Any edit since
     `base` — including one made during the scratch imports — fails the whole
     batch with `400 INVALID_ARGUMENT` "The required revision ID … does not
     match the latest"; the push writes nothing, logs it, and the next pass's
     step 3 parks the conflict.
  9. Store the pushed files' hashes. Track 2's refetch gives the same-pass
     pull the new `modifiedTime`, so it re-exports and rewrites the tab files
     from upstream (the `-`→`*` glyph and whitespace drift show up here, same
     class as today's push).
- **Vocabulary lock-ins.** `tabs/<…>.remote.md`; scratch doc name and the
  `bbxScratch` app property.
- **Depends on.** `parkUpstream` pattern (handler.ts:400-408), verified;
  `writeControl.requiredRevisionId` (https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate#WriteControl):
  a write with the current revision returned 200; a second write with the same,
  now stale, revision returned `400 INVALID_ARGUMENT` "The required revision ID
  '…' does not match the latest" (probe p15, verified live).
- **First chunk.** The three write calls on the service and fake, then steps
  1–9 with fake tests: one edited tab → one batch to that tab only, with
  `requiredRevisionId` = the stored revision; remote changed → parked
  `.remote.md` for that tab, no batch; remote edited during the scratch import
  (fake bumps the revision when the scratch doc is created) → batch rejected,
  nothing written, next pass parks; unsupported → refused, no batch, scratch
  doc deleted; scratch delete happens even when `getDocument` throws;
  trailing-space damage in a nested list on the second tab → parked; no stored
  revision → refused.

### Track 6 — Consumers of `content.ref`

- **What.** Search, connector-owned Markdown, Drive status read `tabs`.
- **Why.** They assume one `.md` per gdoc and would miss or lint tab files.
- **Direction.** `declareInputFiles` returns every tab ref (or the one
  `content.ref`); `bodyTextFor` joins tab files in order, each preceded by
  `# <tab title>` so search sections carry the tab name.
  `isConnectorOwnedMarkdown` accepts `<owner>.attach/tabs/**/*.md` (and
  `.remote.md`) when `<owner>.gdoc.card` exists. `driveCardSummary.tabs`
  reads gdoc `tabs` titles.
- **Depends on.** Readers listed under Smallest fix (grep of `content` /
  `gdoc` across `src`, results in this session); frontend reads no
  `content.ref` for gdoc (`grep -rn "content" src/frontend/src/lib/drive-card-display.ts`
  → no hit). Verified.
- **First chunk.** All three with their existing test files extended.

### Track 7 — Agent guidance

- **What.** Update the gdoc schema instructions and the Drive skill text.
- **Direction.** Gdoc instructions: tab layout (one file per tab under
  `tabs/`, `tabs:` lists them), editing a tab pushes only that tab, what a
  `sync_problem:` means and what to do for each reason, constructs that block
  a tab push, and that `lossy:` now counts every tab. Remove the paragraph
  implying one `.md` per card. `guidance-sync/skills/content.ts:96` conflicts
  line names tab `.remote.md` files.
- **First chunk.** Text edits, `pnpm lint:guide`, `pnpm doc-check`.

## Could this be simpler?

The simplest version is Track 2 alone: refuse every push of a tabbed doc. It
fails the boxholder's request ("push edits back per tab") and leaves tab
boundaries lost on pull, so a tabbed doc becomes read-only.

A middle version keeps one `.md` with HTML-comment tab markers instead of tab
files. It avoids Track 6 and the layout change, but an agent edit can damage a
marker, search and the app view show no tab boundaries, and the boxholder
pointed at the per-file sheets precedent. Rejected.

Generating Docs requests directly from our own Markdown parser instead of
Google's importer needs the same request builder plus a parser that must match
Google's Markdown dialect (escapes, `\+`, table alignment, `☐`). The importer
costs three extra API calls per edited tab and nothing else. Rejected.

Pulling every tab on every pass (no `modifiedTime` gate) would be simpler but
trips the per-tab export rate limit with one five-tab doc.

## Subplans

None. The copier is the one open-ended piece, and the spike already settled
its design.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Docs API off at push of a single-layout doc | Track 2 test | refuse, `sync_problem` with diagnosis | clear |
| Doc gains a tab upstream while the local `.md` has an edit | Track 2/3 test | old `.md` kept, refused, tab files written | clear |
| Per-tab export returns 429 HTML | Track 3 test (fake 429) | retry ×3, then no write, state not advanced, `sync_problem` | clear |
| Per-tab endpoint removed or changed by Google (non-Markdown content type) | Track 1 unit test on content-type check | `TabExportError`, same as 429 path | clear |
| Tab deleted upstream while its file has a local edit | Track 5 test | file kept, push refused naming it | clear |
| Two tabs with the same title | `planTabFiles` test | `_2` suffix | clear |
| Edited tab contains HR / code block / image / checked box | Track 4/5 tests | push refused naming constructs | clear |
| Remote edited between the conflict check and `batchUpdate` (including during scratch import) | Track 5 fake test | `requiredRevisionId: base` → 400 → nothing written, next pass parks | clear (log + conflict next pass) |
| Tab added upstream between the single-tab check and the Drive upload | none (window is one HTTP round trip) | accepted residual race, boxholder decision | silent; same class as today's concurrent-edit overwrite |
| Both sides edit while the Docs API is off; API comes back | Track 2 test | baseline rule keeps the old baseline; next push parks | clear |
| Per-tab export returns 200 Markdown for the wrong tab | Track 3 `checkTabExports` test | export rejected like a 429 | clear |
| A file at a tab path with no stored hash (bookkeeping lost, agent-written) | Track 3 test | not overwritten; export parked as `.remote.md`, `conflict: true` | clear |
| A refusal and a failed comments read in the same pass | none | the reason is logged at once and reaches the card on the next pass whose pull succeeds | late, not silent; accepted after review round 3 |
| Same-pass pull records pre-push metadata | Track 2 test through `syncDriveFile` | `getFile` refetched after a write | clear |
| Scratch doc delete fails, or the process dies between create and delete | Track 5 test | `finally` + warn naming the file id; tagged sweep deletes orphans older than one hour | clear (log); the doc "Bee Box scratch — safe to delete" stays in My Drive until the next push's sweep |
| `batchUpdate` partially applies | none needed | Docs applies a batch atomically (documented: "If any request is not valid, then no requests will be applied") | n/a |
| Pull after a successful push rewrites the tab file with Google's drift (`*` bullets, whitespace) | Track 5 test | expected; same class as today's single-tab push | clear (file diff in git) |

No critical gaps: every row has handling and is visible.

## Agent-flow / user-flow edge cases

**Walk 1 — the boxholder's case: agent edits the "Menu" tab of a 5-tab doc.**
1. Before this plan's pull runs, the card is single layout with the
   concatenated `<basename>.md`. First sync after deploy: push sees no local
   edit (hash equal) and returns (handler.ts:367-370); pull (Track 3) reads 5
   tabs, exports 5 tabs about 2 s apart, deletes the unedited old `.md`,
   writes `tabs/*.md`, writes the card with `tabs:` and no `content`.
2. The agent edits `tabs/Menu.md` and commits.
3. Next sync: push (Track 5) finds one edited file, maps it to its tabId,
   reads the doc once (conflict check against `base`), exports Menu for the
   whitespace check, sweeps old scratch docs, imports into a scratch doc,
   builds the copy, deletes the scratch doc, sends one `batchUpdate` with
   `requiredRevisionId: base`. Other tabs are untouched upstream.
4. `syncDriveFile` refetches the file; the pull in the same pass sees the new
   `modifiedTime`, exports 5 tabs, rewrites `tabs/Menu.md` from upstream,
   keeps the others unchanged, and advances the baseline (all files clean).
5. Variant: a collaborator types in Menu while step 3 runs. The batch fails on
   the revision precondition; nothing is written; the pull keeps the old
   baseline because `tabs/Menu.md` is still dirty; the next pass's step 3
   sees the new revision and parks `tabs/Menu.remote.md`.
6. Way out: deleting the card stops sync as today; the attach scope, `tabs/`
   included, goes with it.

**Walk 2 — Docs API disabled on the box's project.** Pull: `getDocument`
fails, `headRevisionId` absent, Drive whole-doc export as today for a single
layout card (written only when the local file is clean), card keeps its
layout. If the card is in tab layout, tab files are left as they are (no tab
info, no export). Push of any edit is refused with the diagnosed message,
after the `modifiedTime` conflict check. If the remote also changes while the
edit waits, the baseline rule keeps the old `lastModified`, so when the API is
enabled the next push parks `.remote.md` instead of uploading. The refusal
reason clears on the first pass after the API is enabled, because it is
recomputed each push.

**Walk 3 — a single-tab doc, nothing about tabs.** Pull is today's code,
with the tally walking `tabs[0]` and the baseline rule. Push needs `getDocument` to report one tab; it does; the
Drive upload runs as today. The only new failure is Docs API off, which is the
boxholder's fail-safe rule.

- Wrong tag / wrong field: an agent might edit `<basename>.md` on a tabbed
  card after the layout change. ADDRESSED: the file is deleted when unedited;
  an edited one is refused with a message naming the tab files.
- Stale ref: a tab renamed upstream. ADDRESSED: a clean file moves to the new
  title; a dirty file keeps its path and tabId and pushes to the renamed tab.
  A deleted tab's dirty file is an orphan, refused, and its path is reserved
  (Track 3).
- Two agents touching the same card: same as today; the sync holds the
  connector lock (`lock.ts`) and git serializes the files.
- Hand-edit drift: a person types `[x]` in a tab file. ADDRESSED: refused with
  reason (checked boxes cannot be written per tab).
- Fabricated free-form value: `sync_problem` is connector-written only;
  instructions say not to edit it, and pull rewrites it every pass.
- Validation error UX: each refusal sentence names the file, the cause, and
  what to do.
- Partial migration / transition state: a card is in single or tab layout
  per pull; a pass mid-transition (export failure) leaves the previous layout
  and refuses pushes. ADDRESSED in Track 3.
- Stored state that never clears: `pushRefused` is deleted at the start of
  every push; `pullProblem` is computed fresh by every pull; `parked` is
  deleted by the first pull that finds no `.remote.md`; `tabsExportedRevision` advances only on a full
  successful export; `docTabs` keeps an entry only while its file exists, and
  is deleted when the doc returns to single layout with no dirty tab files.
  The baseline (`lastModified`, `headRevisionId`) stops advancing while an
  edit is pending and resumes when the file is pushed, reverted, or the
  upstream is parked.

## NOT in scope

- Pushing constructs the Docs API cannot write (HR, code block, checked box,
  image). Refused instead; revisit if Google adds the requests.
- Preserving comments anchored in an edited tab, and images or footnotes in
  it. Today's single-tab push already replaces the whole doc; per-tab push
  limits the same loss to the edited tab. `lossy:` warns as today.
- Paragraph-level diff push (only touching changed paragraphs). Would keep
  comments and images in the edited tab, but needs mapping Markdown blocks to
  Docs paragraphs; a follow-up issue if wanted.
- Creating, deleting, renaming, or reordering tabs from the box. A new local
  file under `tabs/` is not pushed; instructions say so.
- Fixing Google's Markdown round-trip whitespace drift.
- Paired documents (`issues/exploration/2026-11-24-paired-documents-reject-one-sided-edits.md`).

## Residual risks after diff review

Cross-model diff review (codex gpt-6.2-astra, two rounds; gpt-6.2-sol
verification) found and fixed 19 defects. These remain, each needing an
unlikely combination, accepted under "stop over-engineering rare failures":
- A `.remote.md` parked by the old code while the remote then moved again:
  the merge can push over the newer edit (the old code had this already).
- First single-tab push after a Docs API outage: a collaborator edit landing
  in the second between the export and the final read is overwritten.
- A filesystem write or unlink failing partway through a park or a layout
  change: a sidecar or a deletion can be left out of the sync commit.
- A lost `batchUpdate` response: the next sync parks the connector's own
  applied edit as a conflict (no data lost; the person deletes the copy).
- A persistently failing tab export while a merge is pending re-parks the
  merged tab until a pull succeeds.
- An edit made during a rename's export window: the file survives but is no
  longer bound to its tab.
- Comment anchors in an edited tab are not attributed per tab: the
  card-level comments sidecar holds them, but no per-tab warning says a push
  can orphan them (needs the boxholder's call on how to present it).

## Open design questions

1. Pacing value. Lean: 2 s between exports with the 429 retry ladder; a
   five-tab doc costs about 10 s per changed pull.

## Knowledge audits

New agent-facing concepts: tab files under `tabs/`, and `sync_problem`. Add
`knows_directly` entries in `beebox/src/dev/knowledge-audits.yaml`: "a synced
Google Doc with tabs: which file do you edit to change one tab" and "a gdoc
card has `sync_problem:` — what does it mean and what do you do". Run before
landing.

## What will hold this after it ships

- Pure-function unit tests: `planTabFiles` (layout decisions) and
  `buildTabCopy` (request building on recorded scratch bodies). These hold the
  risky decisions.
- Handler tests on the fake, one file per module under
  `test/connectors/google-drive/handlers/docs/` (`single-push`, `tab-pull`,
  `tab-push`, `tab-layout`, `tab-export-check`, `tab-copy`): layout
  transitions, refusals, export failure, per-tab push routing, the pinned
  baseline, and the modifiedTime lag.
- A live check script, `pnpm gdoc-tabs-live --token-file <path>`
  (`beebox/src/dev/gdoc-tabs-live.ts`), run by hand: a throwaway tabbed doc
  and a throwaway single-tab doc through pull and push on the real service,
  deleted at the end. Not part of the suite (needs a grant). Run on
  2026-11-27: all nine checks pass, including "the pushed tab pulls back as
  Google's own Markdown for the edit" (modulo `-`→`*` bullets) and two
  single-tab edits in a row without a false conflict. No new test tier.

## Implementation order

1. Tracks 1 and 2 together (tab reads, per-tab export, tally over all tabs,
   safety net, baseline rule, metadata refetch, refusal visibility). Commit:
   usable on its own; it ends the data loss.
3. Track 3 with Track 6 (`planTabFiles`, per-tab pull, schema `tabs`, the
   `content.ref` readers, and the Track 2 message change), so no commit
   writes tab files that search or lint cannot read. Until Track 5, a dirty
   tab file is refused with "per-tab push is not available yet".
4. Track 4 (copier + fixtures).
5. Track 5 (write calls, per-tab push), live check including a
   stale-revision push.
6. Track 7 (guidance), knowledge-audit entries.
Run `pnpm layout-check` with stubs for `tab-layout.ts` and `tab-copy.ts`
before chunk 2.

## Rollout shape

Tests first per track, as named above.

**Migration decision.** The layout change for already-synced tabbed cards
is done by the connector's own pull, not by a `bbx engine migrate` script. A
script cannot do it: the per-tab content exists only in Google, and a
migration runs offline over files on disk. What the bbx-migration rules
protect is box-authored content and meaning; the pull keeps both:
- a clean concatenated `<basename>.md` is Google's export, regenerated from
  Google into tab files;
- a dirty one is kept and refused with a message naming the tab files;
- a file at a new tab path with no stored hash is never overwritten (parked
  as `.remote.md`, Track 3);
- an existing `.remote.md` is never deleted;
- an interrupted conversion (export failure) leaves the old layout and
  retries next pass, and a rerun is idempotent because writes happen only
  after every tab exported.
Single-tab cards do not change on disk. Cards convert as they sync. No
dual-format reader is added, so there is no compatibility path to retire. The
boxholder chose this ("Sync converts", 2026-11-26).
