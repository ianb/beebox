---
title: "Attach-scope guard: annex unknown binaries, keep large text in git, name HEIC mail attachments"
status: implemented
workstream: attach-guard-bin-text
issues: []
---
# Attach-scope guard: annex unknown binaries, keep large text in git, name HEIC mail attachments

The commit-time unlisted-binary guard refuses any commit that stages a file over 1 MB inside an `.attach/` scope when its extension is not an asset extension. On 2026-11-22 it blocked two production boxes: one on Gmail attachments renamed `.bin` (HEIC photos), one on a 1.1 MB `.txt` text layer. This plan makes both commit, names HEIC mail attachments correctly, and converges existing boxes on deploy.

**Issues addressed:** none filed. Searched `issues/` for `heic`, `unlisted`, `\.bin`, `largefiles`. Related, not resolved here: `issues/bugs/2026-11-16-capture-gallery-stores-heic-as-jpg.md` (capture names HEIC `.jpg`; a different write path).

## Design

No design section: no surface changes. A person sees commits that used to fail now succeed, and a HEIC photo from an email lands as `.heic` instead of `.bin`.

## Smallest fix and budget

Smallest fix: add `bin` to `ASSET_EXTENSIONS`, add `.heic`/`.heif` to Gmail's list, ship a dated `annex-config` migration. That leaves the `.txt` box blocked, leaves the staged raw `.bin` blobs raw (see Track 3), and keeps the drift that caused the HEIC bug.

Chosen: four tracks below. Estimate: source and tests ~350 changed lines, authored docs ~40, generated 0.

`ASSET_EXTENSIONS` is read in `src/` by its three renderers and `isAssetExtension` only (`grep -rn ASSET_EXTENSIONS src`); `test/lib/asset-extensions.test.ts:23` pins its exact contents and must be updated. Adding entries changes no signature. `safeAttachmentFilename` has one caller (`extractAttachmentRefs`, `src/connectors/gmail/mime.ts`).

## Stated preferences this plan trades against

- Boxholder: "`.bin` should be allowed: unknown-type binaries in attach scopes get annexed (add to the asset list), not refused."
- Boxholder: "A large text file (e.g. 1.1 MB `.txt`) must not block a commit." Recognition method and git-vs-annex left to this plan.
- Boxholder: the Gmail list and the asset list drifting apart is the root cause; derive one from the other or test that they agree.
- Memory "bias toward strict": the text exemption keys on content, not a name, so a binary file named `.txt` is still refused.
- Memory "minimal concepts, prefer primitives": text detection reuses git's own binary heuristic instead of a new extension list.

## What already exists

- `src/lib/asset-extensions.ts:22` `export const ASSET_EXTENSIONS = [` — the one list; renders `.gitignore` patterns, `annex.largefiles` (unscoped, `include=*.<anyCase>`), and `.git/info/attributes`. Reuse; add entries.
- `src/core/annex/staged-unlisted.ts:67` `findStagedUnlistedBinaries` — commit-time guard; sizes staged blobs with one `git cat-file --batch-check`. Extend with a text check.
- `src/core/annex/unlisted-binaries.ts:88` `findUnlistedBinaries` — box-wide walk; its one caller is `bbx attachments check-unlisted` (`src/core/commands/attachments.ts:81`). `bbx doctor annex` does not call it (plan review, verified by grep). Extend with the same text check so the two agree (its `isControlFile` is already shared for that reason, line 74-79).
- `src/lib/mimetype.ts:35` `mimetypeToExtension` — the reconciled MIME→extension map; header says "this is the reconciled union so an attachment gets the same extension no matter which entry point wrote it". It already maps `image/heic` → `.heic`, `image/heif` → `.heif`. Gmail does not use it (`src/connectors/gmail/mime.ts:65` has its own `CONTENT_TYPE_EXTENSIONS`). Reuse: Gmail switches to it; Gmail-only entries (`image/svg+xml`, `text/html`, `text/csv`, `text/calendar`, `application/zip`, `audio/ogg` exists, `video/mp4` exists) move into it.
- Precedent for converging annex config: the retired `annex-config-2026-08` / `annex-config-2026-10` migrations (`src/core/migrations.ts:110,132`). The 2026-08 script (`git show 81c6472303^:beebox/src/scripts/migrate/annex-config.ts`) ran `runAnnexDoctor` in repair mode and exited 1 on any failed check. `docs/cards/migrations.md:12`: "the next rendering change needs a new dated entry". Rebuild that script as `annex-config-2026-11`, plus the restage step.
- Deploy runs `bbx engine migrate --sweep --within-maintenance --prepare` per box (`deploy/deploy.sh` "Converging boxes under maintenance"), so a new migration entry reaches every production box on deploy.

## Prior art (external)

- git's binary heuristic: a NUL byte in the first 8000 bytes (`buffer_is_binary`, `FIRST_FEW_BYTES 8000` in git's `xdiff-interface.c`, https://github.com/git/git/blob/master/xdiff-interface.c). Adopted (copied rule, no code). No ACKNOWLEDGEMENTS entry: a one-line heuristic, not code.
- git-annex behaviour, measured locally with git-annex 10.20260717 in a scratch repo:
  - A file whose raw bytes are already staged stays a raw blob on `git add` and on `git add --renormalize` after `annex.largefiles` and the attributes file are widened to cover it (staged size stayed 2000000).
  - `git rm --cached -- p && git add -- p` produces a pointer (staged size 102).
  - A git-tracked `.xlsx` committed raw becomes an annex pointer on its next modification once `annex.largefiles` matches it (staged size 101).

## Ontology

No new nouns. Existing names used: *asset extension* (`ASSET_EXTENSIONS`), *attach scope*, *unlisted binary* (`UnlistedBinary`), *allowlisted raw blob* (`StagedUnlistedBinary.allowlisted`). One adjective is added: a file *is text* when its first 8000 bytes hold no NUL byte.

## Tracks / scope

### Track 1 — Asset list gains unknown and common binary container types

- **What:** add to `ASSET_EXTENSIONS`: `bin`, `heif`, `bmp`, `ogg`, `flac`, `aac`, `avi`, `mkv`, `m4v`, `zip`, `gz`, `tgz`, `tar`, `7z`, `rar`, `doc`, `docx`, `xls`, `xlsx`, `ppt`, `pptx`, `odt`, `ods`, `odp`, `epub`.
- **Why:** these are binary formats Gmail (`ALLOWED_EXTENSIONS`, `mime.ts:50`) or the MIME map can write into attach scopes; each blocks a commit once over 1 MB. They are compressed containers, so git gains nothing from storing them.
- **Excluded on purpose:** text formats (`txt`, `csv`, `rtf`, `svg`, `html`, `htm`, `xml`, `json`, `ics`, `eml`, `vcf`, `md`) — Track 2 keeps them in git.
- **Scope decision (handoff delegated it):** the plan review argued for adding only `bin`, because the unscoped expression widens storage policy box-wide. Kept the wider list: `grep -rn '\.xlsx\|\.docx\|\.pptx' src` finds no engine writer of office files outside Gmail and bulk upload, and without them the next 3 MB `.pptx` email blocks a box the same way. Reported to the boxholder as reversible.
- **Consequence:** `annex.largefiles` is unscoped, so any existing git-tracked file of these types anywhere in the box becomes annexed at its next change (measured above). Small `.xlsx` exports in attach scopes are the known case (`unlisted-binaries.ts:40-44`). Readers that serve historical blobs already resolve annex pointers (`src/webapp/routes/history.ts:76` `parseAnnexPointer`), and bulk-upload batches already annex arbitrary types, so annexed office files are not a new state.
- **Depends on:** `isAssetExtension` and the three renderers are the only readers (grep above). `uncoveredAnnexedPaths` (`info-attributes.ts:63`) only gets more permissive.
- **First chunk:** list edit + a test that every Gmail-allowed extension is either an asset extension or a text extension (Track 4 test).

### Track 2 — Large text is exempt from the guard and stays in git

- **What:** both the staged guard and the walk skip a candidate that is not an asset extension and whose first 8000 bytes contain no NUL byte. Asset classification runs first: an asset-extension file staged raw is still reported as `allowlisted` whatever its bytes (plan review finding).
- **Why:** the 1 MB limit exists to keep binary bytes out of history (`unlisted-binaries.ts:1-25`). Text deltas and compresses well in git, stays searchable with `git grep` and diffable in history, and is what agents read. Annexing it would make old versions opaque to `git log -p`.
- **Why content sniffing over an extension list:** it covers text types nobody listed (`.log`, `.srt`, `.vtt`, extensionless), and it still refuses a binary file with a text name. It is git's own definition, so the guard and `git diff` agree on what is binary. Cost: one `git cat-file blob <oid>` read of 8000 bytes per staged candidate already over 1 MB, which is rare.
- **Accepted gap:** UTF-16 text contains NUL bytes and is treated as binary (still blocked, message unchanged). A binary payload after a NUL-free 8000-byte prefix passes; this is git's own rule and accepted. No upper bound on text size in the guard; housekeeping auto-stage already leaves files over 10 MiB unstaged (`src/lib/git/internal.ts:144` `MAX_AUTO_STAGE_BYTES`).
- **Direction:** `src/core/annex/text-sniff.ts`: `export const TEXT_SNIFF_BYTES = 8000; export function looksLikeText(head: Uint8Array): boolean`. Staged guard: `--batch-check` output already carries the object id (field 0); for each oversize candidate read the head with `git cat-file blob <oid>`, stopping after 8000 bytes. Walk: read the first 8000 bytes with `fs.open` + `read`, only for candidates left after the ignore filter, so an unreadable ignored file cannot fail the command.
- **Fail-closed:** an error reading the head throws (staged: `StagedBlobSizeError`; walk: `UnlistedScanIncompleteError`), same as today's sizing errors.
- **Depends on:** `stagedBlobSizes` parses `fields[0..2]` of `--batch-check` default format `<oid> <type> <size>` (`staged-unlisted.ts:113-119`).

### Track 3 — `annex-config-2026-11` migration converges config and restages raw asset blobs

- **What:** a script migration that
  1. runs `runAnnexDoctor` in repair mode and fails only on the checks it owns: `binary`, `initialized`, `largefiles`, `annexed-coverage`, `attributes`. Other failed checks (`content-present`, `journal`, `smudge-hooks`, `gitignore-assets`) are printed and do not fail it: the registry runs in order, so an unrelated pre-existing fault would otherwise block every later migration (plan review finding);
  2. fails if local git config sets `annex.largefiles` (`git config --get annex.largefiles`), because that overrides the git-annex branch value the doctor repairs;
  3. finds staged raw asset blobs larger than a pointer (`findStagedRawAssets`, 1024-byte limit: a raw `.bin` under the guard's 1 MB limit would otherwise commit raw, diff review round 1). For each whose working file's unfiltered hash equals the staged blob id (`git hash-object --no-filters -- p`), it builds the pointer in a temporary index (copy of the live index, `git rm --cached`, `git add`), checks the pointer's annex object has the same unfiltered hash as the raw blob, then sets the live entry in one `git update-index --cacheinfo <mode>,<pointer-oid>,<p>`. The live entry is never absent, so an interruption leaves either the raw blob or the pointer staged (plan review finding);
  4. re-runs the guard and exits 1 if any allowlisted raw blob remains.
- **Why:** step 1 alone leaves the blocked box blocked: the staged `.bin` blobs stay raw on re-add (measured). The guard would then report them as "annexed extension staged as RAW BYTES" and still refuse every whole-index commit.
- **Why the hash check:** restaging from the working file must not change staged content. If the working file differs from what was staged, restaging would stage edits nobody staged. Such a path is left as is and reported; exit 1 keeps the migration pending. Both versions survive (staged raw blob, working file).
- **Index touch:** this changes index entries of unrelated staged work, against the runner's "unrelated staging remains untouched" (`docs/plans/migration-reliability.md`). It changes only the representation of byte-identical content (raw blob → pointer to the same bytes), for paths the guard would refuse anyway. Accepted.
- **Runner:** `src/scripts/migrate/annex-config/run.ts` exporting `runAnnexConfig({boxRoot, mode})` like `root-question/run.ts`. The migration writes no tracked files; the runner commits only the manifest.
- **Depends on:** pathspec commits run the hook against a temporary index (`src/lib/git/env.ts:33-37`), so the manifest commit is not blocked by the staged raw blobs. The sweep commits through `stageAndCommitPaths` (`src/core/migration-sweep.ts:306`), which ends in `commitArgs.push("--", ...paths)` (`src/lib/git/core/operations.ts:341`), a pathspec commit. The paths are `changedMigrationPaths` plus the manifest (`migration-sweep.ts:301`).

### Track 4 — Gmail names attachments from the shared lists

- **What:** `safeAttachmentFilename` accepts an original filename whose lowercased extension is an asset extension or in a Gmail text list; otherwise, and when there is no filename, it uses `mimetypeToExtension(contentType)` before falling back to `.bin`.
- **Why:** `ALLOWED_EXTENSIONS` (`mime.ts:50`) lacks `.heic`, so `IMG_1.HEIC` became `IMG_1.bin`; `CONTENT_TYPE_EXTENSIONS` (`mime.ts:65`) lacks `image/heic`. Two lists drifted from the asset list.
- **Name collisions:** two parts of one message that end with the same name (`report.pdf` and a `report.dat` sent as `application/pdf`) would overwrite each other in the shared `attachments/` directory. `extractAttachmentRefs` numbers repeats (`report-2.pdf`), comparing names case-insensitively and in NFC, as APFS does (diff review rounds 1-2).
- **Sender paths:** the sender's filename is cut to its last path segment, so `../../x.pdf` cannot write outside the attach scope. This hole predates the plan; `threads.ts` joins the name onto the directory unchecked.
- **Direction:** `GMAIL_TEXT_EXTENSIONS` holds only the non-asset types (`txt`, `csv`, `rtf`, `svg`, `html`, `htm`, `xml`, `json`, `ics`, `eml`, `vcf`). Allowed = `ASSET_EXTENSIONS ∪ GMAIL_TEXT_EXTENSIONS`, minus `frozen` (a beebox-internal type that a mail attachment must not claim) and `bin` (the generic suffix: `photo.bin` sent as `image/heic` must become `photo.heic`, plan review finding). `CONTENT_TYPE_EXTENSIONS` is deleted; its entries missing from `src/lib/mimetype.ts` move there. A filename with an unknown extension but a known content type keeps its stem and takes the content type's extension (`photo.xyz` + `image/heic` → `photo.heic`).
- **Rejected:** keeping a Gmail-local extension list with a test asserting agreement. Deriving removes the drift instead of detecting it.
- **Test:** every extension `mimetypeToExtension` can return is either allowed by Gmail or `.bin`, and every Gmail-allowed extension is an asset or a text extension.

## Could this be simpler?

Simplest: add `bin` and `heic` handling, nothing else. It fails on: the `.txt` box (still blocked), the staged raw `.bin` blobs (still refused after deploy — measured re-add keeps them raw), and the next `.docx` over 1 MB. Track 2 could be an extension list instead of sniffing; that is roughly the same code and misses unlisted text types. Track 3's restage could be a manual runbook step; that needs prod shell work per box, which the handoff forbids and principle "converge without hand edits" (handoff) rules out.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Large binary named `.txt` | planned (staged + walk) | NUL sniff refuses it | clear (guard message) |
| `cat-file blob` fails reading head | planned | throws `StagedBlobSizeError` | clear |
| Restage target's working file differs from staged blob | planned | left staged, migration exit 1 | clear (stderr names path) |
| Restage target deleted from working tree | planned | hash-object fails → treated as differing, exit 1 | clear |
| Doctor check fails (e.g. git-annex missing) | precedent | exit 1, entry stays pending | clear |
| Existing tracked `.xlsx` flips to annex on next edit | measured | intended | silent but harmless (history route resolves pointers) |
| Gmail attachment named `x.frozen` | planned | `frozen` excluded → content-type extension or `x.bin` | n/a |
| Interrupted restage | by construction | single `update-index` per path | n/a |
| Unrelated doctor failure on a box | planned | printed, not fatal | clear |
| Local `annex.largefiles` override | planned | migration exit 1 | clear |

No critical gaps.

## Agent-flow / user-flow edge cases

Walk A — blocked box after deploy:
1. Deploy updates the engine, then runs `bbx engine migrate --sweep` per box (`deploy/deploy.sh`).
2. `annex-config-2026-11` repairs `annex.largefiles` and `.git/info/attributes` to include `bin`.
3. It finds the staged `.bin` blobs as allowlisted raw blobs, confirms byte equality, restages them; they become pointers.
4. The sweep commits the manifest plus every path that changed during the migration. The restaged attachment counts as changed (raw blob → pointer), so the migration commit carries its pointer (`test/scripts/migrate/annex-config.test.ts`). The unrelated staged edits stay staged; the next whole-index commit passes the guard and carries them.
5. The two `.bin` files keep their `.bin` names (HEIC bytes). Renaming them is NOT in scope.

Walk B — text-layer box: the engine update alone lets the 1.1 MB `.txt` pass the guard (no NUL); the next commit includes it as a git blob.

Walk C — new email with `IMG_1.HEIC`: `safeAttachmentFilename` keeps `IMG_1.HEIC`; `writeMessage` writes it under `msg-N.attach/attachments/` (`src/connectors/gmail/threads.ts:138-145`); `annex.largefiles` matches `*.[hH][eE][iI][cC]`; the commit stages a pointer. Image preview of HEIC is still unsupported by sharp (existing issue above).

Checklist:
- Wrong tag / wrong field — no agent-chosen vocabulary. ADDRESSED.
- Stale ref — the email card references the `.bin` filename; nothing renames. ADDRESSED (no rename).
- Two agents — the migration runs under maintenance with box units stopped. ADDRESSED (`deploy.sh` converge block).
- Hand-edit drift — a boxholder can still stage a binary `.txt`; the guard refuses it. ADDRESSED.
- Fabricated value — none.
- Validation error UX — guard message unchanged; add a line that text files are exempt. ADDRESSED in Track 2.
- Partial migration — doctor repaired but restage failed: entry not recorded, the box behaves as before (blocked) and the sweep retries. ADDRESSED.
- Stored state that never clears — none added.

## NOT in scope

- Renaming existing `.bin` attachments whose bytes are HEIC: needs card ref rewrites; the box commits without it.
- An upper size bound for text in git: no case seen; add one if a large dump appears.
- HEIC preview/decoding (`issues/bugs/2026-11-16-capture-gallery-stores-heic-as-jpg.md` covers the sharp limit).
- Converting existing raw blobs already committed in history: none known; the guard blocked them.
- A staged raw asset whose working file was edited or deleted after staging: the migration exits 1 naming the path and keeps both versions. Unreachable on the Gmail path, which writes each attachment once (diff review round 1, rejected).
- Raw asset blobs of 1024 bytes or less: the restage scan skips them; that many raw bytes cost git no more than a pointer (diff review round 2, rejected).
- An `image/heic` part whose sender name ends in an allowed suffix such as `.jpg`: the sender's suffix wins and the file is still annexed (diff review round 1, rejected).
- UTF-16 text: holds NUL bytes, so it counts as binary (diff review round 1, rejected as an exotic encoding).
- Attachment names near 255 bytes: numbering a duplicate can exceed the filesystem limit; a 256-byte sender name already fails the same way (diff review round 2, rejected).

## Open design questions

None blocking. Lean recorded in Track 1 for which office types to annex.

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

Unit tests in `test/core/annex/staged-unlisted.test.ts` and `unlisted-binaries.test.ts` (real git + git-annex fixtures already used there) for `.bin`, large `.txt`, binary-named-`.txt`. A Gmail mime test for `X.HEIC`, `image/heic` without filename, and unknown extension with known type. A migration test on a fixture with a stale largefiles config, a staged raw `.bin`, and an unrelated staged edit: after the runner, the `.bin` is a pointer whose object holds the original bytes, the unrelated edit is still staged, and a whole-index commit passes the guard. An agreement test between Gmail's allowed set, `ASSET_EXTENSIONS`, and `mimetypeToExtension`'s outputs.

## Implementation order

1. Track 2 (text sniff) with tests.
2. Track 1 (asset list) — update renderer snapshot tests if any.
3. Track 4 (Gmail naming) with tests.
4. Track 3 (migration) with fixture test; append to `MIGRATIONS`; update `docs/cards/migrations.md:12` example list.

## Rollout shape

Ships as one engine deploy. The migration is idempotent: a current box reports "already current". No data shape change beyond annex representation.
