---
title: "Attach files up to 1 GB to a chat message"
status: implemented
workstream: chat-upload-failures
issues:
  - ../../../issues/closed/features/2026-12-21-attach-files-over-50-mb-in-chat.md
---
# Attach files up to 1 GB to a chat message

The composer refuses a file over 50 MB. This plan lets the web composer upload one up to 1 GB, after a confirmation, in pieces that survive a dropped connection. It also makes a Send that is waiting for an upload visible, for files of every size.

**Issues addressed:** `2026-12-21-attach-files-over-50-mb-in-chat`. Also searched "resumable", "chunked", "video", "upload"; `2026-10-09-youtube-and-audio-files-as-sources` is near (what the box makes of a media file) and stays separate.

## Design

### Situations

- When I have a five-minute phone video of a leaking roof, I want to give it to my box with a sentence about it, so I can ask what it shows without first finding a file-sharing service.
- When my train goes into a tunnel at 60%, I want the upload to carry on afterwards from about there.
- When I have written the message and pressed Send while the file is still going, I want to see that it is waiting, for what, and for how long, and to be able to take it back.
- (Not wanted) When I drop the wrong file, I do not want 800 MB to start moving because I let go of the mouse.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| File of 50 MB to 1 GB added | Ask | Modal dialog | Interrupts: the person has just acted, and the upload costs time and data |
| File over 1 GB | Refuse; show | The existing "too large" toast, naming 1 GB | Same |
| The box has no room for it | Show | The chip fails with the reason | Waits in the composer |
| Large upload running | Show | The file's own attachment chip: percent and time left | Waits in the composer |
| Connection lost | Show | The chip says "Waiting for the connection" and continues by itself | None needed |
| Send pressed while any upload runs | Show | A line above the composer row | Waits there until it sends |

### Spirit

- **Serves:** see the gears. The wait has a name, a number and a way out.
- **Risks:** feel like a place: a dialog is a gate. It appears only over 50 MB.

### Trust

The upload is confirmed by the person each time. Nothing learns to skip the question.

### When it goes wrong or does nothing

- **Dialog:** "Upload clip.mov? It is 340 MB." It does not mention the weekly cleanup (boxholder: no reason to). Upload / Cancel. Several large files in one selection share one dialog that lists them.
- **Waiting line:** "Waiting for clip.mov to upload: 43%, about 2 min left. Your message will send then." with **Don't send yet**. With several uploads: "Waiting for 3 files to upload: 43%…". No time estimate until 5 s of movement has been seen. When only a photo's original is still going, there is no name to show: "Waiting for a photo to upload."
- **A file fails while Send waits:** nothing is sent. (A photo's original that fails does not stop the message; it goes with the reduced photo, as today.) The line goes, the chip says why, and the existing "Not sent" toast names the file.
- **The person switches to another chat while Send waits:** the send is taken back and the draft kept. The draft is shared by the box's chats, so words typed after the switch could otherwise go to the first chat.
- **Page reloaded:** the chip is dropped with today's note, and the file has to be picked and sent again from the start.

### Walkthrough

Priya picks `clip.mov` (340 MB), confirms, and types. The chip counts up. Priya presses Send at 43%; the line appears and the Send button shows a spinner. The wifi drops; the chip says "Waiting for the connection"; it returns and the count goes on from 44%. At 100% the message goes with `[file#1]` and the agent reads `_tmp/chat/<uploadId>/clip.mov`. A week later the sweep removes it, unless the agent filed it.

## Smallest fix and budget

Smallest fix: the waiting line alone (track 1), which is worth landing by itself. Whole plan estimate: 900 lines of source and tests, 80 of authored docs, no generated output. 

## Stated preferences this plan trades against

- Boxholder: "Those files should probably require confirmation, and then upload in a more dedicated way or something."
- Boxholder: "delete after a week unless filed. I guess we'll just wait on the message. The send button needs a clear indication why you can't use it, or like if you press it then it should say 'waiting for upload to complete' or something."
- Boxholder, earlier: do not raise the 50 MB request limits. Each piece stays under them.
- `adding-api-endpoints.md`: tRPC by default; raw routes for transports that do not fit it.

## What already exists

- **Send already waits.** `submitTypedDraft` awaits `awaitUploads()` and then sends (`conversation/typed-submit.ts`); voice does the same through `captureVoiceSend`. `sendInFlightRef` in `everywhere/InteractiveChat/actions.ts` stops a second send. Nothing renders that state: the wait is invisible. Reuse, and give it a store.
- **Chip lifecycle, retry, abort, reasons:** `composer-file-uploads.ts`, `file-upload.ts`, `stall-watch.ts`. Reuse.
- **Destination and expiry:** each directory in `_tmp/chat/` is swept whole once its newest file is a week old (`core/housekeeping.ts`). A large file gets a directory of its own there, so the sweep needs no change and no other attachment extends its life.
- **Owner check:** `authorizeCaptureSessionOwner` in `routes/capture-request-owner.ts`, as bulk upload uses it.
- **Bulk staging** (`core/capture/staging-stream.ts`): streams an item to disk, 1 GB per session, but one request per item. It also ends in an `upload-batch` card and its own `<upload>` message. Not reused: this file belongs to a message the person is writing. The 1 GB number is the same.
- **Free space:** `hub/disk-health.ts` reads `/`. Boxes can live on another volume, so the check here reads the box root.

## Prior art (external)

- tus (https://tus.io/protocols/resumable-upload), evaluated only. Its core is what this plan does: the server's byte count is the offset, and a piece is accepted only at that offset. Its server library, extensions and headers are not needed for one client and one route.
- Cloudflare's request body cap depends on the plan (https://developers.cloudflare.com/workers/platform/limits/). An 8 MB piece is far under every tier, so the exact number does not matter here.

## Ontology

- **Large file** (new): over `CHAT_UPLOAD_CLIENT_MAX_BYTES` and at most `CHAT_LARGE_FILE_MAX_BYTES` (1 GB). A third outcome of `routeAddedFiles`, beside `upload` and `tooLarge`.
- **Large upload** (new): one confirmed file, identified by a random id the server mints. It is the directory `_tmp/chat/<uploadId>/`, holding the file under its own (sanitized) name and `.upload.json` with the owner and the declared size. The file's size on disk is the only progress record. It is complete when that equals the declared size. Not a batch: it holds one file, and the message's other attachments are elsewhere.
- **Piece** (new): at most 8 MB, sent with its offset.
- **Waiting send** (new): a send that has captured its recipient and awaits uploads. At most one per composer, whichever way it was sent.

## Tracks / scope

### 1. A send that waits says so

- **What:** a small store beside the emission store holding `null | { cancel }`. `runSend`, `runStopSend` and `sendVoiceSegment` all enter it through one helper, which wraps `awaitPendingUploads`, holds the slot until the send commits, and rejects when canceled. It replaces `sendInFlightRef`, which guards typed sends only. `WaitingSendLine` renders it on desktop and phone, with `role="status"`.
- **A second send while one waits:** a typed one does nothing, as today. A spoken one puts its words in the draft by the existing refusal path, so they go with the waiting message.
- **Direction:** the line shows only if uploads are still running 400 ms after Send, so an ordinary small file does not flash it. The Send button stays enabled; while a send waits it shows a spinner and its title says why. With an upload running and nothing sent yet, its title is "Send when the upload finishes".
- **Cancel:** typed text was never cleared, so it is still in the composer. A canceled voice send puts its words in the draft, without an error toast. Switching chats cancels.
- **A spoken message that waits over 10 s** becomes a typed one: its words go into the message box by the existing stop-to-edit path (which still improves them from the recording), dictation ends, and the send waits on. Spoken words are otherwise nowhere on screen or saved for the length of the upload. The message then goes as typed text. With live text paused the words come only from the recording, so the message is not sent by itself: a notice says to send when they appear.
- **A file that fails ends the wait at once,** even with others still going.
- **What sends:** the draft as it is when the upload finishes, as today, so edits made while waiting are included.
- **First chunk:** the helper, the store and the line, for all three send paths.

### 2. The box takes a file in pieces

- Four raw routes under `/api/chat/large-upload` (`routes/chat/large-upload.ts`, over `core/chat/large-upload.ts`). Raw rather than tRPC, for the three small ones too: they share the piece route's owner check, which needs the request, and the cancel sent when the person opens another box must reach the box the upload started on, where the tRPC client's address follows the page.
- `POST` starts one: `{ name, size, mimetype }` → `{ uploadId }`. Refuses over 1 GB, and refuses when the box's disk would be left with under 2 GB.
- `PUT …/:uploadId?offset=N` adds a piece. Its own `bodyLimit` is 8 MB, so a larger body is refused before it is buffered. Under a per-upload lock it appends when `N` equals the file's size, and answers `{ received }`. Any other offset is a 409 with `{ received }`, and the client continues from there. Bytes past the declared size are a 400. Each append checks free space again, because several uploads can pass the check at the start together; no room is a 507.
- `GET …/:uploadId` → `{ received, file }`, where `file` is the record `/upload-file` returns, once complete. It changes nothing, so there is no publish step to lose or repeat.
- `DELETE …/:uploadId` removes the directory.
- Every operation checks the owner in `.upload.json`.
- Images: no HEIC conversion at this size. The file is stored as sent.

### 3. The composer sends one

- `routeAddedFiles` gains `large`. `addFiles` opens the dialog at once, with no request to the box. On Upload, the chip and token go in synchronously, as for any file, and `start` runs as the first step of that chip's upload, so its failure is the chip's failure. On Cancel, nothing was created.
- `lib/large-file-upload.ts`: `start`, then pieces in order over XHR with the existing stall watchdog, then `GET` for the record. Large files upload one at a time. A network error, a stall, or a 502, 503 or 504 waits, asks the box for the offset, and goes on; the pauses grow to 10 s, and the count starts over whenever a piece lands. After 60 failures in a row (about ten minutes), the chip fails with Retry, which continues from the box's offset. A 507 fails at once: "The box does not have room for this file."
- `FileTransferState` `uploading` gains `waiting?: true`, for "Waiting for the connection".
- Removing the chip aborts and sends the `DELETE`. A file that has landed is left to the weekly sweep: another tab with the same draft may have sent it.

### 4. Docs

`mobile-contract.md`: large files are web only; iOS keeps refusing at 50 MB. A what's-new line. The box agent's guidance on `<attachments>` says that a file in `_tmp/chat/` lasts a week, if it does not already.

## Could this be simpler?

Simplest: raise nothing, show only the waiting line, and point people at a file-sharing link. It fails the request. Next: pieces with no resume, which is the same server code without the offset check; the offset is what makes a retry after a lost answer safe, so it stays. An earlier draft also had Pause and continuing after a page reload. Both are cut: the second needs a file's identity guessed from its name, size and date, and two different files that match would be joined into one. Parallel pieces would be faster on fast links and need piece bookkeeping; not worth it.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Piece lands, answer is lost, client sends it again | route test | 409 with the true offset; client moves on | silent, correct |
| Connection cut mid-piece | route test | the route buffers a whole piece before appending; a cut piece adds nothing | clear in the chip |
| Server dies during an append | route test on a short partial | the size on disk is the offset; the next piece starts there | silent, correct |
| Two uploads together pass the space check | route test | each piece checks again; 507 | clear |
| Disk fills anyway | no | ENOSPC is a 507 | clear |
| File edited during the upload | no | its last-modified changes only on a new pick; the browser fails the read of a changed file, which is today's "Can't read this file" | clear |
| Chat switched while a send waits | helper test | send canceled, draft kept | clear |
| Spoken send while a typed one waits | helper test | words join the draft | clear |
| Canceled wait resolves later | helper test | the helper settles once | n/a |

Accepted: opening another box stops a large upload and cancels it on the box; the file has to be picked again. Also, after two review rounds: an upload that ends in the instant between choosing another chat and that choice taking effect still sends to the first chat; within 10 s, or while a recording with no live text is transcribed, switching boxes can lose the spoken words and two spoken segments can change places; a message that became typed can go ahead of an earlier spoken one still being transcribed.

## Agent-flow / user-flow edge cases

- Way in: walkthrough. Way out: Remove cancels and deletes the directory; a closed tab leaves it for the weekly sweep.
- Stale ref: a message older than a week names a file that is gone. True today for every attachment.
- Fabricated value: `size` and `name` come from the client. `size` only bounds the file; `name` goes through `sanitizeFilename`.
- `uploadId` is minted by the server and accepted only in its exact pattern, so it is never a path.
- A spoken send that lands while the dialog is open goes without the file, which then joins the next draft.
- Two agents, validation errors, migration, hand edits: not reachable; no card changes.

## NOT in scope

- iOS. Its composer refuses at 50 MB; a large-file path there is its own work.
- Sending other messages in the same chat while a large file uploads. The boxholder chose to wait.
- Making the agent better at video. ffmpeg is on the server; whether the agent uses it well is a separate question.
- Keeping large files longer than a week, or off the box.
- Pause, and continuing an upload after a page reload.

## Open design questions

- The free-space floor: 2 GB matches the floor in `disk-health.ts`. Its health check warns earlier, at 10% of the disk. Lean: 2 GB, because a refusal is worse than a warning.

## Knowledge audits

One if the agent guidance gains the one-week rule in track 4: ask what it does with an attachment the boxholder wants kept.

## What will hold this after it ships

Route tests for the offset rules, unit tests for the client loop with a fake transport and clock, and a test of the waiting helper. The sweep already has tests; it gains one case.

## Implementation order

1. Track 1, a commit of its own. 2. Track 2. 3. Track 3. 4. Track 4 with the exhibit.

## Rollout shape

No data changes. An old tab keeps refusing at 50 MB.
