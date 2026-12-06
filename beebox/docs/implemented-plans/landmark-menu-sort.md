---
title: "Place menu: choose the landmark order"
status: implemented
workstream: landmark-sort
issues:
  - ../../../issues/closed/features/2026-08-06-landmark-list-sort-modes-used-name-tree.md
---
# Place menu: choose the landmark order

The place menu's "Switch to" list has one fixed order, most recent chat first.
On a box with many landmarks that order serves only the person who wants to go
back to a recent chat. This plan adds a sort control with four orders: recent
chat, recent file activity, name, and folder.

**Issues addressed:** `issues/features/2026-08-06-landmark-list-sort-modes-used-name-tree.md`
(its mode list is replaced by the boxholder's four orders). Searched
`issues/` for "landmark" + "sort", "order", "alphabetical", "tree": no other
open item. `issues/closed/features/2026-10-05-landmark-menu-search.md` is the
search feature this control sits beside.

## Design

### Situations

1. Priya has 150 landmarks. She worked on a project's files yesterday from the
   file browser, with no chat. She opens the place menu to start a chat there.
   Recent chat puts that landmark far down. She wants the landmarks whose
   files changed recently at the top.
2. She knows the name of the landmark she wants. She wants an alphabetical
   list to scan.
3. She thinks in folders: "it is one of the projects under Household". She
   wants landmarks that sit in one folder to sit together, under their parent.
4. A new box has six landmarks. It does not want a sort control at all: the
   whole list fits, and the control is clutter.

### Right place, right time

The control appears in the "Switch to" header row, next to the search button,
and only when that button appears (more than 15 landmarks; the boxholder lowered it from 20 on 2026-12-06). It is a
borderless sort icon that opens a row of four choices, each an icon with a
word under it: a chat bubble for **Recent chat** (default), a clock for
**Recent files**, "A–Z" for **Name**, "/a–z" for **Folder**. Picking one
closes the row. The choice is remembered per box in this
browser. With 15 or fewer landmarks there is no control and the list is in
recent-chat order, whatever was stored before.

- **Recent files**: landmarks whose content files changed most recently come
  first. A change is a commit that touched the file, or an uncommitted change
  in the working tree (dated by the file's mtime): view saves through
  `/api/files` do not commit (`src/webapp/routes/api/register/files-write.ts:8`,
  "Writes do NOT auto-commit"), and they are the main no-chat edit. Landmark
  cards themselves (`*.landmark.card`) do not count: the daily
  `refresh-intentions` procedure commits intention edits to them
  (`docs/landmarks.md`, "Who writes it"), which is not the person's activity.
  A file belongs to the deepest landmark that contains it; the root landmark
  holds content files that no other landmark holds. Landmarks with no change in
  the window that is read keep their recent-chat order, after the ones that
  have activity.
- **Name**: alphabetical by label, every row (the root has no special place).
- **Folder**: ordered by directory path. A landmark inside another listed
  landmark's directory is indented one step under it. On the largest real box
  checked (151 landmarks), 144 of 150 non-root landmarks sit under another
  landmark. Where two or more landmarks share a parent folder that is not
  itself a listed landmark, a small muted header row names that folder
  (relative to the nearest landmark above it) and they indent under it.

While a search query is typed, the matches keep the chosen order; Folder drops
the indentation, because the parent rows are filtered out.

### Spirit

Serves "feel like a place": the menu can follow how the person thinks of their
box (by time, by name, by place). Risk: "feel possible" — more controls in a
small menu. Guard: the control exists only on boxes large enough to have
search.

### Trust

No action is taken on the person's behalf. The choice is a view preference.

### Wrong or nothing

- Recent-files data is still loading: the rows and search stay usable in
  recent-chat order with a one-line "Sorting by recent files…" status above
  them; later opens show the cached order and refresh behind it.
- The file-activity read fails (no git, a git error): the list shows a
  one-line notice "Couldn't read file activity" above the rows, in recent-chat
  order, and the error is logged. The person can still pick a landmark.
- A box that is not a git repository: same as failure. Boxes are git
  repositories in practice.

## Smallest fix and budget

Smallest fix: client-only Name and Folder orders, no Recent files. That leaves
one of the boxholder's four orders out, so it is not the fix.

Chosen design, two tracks:

- Track A: a server query `landmarks.fileActivity` (git log over `_content/`,
  cached by HEAD) — about 110 lines source, 90 test.
- Track B: client sort function, the select, persistence, Folder indent —
  about 150 lines source, 120 test.

Estimate: about 470 lines source and tests, about 20 lines authored docs (this
issue body, a mention in the landmark docs if one describes the menu), no
generated output. Changed types: `SwitchLandmark` gains no field (indent is
computed in the client); `LandmarkList` gains `order` and `fileActivity` props
(1 caller, `PlacePill-panels.tsx`, plus the phone-search test).

## Stated preferences this plan trades against

- Boxholder: "I'd like if I could change landmark sort, at least when there's
  a lot of landmarks. Maybe search is suppressed when there's not many
  landmarks too? Same thing. … recent chat … recent file activity, and
  alphabetical, and by filename (meaning landmarks that share a superdirectory
  will show up together, and grouped)."
- The landmark-menu-slow work (merged as b2257a4d7) made the menu fast. The
  default path (`chat.placeMenu`) does not change; the git read runs only for
  Recent files.
- Memory/feedback: minimize invented concepts. Persist with `localStorage` as
  Browse does; no new settings store.

## What already exists

- `chat.placeMenu`, `src/webapp/trpc/routers/chat/place-menu-procedure.ts:70`,
  returns rows already in recent-chat order: "most recently active landmark
  first … then root, then alphabetical by label" (file header). Reused as the
  base order and the fallback for Recent files.
- Search threshold: `PlacePill-panels.tsx` `landmarks !== null && landmarks.length > 20`
  and `PlacePill-landmarks.tsx` `const searchable = landmarks !== null && landmarks.length > 20;`.
  Both are the same literal; this plan names it once (`LANDMARK_SEARCH_MIN`)
  and uses it in both places and for the sort control. The boxholder then
  lowered it to 15 (2026-12-06), which moves search with it.
- `Button` (`intent="ghost"`, icon-only) for the sort icon, as the search
  button beside it already is (`PlacePill-panels.tsx`). Reused.
- The switch menu is `<Menu kind="navigation">` (`PlacePill.tsx`), "a list of
  links, whose rows carry no menu role" (`Menu.tsx:44`), so a select inside it
  does not fight menu arrow-key handling.
- localStorage preference precedent: `pages/browse/components/BrowseSidebarBody/hook.ts`
  (`readStoredMode`/`writeStoredMode`, try/catch, default on failure). Copied in shape.
- `useIdlePrefetch` and `useLazyMenuOpen` (`PlacePill.tsx`) gate and warm the
  menu query; the file-activity query uses the same gate.
- Git access: `boxGit(boxRoot)` (`src/lib/git/env.ts:115`) and `getHead`
  (`src/lib/git/core/operations.ts:555`). Reused.
- The landmark root dir "" means `_content/` on disk (`src/core/landmark/root-dir.ts`
  `landmarkScanRelDir`). Non-root `dir` values are box-relative physical paths.

## Prior art (external)

No decision depends on an external premise beyond git's `log` options
(`--relative`, `--name-only`, `--no-renames`, `:(exclude)` pathspec), which
were run against two real boxes (see Track A).

## Ontology

- **Landmark order** (new): one of `chat | files | name | folder`. The
  client-side choice of row order in the switch menu. Not a server field. Not
  shared with the Landmarks page.
- **File activity** (new): for each landmark dir, epoch ms of the newest
  commit that changed a content file owned by that landmark. Identified by
  landmark `dir`. Not file mtime, not uncommitted edits.
- **Owning landmark** (new term, computed): for a file path, the deepest
  listed landmark whose dir contains it; root ("") when none.
- `SwitchLandmark` (existing, `PlacePill-landmarks.tsx`): unchanged.

## Tracks / scope

### Track A — `landmarks.fileActivity`

- **What:** a tRPC query taking `{ dirs: string[] }` (the listed landmark
  dirs the client already holds, sorted and deduplicated so the query key is
  stable) and returning `{ latest: Record<string, number> }` — for each dir
  with activity, the newest change time in ms.
- **Why:** the boxholder's Recent files order needs it; nothing computed today
  holds per-landmark file activity. The search manifest
  (`.beebox/search-index-manifest.json`) holds card mtimes but is refreshed
  only by wakeup/search (on test1 it was last written 2026-09-26), so it is
  stale.
- **Direction:** `src/core/landmark/file-activity.ts`:
  - `readCommittedActivity(boxRoot)`: resolve HEAD to a SHA, then
    `git log <sha> -n 5000 -z --no-renames --relative --name-only
    --format=<marker>%ct -- _content ':(exclude)_content/docs/generated'`
    (NUL-delimited paths, so non-ASCII names are not quoted), parsed into
    `Map<path, latestMs>` taking the maximum timestamp per path (traversal
    order does not guarantee the first sighting is newest). Cached per
    `boxRoot` as `{ sha, promise }`; concurrent opens at one SHA share a run;
    a rejected promise is evicted if it still owns the slot.
  - `readUncommittedActivity(boxRoot)`: `git status --porcelain=v1 -z -uall
    -- _content` (0.35 s warm on the largest box), then `lstat` each changed
    path for mtime; deleted paths are skipped. Not cached.
  - Both drop `*.landmark.card` paths and paths under `_content/docs/generated`.
  - `fileActivityByLandmark(latestByPath, dirs)`: pure; for each path walk its
    parent directories up against a `Set` of dirs to find the owner (root
    `""` takes any `_content/` path with no other owner); keep the max per dir.
  - Router: `landmarks.fileActivity` in `src/webapp/trpc/routers/landmarks/`.
    Input validated with zod (array of strings, max 2000).
- **Vocabulary lock-ins:** procedure name `landmarks.fileActivity`; field `latest`.
- **Depends on:**
  - git cost (command run): on the largest local box (16,960 commits, 6,046 touching
    `_content`), `-n 2000` took 0.50 s and `-n 5000` 0.75 s warm; first cold
    run of `-n 500` took 0.69 s. On test1 under 0.1 s. 5000 commits reached
    back to 2026-09-20 on the busiest box.
  - `--relative` from the box root yields paths starting `_content/` (run on
    test1: output lines `_content/inbox/...`).
  - Machine areas excluded by the `_content` pathspec: on test1 the last 300
    commits touched `_bookkeeping/jobs`, `.claude/rules`, `.agents/skills`,
    `_config/...` heavily (command run, counts in the session); none are
    under `_content`.
- **First chunk:** `file-activity.ts` with both functions and a test using a
  temp git box with three landmarks (root, `_content/a`, `_content/a/b`) and
  commits touching each.

### Track B — client order and control

- **What:** `landmark-order.ts` (pure): `orderLandmarks(rows, order, latest)`
  returns `{ landmark, depth }[]`. `chat` returns rows as served; `files`
  stable-sorts by `latest[dir]` descending, missing last; `name` sorts by
  `label.localeCompare` over every row; `folder` sorts by dir (segment-wise, root
  first) and sets depth = count of distinct listed ancestor dirs (excluding
  root), plus one under a folder header; it emits folder header entries as
  described in the Design.
- **Persistence:** `landmark-order-pref.ts`: key `landmark-menu-order:<boxSlug>`,
  read/write with try/catch, default `chat`, unknown values read as `chat`.
- **UI:** `PlacePill-order.tsx`: `SortToggle` (`id="bbx-switch-menu-landmark-order"`)
  in the header row before the search button, and `OrderChoices` (four
  `aria-pressed` buttons) below the header while it is open, when
  `landmarks.length > LANDMARK_SEARCH_MIN`. `LandmarkList` takes the ordered
  rows; Folder rows get `padding-left` by depth (capped at 4 steps); depth is
  0 while a query is active.
- **Data:** the `landmarks.fileActivity` query lives in the switch menu body,
  which mounts only while the menu is open, enabled only when Files is the
  effective order (above the threshold). Each mount refetches in the
  background over cached data. No idle prefetch.
- **Depends on:** the threshold literals quoted above (both read by me).
- **First chunk:** `landmark-order.ts` + test.

## Could this be simpler?

Simplest: Name and Folder only, client-side, no server change. It fails the
boxholder's explicit Recent files request. A cruder Recent files from file
mtimes needs a walk of every landmark directory per open, which is the cost
the landmark-menu-slow work removed. Git log over `_content` bounded to 5000
commits and cached by HEAD is the cheapest correct source found.

Folder headers for every shared directory were considered and narrowed: real
data shows landmarks nest under landmarks, so indentation groups most rows; a
header appears only for a shared folder that has no landmark row of its own.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Box not a git repo / git error | planned (Track A test: non-repo dir) | query error → notice row, chat order | clear |
| No commits touch `_content` | planned | empty `latest` → chat order | clear (order = chat) |
| HEAD moves during a read | planned | log reads the resolved SHA, so the cache entry matches its data | clear |
| git fails once (lock, transient) | planned | rejected entry evicted; next open retries | clear (notice row) |
| Non-ASCII path | planned | `-z` output, no quoting | n/a |
| Files order arrives while a query is typed | planned | rows stay mounted; order updates | visible reorder |
| Stored order value unknown (old/garbled) | planned | read as `chat` | silent, harmless |
| localStorage throws | planned | default `chat`, write dropped | silent, harmless |
| Landmark count drops to ≤ 20 with `files` stored | planned | control hidden, chat order used | clear |
| Two landmarks share a dir | n/a | rows keyed by `path`; activity keyed by dir, both get the same value | fine |

No critical gaps.

## Agent-flow / user-flow edge cases

Walk (Recent files, way in):
1. Person opens the menu: `switchMenu.open()` (`PlacePill.tsx`), `chat.placeMenu` loads rows.
2. Stored order is `files`: `landmarks.fileActivity({dirs})` runs; until it
   returns, rows show in chat order under "Sorting by recent files…".
3. Server: resolve HEAD, cache hit or `git log <sha>`; `git status` + `lstat`;
   attribute; return.
4. Client: `orderLandmarks(rows, "files", latest)`; rows render.

Way out: person picks "Recent chat"; preference written; the activity query is
disabled and its cache ages out by react-query defaults.

- Wrong tag / wrong field: n/a — no agent-facing surface.
- Stale ref: a landmark removed between the two queries: its dir has no row; ignored.
- Two agents touching the same card: n/a, read-only.
- Hand-edit drift: n/a.
- Fabricated free-form value: n/a.
- Validation error UX: n/a, no agent input.
- Partial migration: none; no stored shape on the server.
- Stored state that never clears: the localStorage key per box. Cleared only
  by the person choosing again or clearing site data. Acceptable: a view pref.

## NOT in scope

- Landmarks page (`LandmarksList.tsx`) order — the boxholder asked about the
  menu; the page keeps its tree. Not trivial: it has its own grouping.
- Server-side preference sync across devices.

## Open design questions

None blocking. Lean: if 5000 commits proves too short on a real box, raise it
or make the cache incremental (`OLD..HEAD`).

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

- Track A test (tap, temp git box): attribution to deepest landmark, root
  fallback, generated-docs exclusion, non-repo error.
- Track B pure test: each order's output for a fixed row set, including
  folder depth and missing activity.
- DOM test: the control appears only above the threshold and the stored value
  is read back (extend `PlacePill-landmarks.phone-search.test.ts`'s harness or a sibling).

## Implementation order

1. Track A `file-activity.ts` + test.
2. Router procedure.
3. Track B `landmark-order.ts` + pref + test.
4. UI wiring + DOM test.
5. Screenshots (exhibit), issue body update.

## Rollout shape

No data migration. Ships behind nothing; the default order is unchanged.

## Review log

Round 1, codex gpt-6.2-sol (`scratch/cross-model/plan-r1.md`): eight findings,
all accepted — include uncommitted saves and ignore landmark-card edits;
folder headers for shared non-landmark folders; query mounted with the open
menu instead of the first-open latch, no idle prefetch; cache keyed by the
resolved SHA with rejected entries evicted; `-z` parsing and max timestamp;
parent walk against a `Set` and a stable input key; rows stay usable while
the order loads; Name sorts every row, folder depth counts distinct ancestors.


Round 3 and later: the boxholder replaced the select with the sort icon
(2026-12-06), and lowered the threshold from 20 to 15.

Performance follow-up (2026-12-06), measured on a 17,000-commit, 151-landmark
box: the uncommitted half reads tracked files only (`git status -uno`, 0.04 s
instead of 0.45 s with untracked files listed), so a new file counts once it
is committed; and when HEAD moves forward the cache reads only the new
commits (`<old>..<new>`, about 0.03 s), falling back to a full read when
history was rewritten. A repeat open now costs about 0.1 s; the first open
after a server start still pays the full read, about 1.4 s, while the rows
stay usable in chat order.
