---
title: "Chat file upload: refuse too-large files, end every failure visibly"
status: implemented
workstream: chat-upload-failures
issues: []
---
# Chat file upload: refuse too-large files, end every failure visibly

A file added to a chat message uploads before the message is sent. A file over 50 MB can never arrive, but the composer starts the upload anyway, and an upload that stops moving stays "uploading…" for ever. This plan refuses the file at the moment it is added, and ends every other failure in a chip that says why.

**Issues addressed:** none. Searched the queue for "upload", "resumable", "chunked", "stall" and "50 MB". The capture page has its own issue for a weak retry control (`2026-08-03-capture-upload-error-retry-affordance-weak`), which is a different surface.

## Design

### Situations

- When I drop a five-minute phone video into a message to my box, I want to know at once that it is too big, so I can trim it or share it another way instead of watching a bar.
- When I attach a PDF on hotel wifi and the wifi dies, I want to see that the upload stopped, so I can retry it and not wait.
- When I have written a paragraph around an attachment and the upload fails, I want my text and my other attachments left alone.
- (Not wanted) When my upload is only slow, or I switch to another tab for five minutes, I do not want it killed or declared dead.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| File over the limit is added | Refuse; show | Error toast. No chip and no `[file#N]` token | Interrupts: the person has just acted and is looking |
| Some files in a selection are over | Attach the rest; one toast names the refused ones | Toast and chips | Same |
| Upload fails or stops | Show | The file's own chip: the reason, and Retry when a retry can help | Waits in the composer; a send is refused until it is resolved (today's behavior) |
| Photo riding inline whose original fails to upload | Quiet, logged | None (today's behavior: the message carries the reduced photo) | Background |
| Upload is slow, or the tab is hidden | Quiet | Progress bar | None |

A refused file gets no chip because nothing about it can be resolved in the composer. A chip would put a token in the text and block the send until the person removed it. A photo that the browser cannot decode is already refused with a toast (`attachments.ts`, `unsupportedImageMessage`), and the iOS composer refuses an oversized file without adding it (`NativeComposerView.swift:1910`).

### Spirit

- **Serves:** see the gears. The chip states the actual reason, which today is only in a hover title that a phone cannot show.
- **Risks:** noise. The guard is one toast per selection, and no notice when an inline photo's original fails.

### Trust

Shows only. The box takes no action, and nothing retries by itself.

### When it goes wrong or does nothing

| Case | What the chip or toast says | Retry |
|---|---|---|
| Over the limit when added | "clip.mov" (340 MB) is too large to attach. The limit is 50 MB per file. | refused |
| The browser cannot start reading the file for 2 min | This device did not hand over the file. | yes |
| No bytes move for 30 s | The upload stopped moving. | yes |
| All bytes sent, no answer for 2 min | The file was sent, but the box did not answer. | yes |
| Connection lost | The connection dropped during the upload. | yes |
| 413 from the box or a proxy | This file is too large. The limit is 50 MB per file. | no |
| 401 | You are signed out. Sign in again, then retry. | yes |
| 403, 408, 429 | The box refused the file: *its reason* | yes |
| Other 4xx | The box refused the file: *its reason* | no |
| 5xx, or a proxy's HTML page | The box could not take the file (error 502). | yes |
| 2xx that is not an upload record | The box's answer could not be read. | yes |
| File moved or deleted since the pick | Can't read this file. Remove it and pick it again. (today's text) | no |

### Walkthrough

Priya picks `clip.mov` (340 MB) and `notes.pdf`. Routing refuses the video; a toast names it and the limit; `notes.pdf` gets its chip and token. The wifi drops at 40%. After 30 s without a byte the chip turns red: "The upload stopped moving." with Retry under it. Priya presses Retry, the chip goes back to a progress bar, and the file lands. The debug log holds one line for the refusal and one for the stall; the stall's line arrives when the wifi is back.

Every window counts only time the tab is visible, as `uploadBinary` does today. A tab that comes back gets a fresh window.

## Smallest fix and budget

The smallest fix is a size check in `addUploadFiles` and a timer in `uploadChatFile`. The chosen design is that plus readable reasons, with the timer taken from `uploadBinary`. Estimate: 600 lines of source and tests, 25 of authored docs, no generated output. `uploadBinary` has two callers (`pages/capture/api.ts`, `voice-staging-transport.ts`) and `uploadChatFile` one; no caller's signature changes.

## Stated preferences this plan trades against

- Boxholder: "we should reject it early. And generally needs improvements on the failure path there."
- Boxholder: do not raise the 50 MB limits; no chunked upload here.
- Prefer existing primitives: toast, chip, and the stall watchdog are all reused.

## What already exists

- `lib/binary-upload.ts` `uploadBinary`: XHR with a watchdog that resets on progress and forgives hidden time, typed errors, `signal`, and a reload blocker. Reuse: extract the watchdog only. Its content type and error classes drive the retry decisions of capture and voice, so the transports stay separate.
- `lib/file-upload.ts` `uploadChatFile`: `onerror`, `onabort`, `onload` only. Gains the watchdog.
- `composer-file-uploads.ts`: chip lifecycle, identity check, retry. Kept.
- Server: `@fastify/multipart` 413s an oversized file. Run against a listening test server with 51 MB and 340 MB files: both answered `413 {"error":"request file too large"}`, and `_tmp/` held no file. So nothing truncated is saved; only the wording needs work.
- iOS: `ChatUploadLimits.maximumFileBytes = 50 * 1024 * 1024` (`ChatAPI.swift:66`), checked on pick and before the request.

## Prior art (external)

No decision depends on an external premise. Why Chrome showed no error for the original upload is unknown (Cloudflare sits in front and was not probed), and the design does not depend on it: the watchdog ends any transfer that stops, whatever stopped it.

## Ontology

- **Chat upload limit** (new): 50 MB, in `src/shared/chat-upload-limit.ts`. The route accepts a file up to that size. The web client stops 16 KB short of it (`CHAT_UPLOAD_CLIENT_MAX_BYTES`), because nginx's `50m` counts the multipart framing too. Not the capture, scan or audio limit.
- **Refused file** (new outcome of `routeAddedFiles`): a file that gets neither representation. It never becomes a `FileItem`.
- **`FileTransferState` failed** (existing, `emission-store.ts:67`): `unreadable?: true` becomes `final?: true`, "a retry would fail the same way", because too-large now shares that meaning.

## Tracks / scope

### 1. One limit, and a clear server answer

- **What:** the shared constant and its sentence; the route passes `limits: { fileSize }` to `request.file()` and turns `FST_REQ_FILE_TOO_LARGE` into a 413 whose `error` names the limit.
- **Why:** the number is in four places the client cannot read, and "request file too large" names no limit. iOS shows this text as is.
- **Direction:** `app.ts`'s global multipart limit stays; other routes use it. A 413 from a proxy reads the same in the chip, whatever its body.
- **Contract:** the status and the `{error}` shape do not change. `mobile-contract.md` §5.4 and §8 gain the limit, and its "No count or size limit applies" is corrected.

### 2. Refuse on add

- **What:** `routeAddedFiles` returns `{ inline, upload, tooLarge }`; `addFiles` toasts and logs `tooLarge`.
- **Direction:** the size check runs before a representation is chosen, so every file over the limit gets the same answer, photos included.

### 3. Every upload ends

- **What:** `lib/stall-watch.ts` holds the watchdog from `uploadBinary`; `uploadBinary` and `uploadChatFile` both use it. `uploadChatFile` takes a `signal`.
- **Direction:** three windows: 2 min for the first read of the file, 30 s for each advance of the byte count, and 2 min for the answer, starting at `xhr.upload.onload`. The last is longer because no progress event can fire while the proxy forwards 50 MB and the box converts a HEIC.
- **Also:** each attempt has its own `AbortController`. Removing a chip or resetting the composer aborts it, so a send that is already waiting on it is released. The batch id is read before the first wait, while the draft is certainly the file's own.

### 4. Say why

- **What:** `uploadChatFile` rejects with one error class carrying `kind`, the message in the table above, and `final`. The "Not sent" message offers Retry only when a file has one. `FileChip` shows the message, with Retry below it unless `final`. One `console.error` per failure carries kind, size and percent sent, so it reaches `client-debug.log`. The forwarder drops a batch whose submit fails, which is the usual case when the connection has just died; it now keeps up to 100 entries and sends them again when that same box next answers. An entry never goes to a box other than the one it was logged in.

## Could this be simpler?

A size check and `xhr.timeout` would be smaller. `xhr.timeout` is a wall-clock limit, which kills a slow healthy upload; `binary-upload.ts` records that the capture page had that bug. Without the reasons in the chip, "Upload failed — retry" invites a retry of something that cannot work.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| File over the limit added | routing test | refused | clear |
| Transfer stops mid-body | fake-XHR test with a fake clock | stall error | clear |
| Slow transfer, or answer slower than 30 s | same test: must not fail | two windows | n/a |
| Proxy answers HTML 413 / 502 | mapping test | status-based text | clear |
| Chip removed mid-upload | fake-XHR abort test | aborted, not logged | silent by intent |
| Client without the check sends 51 MB | route test | 413 naming the limit; no file left | clear |
| Laptop sleeps mid-upload | no | the watchdog ends it within one window of the tab being visible; Retry | clear |
| Log submit fails | forwarder test | kept and sent again, bounded | n/a |

## Agent-flow / user-flow edge cases

- Way in and way out: the walkthrough above. Refusal leaves nothing behind; failure leaves the chip and the token until Retry or Remove.
- Send while uploading: `awaitPendingUploads` waits; it now always settles, because every attempt ends or is aborted. A failed file then refuses the send (`typed-submit.ts`). Before this change a stopped upload also held the send for ever.
- Reload with a failed chip: `partitionFiles` drops unfinished files with a note. Unchanged.
- Wrong tag, stale ref, two agents, hand edits, validation, migration: not reachable; no card or agent surface changes.
- Stored state that never clears: `final` lives only on an unfinished file, which a restore drops.

## NOT in scope

- Chunked or resumable upload for files over the limit: filed as an issue.
- Raising any 50 MB limit.
- iOS code: it already refuses on pick. The limit stays a mirrored constant.
- Automatic retry: the person has the control, and a retry sends the whole file again.

## Open design questions

None.

## Knowledge audits

No agent-facing concept changes.

## What will hold this after it ships

Unit tests on `routeAddedFiles`, `uploadChatFile` (a fake XHR and a fake clock) and the log forwarder, plus the route test.

## Implementation order

1. Tracks 1 and 2, with contract docs. 2. Track 3. 3. Track 4 and the exhibit.

## Rollout shape

No data changes. An older open tab keeps the old behavior until it reloads.
