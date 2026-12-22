---
title: "The iPhone app cannot attach a file over 50 MB to a chat message"
workstream: unattached
area: ios
filed-by: agent
discovered-in: worktree-chat-upload-failures — left out of scope of large files in the web chat
---

The iPhone app refuses a file over 50 MB when it is added
(`ChatUploadLimits.maximumFileBytes`, checked in
`ios-app/BeeBox/Views/NativeComposerView.swift` and
`ios-app/BeeBox/Services/ChatAPI.swift`). The web chat takes up to 1 GB. Large
files are mostly phone videos, so the person most likely to have one is using
the app that refuses it.

The box side exists: `beebox/src/webapp/routes/chat/large-upload.ts` takes a
file in pieces of at most 8 MB, reports how much it has, and accepts a paired
device's token. The web client
(`beebox/src/frontend/src/lib/large-file-upload.ts`) shows the sequence. The
behavior to match is in
[the plan](../../beebox/docs/implemented-plans/chat-large-files.md): ask before
uploading, continue after a dropped connection, and say what a pressed Send is
waiting for.

Open for the app: `ChatAPI.uploadFileRequest` takes the whole file as `Data`, which a
file of this size cannot use, and an upload of minutes meets iOS suspending the
app in the background. `beebox/docs/mobile-contract.md` says native never calls
these routes, so it changes too.
