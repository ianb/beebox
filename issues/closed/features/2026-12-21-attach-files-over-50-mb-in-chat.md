---
title: "A file over 50 MB cannot be attached to a chat message"
workstream: chat-upload-failures
area: beebox
filed-by: agent
discovered-in: worktree-chat-upload-failures — a phone video too large to attach
resolution: implemented
---

**Closed (implemented, 2026-12-21):** 053827b81, eea960efc, 9deea1048. The web composer uploads up to 1 GB in 8 MB pieces after a confirmation. The iOS composer still refuses over 50 MB; that was left out of scope. What the box does with a large video was not addressed.

The chat composer sends each attached file as one multipart POST to
`/api/chat/upload-file`. A file over 50 MB cannot arrive. Phone videos are often
larger than this, so a person who wants the box to look at one has no path from
chat.

Three layers limit the size of one request: `@fastify/multipart` in
`beebox/src/webapp/server/app.ts`, `client_max_body_size 50m` in
`beebox/deploy/nginx/beebox.conf`, and the Cloudflare proxy in front of
production, whose limit depends on its plan. A larger limit in the first two
does not remove the third.

The tension: an upload in several requests (chunked, perhaps resumable) passes
all three limits and could also continue after a dropped connection. It adds
server state for unfinished uploads, their cleanup, and a second upload contract
that the iOS composer shares (`beebox/docs/mobile-contract.md` §5.4). The capture
and bulk routes already stage items for a session, but each item is still one
request.

Also open: what the box should do with a file of several hundred megabytes after
it arrives. `_tmp/chat/` keeps a batch for a week, and the route holds the whole
file in memory while it writes it.
