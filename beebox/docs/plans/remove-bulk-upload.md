---
title: "Remove bulk upload; the iPhone attaches photos to the message"
status: partial
workstream: code-accounting-survey
issues:
  - ../../../issues/closed/bugs/2026-12-23-ios-spoken-send-ignores-unfinished-files.md
  - ../../../issues/bugs/2026-08-22-batch-cancel-loses-folded-composer-photos.md
---
# Remove bulk upload; the iPhone attaches photos to the message

Picking more than three photos on the iPhone starts a separate "bulk upload":
its own routes, staging, worker, card type and chat message. The web stopped
doing this in September. This plan makes the iPhone do what the web does, then
removes the pipeline.

**State on 2026-12-23.** All three tracks are done and landed: the iPhone
attaches a large pick to the message
([NativeComposerView.swift](../../../ios-app/BeeBox/Views/NativeComposerView.swift))
and has one send check, and the server no longer accepts batches. It has not
been tried on a real phone. A phone on an older build gets a 404 when it picks
more than three photos, and keeps the text. Still to do: the phone trial, and
the walk that picks more than three photos on the web (see "What will hold this
after it ships").

**Issues addressed:**
`issues/closed/bugs/2026-12-23-ios-spoken-send-ignores-unfinished-files.md`,
`issues/bugs/2026-08-22-batch-cancel-loses-folded-composer-photos.md` (already
moot on the web) and the bulk half of
`issues/docs-and-chores/2026-08-03-mobile-contract-missing-capture-bulk-rows.md`.

## Design

What a person sees on the iPhone when they pick, say, 20 photos:

- **Before:** the photos upload at once, a status line counts them, and the box
  gets a message of its own. Whatever text was typed goes with it. They cannot
  pick, look, and then write.
- **After:** 20 attachment chips appear on the message they are writing, each
  with its progress and a retry. They write, then send. It works in a new chat,
  where before it answered "Send a message first, then add these photos."

Three or fewer still go inline, where the agent sees the pictures directly.

What is given up: the box no longer keeps a card listing files not yet put away,
and no longer reminds the agent about them after a week. Attachments wait in the
box's temporary folder and are deleted after 7 days if the agent never files
them. That is already so for every web attachment. The photos stay in the
phone's library.

## Smallest fix and budget

The smallest fix changes only the iPhone and leaves the server pipeline unused.
It fixes the experience and saves nothing.

Deleting: about 6,300 lines (server 2,270 and its tests 2,579; iPhone 866 and
its tests 555). New: about 450 lines of Swift and tests. Authored docs: about
150 lines, mostly removed from `mobile-contract.md`. Generated output:
`doc-graph`. **BIG CHANGE** by count, almost all deletion. The boxholder said on
2026-12-23 that it can go.

## Stated preferences this plan trades against

- Boxholder, 2026-12-23: "Seems like bulk upload can be removed, we have other
  paths for that." Earlier the same day: "There are more ways to add things to
  chat than there should be, we could try to improve on that, isolate just the
  ones that need."
- `docs/mobile-contract.md` §8: routing picks how a file is represented, never
  where it goes. The iPhone is the last surface that breaks this rule.

## What already exists

- **The rule, on the web:** `file-routing.ts` `routeAddedFiles`. When the photos
  do not fit inline, the whole new selection uploads and is named by `[file#N]`.
- **The iPhone's file path:** `NativeComposerView.importFile` →
  `draftStore.addFile(from:originalName:mimeType:size:)` → `uploadFile` →
  `POST /api/chat/upload-file`. It gives each file a chip, progress, a retry and
  a place in the saved draft.
- **Reading a photo as a file:** `BulkPhotoStaging.PickedPhotoFile`, a
  `FileRepresentation` import that never holds a whole camera roll in memory.
  This part is kept and moved.
- **Shared with capture and voice, and kept:** the staging store. Only its
  `"bulk"` kind goes.

## Prior art (external)

No new premise. The reason to read files and not `Data` is recorded in
`BulkPhotoStaging.swift` and in `docs/plans/chat-photo-batch-upload.md`.

## Ontology

Removed: bulk session, upload batch, `<upload>` message. Nothing added.
`uploadBatch` in the web composer is a different thing with a similar name (the
folder one message's attachments share) and stays.

## Tracks / scope

### Track 1: the iPhone attaches

1. **One send gate, first.** A tapped Send checks for unfinished files. A spoken
   Send checks only `sendBlockers`, which knows about the bulk upload and not
   about files. So today a spoken "send" with one file still uploading saves a
   message that cannot finish, and it holds up the messages after it. Fix: one
   readiness check, used by both, that covers photos still being read and files
   not yet uploaded, and is asked before the draft or the dictation is consumed.
2. **Read the whole selection into the draft, then upload.** Each photo is
   imported to a file and added as a chip, one at a time. Uploads start after.
   Closing the app during the upload then loses nothing. Closing it during the
   import leaves a short selection, so the draft records how many were picked and
   says "12 of 20 photos were added" on return.
3. **One upload queue** for picks and retries, two at a time, so memory is
   bounded. Progress and completion are matched on the file's stored name, not
   its number: numbers start again after a send, and a late upload could mark
   the wrong photo as done.
4. **Expired uploads.** The box deletes an unsent draft's files after 7 days,
   and the phone still shows them as uploaded. Before sending, a file uploaded
   more than 6 days ago is uploaded again from the phone's copy.
5. **Size limit:** the web's client limit (50 MB less 16 KB for framing), since
   the server's proxy counts the framing too.

Photos already inline stay inline, as on the web. A photo that cannot be read is
named in the status line.

**Remove:** `BulkUploadAPI`, `BulkUploadCoordinator`, the rest of
`BulkPhotoStaging`, `uploadPhotoBatch`, `stageComposerImages`, `batchProgress`,
their tests, and their entries in the Xcode project.

**First chunk:** step 1 with its tests. It fixes a bug that exists today and can
land alone.

### Track 2: the old cards (done 2026-12-23)

Of the 8 `upload-batch` cards in production, 7 were already in the box's trash. The
agent filed the last one, with the boxholder's yes: it had asked "Should I go
ahead?" in October and nobody answered, and the weekly reminder does not reach a
closed chat. Track 3 settled the three staging sessions that were left.

### Track 3: the server stops accepting batches (done 2026-12-23)

- **Drained 2026-12-23:** the three leftover staging sessions were deleted with
  the boxholder's yes, after checking that each photo is a live file in the box.
  All 8 old cards are in the trash. A second check
  right before landing found no `"bulk"` sessions.
- **Removed:** `routes/bulk-upload/` and its registration in
  `server-box-scope.ts`, `core/bulk-upload/`, `staging-stream.ts`, the `"bulk"`
  cases in the staging store and in `capture/resume.ts`,
  `schemas/upload-batch.tsx`, the `<upload>` paragraph in the chat prompt, three
  knowledge audits, the two capture tests' use of these modules, and
  `mobile-contract.md` §5.6, rows U1 to U6 and the exception in §8.
- **Keep, so old chats still read well:** the decoder in
  `shared/delivered-user-message.ts` and `UploadChip.tsx`. The builder and
  `parseUploadWrapper` go; the codec keeps its serializer because its round-trip
  test needs one per kind.
- **Keep while old batch folders exist, trash included:** the `.gitattributes`
  patterns in `lib/asset-extensions.ts` and the matching check in
  `core/annex/info-attributes.ts`.

## Could this be simpler?

The simplest version is Track 1 alone. It leaves about 4,800 server lines that
nothing calls, which is the reason for doing this at all.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Send, tapped or spoken, while photos are read or uploaded | new: 20 photos, first import held, one upload failed | the one gate | clear |
| App closed partway through the import | new | the draft knows the count | clear |
| App closed partway through the uploads | draft store tests | saved files; retry | clear |
| A late upload finishes after its photo was removed | new | matched on stored name | clear |
| A draft is sent a week after its uploads | new | uploads again | clear |
| A photo cannot be read from iCloud | new | named in the status line | clear |
| An old phone build calls a removed route | yes, `.failed` branch | keeps the text | clear for a new batch |
| A batch is unfinished when the server half goes | none | Track 3's drain | clear once drained |
| Agent never files the attachments | none | deleted after 7 days | silent, accepted |

> **Accepted:** attachments the agent never files expire after 7 days. The web
> has worked this way since September, and the photos are still on the phone.

> **Accepted:** an old build that is asking about a batch it already sealed could
> read a missing route as "delivered". The drain leaves no such batch.

## Agent-flow / user-flow edge cases

Walk in: pick 20 photos → `loadPhotos` → over the inline limit → each becomes a
saved draft file with a chip → uploads → write text → send → the agent gets the
text with `[file#1]`… and an `<attachments>` list of paths. Way out: remove a
chip before sending; after sending, the agent files or ignores them.

- Two picks before sending: they add up in one message.
- No chat yet: works, since the upload is not tied to a chat.
- Partial rollout: ADDRESSED by the order of the tracks.
- Stale ref: an `<upload>` chip whose card is gone behaves as any missing card.

## NOT in scope

- Files over 50 MB on the iPhone. The web can send them in pieces; the iPhone
  could later.
- Capture and quick capture. The boxholder wants to think more about quick
  capture; capture is the next place to look for overlap.
- The document scanner's upload path, which is in use.

## Open design questions

None. The attachment list already scrolls at a fixed height, so 20 chips fit; the
phone trial will show whether that is comfortable.

## Knowledge audits

No new concept. Three bulk-upload audits were deleted and not replaced.

## What will hold this after it ships

Swift tests for the send gate, the import, the queue and the routing rule, and
`mobile-contract.md` §8, which has one rule for both surfaces.

Not yet written: a walk that picks more than three photos on the web and checks
that all arrived. The B-inventory journey still has two photos; it needs two
more.

## Implementation order

1. Track 1, step 1. 2. The rest of Track 1; install on the phone; the boxholder
tries it with 20 photos. 3. Track 2. 4. Track 3.

## Rollout shape

Two landings, with a phone build and the 8 cards between them.
