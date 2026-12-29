---
title: "Google Drive sync stays inside Google's Sheets quota"
status: active
workstream: drive-sync-rate-limit
issues: []
---
# Google Drive sync stays inside Google's Sheets quota

A box with 26 linked Google Sheets failed almost every Drive sync for a month,
because each sync read every sheet in full and passed Google's limit of 60
Sheets reads a minute. This plan reads only what changed, waits when Google
says to slow down, and makes the failing-connector notice true when a
connector mostly fails.

**Issues addressed:** none. Searched the open queue for `sheets`, `gsheet`,
`429`, `rate limit`, `connector-activity`, `failed every sync`: no related item.

## Design

No separate design pass: the notice, its timing and its loudness were decided
in `plan:connector-failing-reaches-people`. This plan changes its wording and
stops it repeating within one failing stretch. The boxholder asked for: "we
can just change that wording to read more reasonably for the relevant cases".

The cases, and what the person reads (box `kitchen`):

| Case | Title | Body |
|---|---|---|
| Every sync failed, nothing came in | Gmail has stopped syncing on kitchen | Gmail has failed every sync since Sep 19. New items may not be arriving. The error is on the dashboard. |
| Almost every sync had an error, some items still updated, Google refused requests | Google Drive is having trouble syncing on kitchen | Google Drive has had errors on almost every sync since Nov 30. Some items did update in that time, but others may be out of date. The last error is about a limit on how many requests the service accepts. The error is on the dashboard. |

The dashboard line and the schedule promotion use the same facts through
`describeVerdict`.

## Smallest fix and budget

Smallest fix: skip a sheet whose Drive `modifiedTime` has not changed. About 30
lines. It does not cover the first run after deploy (26 full reads) or a box
with many busy sheets, and it freezes formulas such as `TODAY()`, which change
without an edit.

| Track | Source and tests | Docs |
|---|---|---|
| A: read a sheet only when something changed | ~200 | ~15 |
| B: pace, wait after a 429, defer the rest | ~300 | ~10 |
| C: notice wording and one episode per stretch | ~200 | ~10 |

No generated output. Spread: `DriveTypeHandler.pull` has 2 implementers and 2
callers (`file-sync.ts`, `add-file.ts`); `syncDriveFile` has 2 callers
(`connector.ts`, `sync-deps.ts`); the `failing` verdict has 3 readers
(`connector-activity-alert.ts`, `promotion.ts`, `health/checks/connectors.ts`).

## Stated preferences this plan trades against

- Boxholder: "we shouldn't hit it too hard, we should spin up a fix for that!
  And obviously 429 pacing. We can just change that wording to read more
  reasonably for the relevant cases."
- `verdict.ts:6-8` prefers silence to a false alarm. Kept: a failing episode
  still opens only after 2 run days on which every attempt failed.
- `docs/engineering-principles.md` principle 6, no handling for unreachable
  failures: the Drive and Docs APIs get no pacing (see NOT in scope).

## What already exists

- `services/google-drive/doc-tab-export.ts:50-58` `createExportPacer` spaces
  the Docs tab export and retries its 429. It belongs to an undocumented
  endpoint with a different limit (one call in about ten seconds) and even
  spacing. Even spacing would make a 3-tab `bbx drive add` take 8 seconds, so
  the Sheets pacer allows a burst and is a new small module beside it.
- `shared/backoff.ts` `jitteredBackoff` is full jitter from 0. A wait near 0
  is wrong for a quota that refills each minute; not used.
- ky retries by itself: `limit: 2`, `statusCodes` includes 429, `delay` 0.3 s
  then 0.6 s, `maxRetryAfter` infinity (ky 1.14.3 `utils/normalize.js`). So a
  429 today costs three requests within a second, and a long `Retry-After`
  would hold the wakeup for its whole length. Sheets calls take 429 away from ky.
- `state.lastModified` and `state.extra` (`connectors/google-drive/types.ts`,
  `FileState`) already persist per file and merge per file
  (`state.ts` `mergeChangedKeys`). Reuse.
- Docs tabs already skip an unchanged export
  (`handlers/docs/tab-pull.ts`, `TABS_EXPORTED_REVISION`). Same idea.

## Prior art (external)

Evaluated only:

- Sheets API: 60 read requests per minute per user per project, 300 per
  project, refilled every minute; a 429 on excess; truncated exponential
  backoff `min(2^n + random ms, 32 or 64 s)`.
  https://developers.google.com/workspace/sheets/api/limits
- Docs API: 300 reads per minute per user.
  https://developers.google.com/workspace/docs/api/limits
- Drive API: 325,000 quota units per minute per user; a read costs 5, a list
  100. https://developers.google.com/workspace/drive/api/guides/limits
- None of these pages mentions `Retry-After`; it is honored when present.
- Drive's `modifiedTime` is "the last time the file was modified by anyone".
  `headRevisionId` is not available for Google Sheets.
  https://developers.google.com/workspace/drive/api/reference/rest/v3/files
- UNVERIFIED: whether every kind of Sheets change moves `modifiedTime`. The
  design does not depend on it: an unchanged sheet is still re-read within 12
  hours.

## Ontology

- **Read key**: a hash of what a sheet read depends on (Drive file metadata,
  comments, the local card text), stored with the time of the read as
  `extra.lastRead` in `FileState`. Not a revision id.
- **Quota guard**: runs Sheets calls for one service instance. One per
  `createGoogleDriveService` call, which is one per sync or per request.
- **Deferred file**: a file this pass left for the next one because Google
  refused the request. Not a failure until it has waited 6 hours
  (`extra.deferredSince`).
- **Failing episode** (exists, `connector-activity/core.ts`): unchanged shape.

## Tracks / scope

### Track A: read a sheet only when something changed

**What.** `sheetsHandler.pull` first lists comments (Drive API), builds the
read key, and returns `{ written: [], changed: false }` without a Sheets call
when the key matches `extra.lastRead` and the read is not due. The comments
sidecar is still reconciled on that path, so a deleted or edited one is repaired.

**Why.** One sheet costs 1 + 2 × tabs Sheets reads on every pass
(`handlers/sheets/handler.ts` `pull`: `getSpreadsheet`, then `getSheetValues`
twice per tab). 26 one-tab sheets are 78 reads; the limit is 60 a minute.
Nothing consults `state.lastModified` before reading.

**Direction.**
- Key: hash of `name`, `modifiedTime`, `webViewLink`, owner, comments, and the
  card file's text. A hand-edited or agent-edited card is re-read, as today.
- Due: 6 to 12 hours after the read, the exact age fixed per file by a hash of
  its Drive id. This refreshes formulas that change without an edit, and
  spreads the refreshes so sheets read together do not come due together.
- All tabs are read before anything is written. Today a refusal at tab 3
  leaves tabs 1 and 2 on disk, uncommitted and unreported.

**Vocabulary lock-ins.** `extra.lastRead: { key, at }`.

**Depends on.**
- Push runs before pull and reads Sheets only for an edited tab
  (`handler.ts` `push`: `if (localHash === storedHash) continue;` precedes
  `getSpreadsheet`). So an unchanged sheet costs no Sheets request.
- A Sheets push does not set `wroteUpstream`, so the pull after it holds the
  older metadata, whose key still matches. A push that wrote therefore deletes
  `extra.lastRead`: the same pass reads the new computed values, as today, and
  the next pass sees the new `modifiedTime` and reads once more.
- `add-file.ts` calls `pull` with `emptyFileState()`, and `folder-sync.ts`
  calls `forgetFileState` before creating a child: neither can match a key.

**First implementation chunk.** Handler change and tests that count Sheets calls.

### Track B: pace, wait, defer

**What.** `services/google-drive/sheets-quota.ts`: `createSheetsQuota({ now, wait })`
returning `run(call)`.
- At most 50 requests in any 60 seconds; a call past that waits.
- On a 429: wait `Retry-After`, or else 2, 4, 8, 16, 32 s plus up to 1 s, and
  retry. Five waits cover the one-minute refill.
- One instance waits 3 minutes in total at most, pacing included. A pass holds
  the Drive lock, and another Drive command gives up on it after 5 minutes.
- Still refused, out of waiting time, or `Retry-After` above 64 s: throw `SheetsQuotaError`, and
  every later call on this instance throws it at once.

The three Sheets calls in `core.ts` go through it, and that ky instance stops
retrying 429. This is local pacing: it does not see another box on the same
Google account, nor ky's own retry of a 5xx. The 10-request margin and the 429
wait cover those.

**Defer.** The Sheets push stops at a `SheetsQuotaError` and returns the tabs it
already wrote, with `quotaStopped: true`: their hashes have advanced, so a
thrown error would lose their paths. `syncDriveFile` catches the same error
from pull and returns `deferred: true` with whatever was pushed. The connector goes
on: unchanged sheets, Docs, links and folders still sync. `SyncResult`
gains `deferred` (card paths), and `bbx drive sync`, `bbx sync`, the wakeup
and `bbx force-wakeup` (the verb a box agent uses) print it, so a pass that left work does not say "up to date". The run is a success, unless a file has been
deferred for more than 6 hours; that file is a failure in `result.error`.
`extra.deferredSince` is set at the first deferral and removed when the file
next syncs. `folder-sync.ts` skips `claimCreated` for a deferred new child, so
a tombstone waiting to be restored is kept, and `forgetFileState` keeps
`deferredSince`, so the 6 hours are not restarted by each rediscovery.

**Why this needs to change.** Nothing waits for the quota to refill, and one
refused sheet marks the whole pass failed.

**Depends on.** A 429 is refused before execution, so repeating
`updateSheetValues` (a PUT of whole values) is safe either way.

**First implementation chunk.** The quota module and its tests on a fake clock.

### Track C: the notice

**Direction.**
- `failing` opens as today, and only when the errors since the last success
  span 24 hours (boxholder, 2026-12-28: "24 hours is fine"). The activity record
  gains `errorRun: { from, to }` for that; an older record starts one at its
  next error. An open failing episode stays open while the last
  two run days together had errors on at least 90% of attempts. Two days, not
  one, so that a lucky first sync after midnight does not close it.
- `since` reaches back over earlier run days that were at least 90% failed.
- The verdict gains `everySync` and `someUpdated`. The text uses them.
- `nextEpisode` keeps the stored episode when the kind is the same, and moves
  `since`. Otherwise the deploy itself, which computes an earlier `since`,
  would send the notice again.
- The title names the box by its slug. Dates read "Nov 30".
- A last error with status 429, or the quota error's own text, adds the
  sentence about Google refusing requests.

**Depends on.** `boxLocalDay` keys the record by the box's timezone, and by the
host's when the box has none (`core/box/config.ts` `boxTimeZoneOrHost`). The
handoff said the days are always UTC; the code does not. A day boundary at
00:00 UTC means that box has no timezone set, which this plan cannot check.

**First implementation chunk.** Verdict and tests, then the wording.

**Consequence accepted.** After a real recovery the episode closes only when
the two-day share falls below 90%, some hours later on a 15-minute schedule.
Until then the dashboard shows it and a schedule that requires the connector
can be promoted. The text stays true: it speaks of the stretch, not of now.

## Could this be simpler?

Track A alone would probably stop this box's failures after a few passes. It
fails on the first pass after deploy, on a sheet with 30 to 100 tabs, and on
two boxes sharing one Google account, where each box sees only its own
requests. Track B covers those, and the boxholder asked for it.

Cut: `values:batchGet` (one request for all tabs). It would cut requests
further, but Google recommends 2 MB per response, and Track A already brings a
quiet box to zero.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A sheet changes without a new `modifiedTime` | yes, refresh when due | re-read within 12 h | silent for up to 12 h; documented |
| Quota runs out between two tabs | yes | nothing written, file deferred | one printed line |
| Quota never recovers | yes | failure after 6 h | clear: error, then notice |
| Push writes one tab and is refused on the next, or the pull after it is refused | yes | pushed path still reported and committed | clear |
| First pass after deploy reads 26 sheets | no | paced, at most 3 minutes of waiting, the rest next pass | printed line |
| Episode stays open some hours after a real recovery | yes | closes below 90% over two days | dashboard shows it 3 to 5 hours longer |

| A spreadsheet of about 100 tabs or more never fits one pass's 3 minutes | no | failure after 6 h; accepted, none seen | clear |

## Agent-flow / user-flow edge cases

Walk, steady state: wakeup → `syncConnector` → `sync()` → per card `getFile`
and `listComments` (Drive) → key matches → no Sheets call → run recorded `ok`.
Walk, a person edits one sheet: `modifiedTime` moves → that sheet is read →
committed → others skipped.
Walk, refused: guard waits about a minute → refused again → that file and
later changed ones deferred → state saved → next pass starts with the read
ones skipped, so it gets further.
Way out: the file syncs → `deferredSince` removed. Card trashed: its state
entry stays, as today, and is not read.

- Wrong tag / wrong field: not applicable, no agent-written field.
- Stale ref: ADDRESSED, no refs added.
- Two agents touching the same card: ADDRESSED, unchanged Drive mirror lock.
- Hand-edit drift: ADDRESSED, card text is in the key.
- Fabricated free-form value: not applicable.
- Validation error UX: not applicable.
- Partial migration: ADDRESSED, a state without `lastRead` reads once.
- Stored state that never clears: ADDRESSED for `lastRead` (overwritten by each
  read) and `deferredSince` (above).

## NOT in scope

- Pacing the Drive and Docs APIs. 32 cards cost about 3,400 of 325,000 Drive
  units and about 6 of 300 Docs reads a pass.
- Gmail and Calendar. Both read changes only (`gmail/discovery.ts` `historyId`,
  Calendar `syncTokens`) and have no per-item full read each pass.
- Counting a run that updated some cards but failed on one as anything but
  errored. Boxholder, 2026-12-28: "that can be failed, I suppose".

## Open design questions

None.

## Knowledge audits

No new concept. The gsheet guidance gains one sentence: computed values can be
up to 12 hours old when nobody edits the sheet.

## What will hold this after it ships

Unit tests: the quota guard on a fake clock, the handler against the fake
Drive with counted calls, the verdict as a pure function, and one test of the
real service against a local HTTP server that answers 429.

## Implementation order

1. Track A. 2. Track B. 3. Track C. 4. Docs: `connectors/drive.md`,
`server/health-checks.md`, `connectors.md`.

## Rollout shape

Tests first per chunk. No migration: the state fields are optional. The proof
is the affected box's activity record showing mostly `ok` runs after deploy.
