---
title: "POST /api/upload has no client"
workstream: heic-intake-conversion
area: beebox
labels: [upload]
filed-by: agent
discovered-by: agent
discovered-in: worktree-heic-intake-conversion — listing every path that writes upload bytes into a box, 2026-11-22
resolution: implemented
---

**Closed (implemented, 2026-11-22):** Removed POST /api/upload and registerCommandRoutes on 2026-11-22; executeCommandStreaming stays for its tests.

`POST /api/upload` (`beebox/src/webapp/routes/commands.ts`, `registerCommandRoutes`) takes one multipart file, writes it to the box's `_tmp/` under a random UUID name, and returns its absolute path. Nothing calls it. A search of `beebox/src/frontend`, `ios-app`, `beebox-clerk`, and `mac-app` for `/api/upload` found only the route itself. The chat composer and iOS use `POST /api/chat/upload-file`; bulk and capture uploads have their own routes. The REST-to-tRPC consolidation kept it as "a file upload" without naming a caller (`beebox/docs/implemented-plans/rest-to-trpc-consolidation.md`).

An unused upload route is still an authenticated write surface, and each change to upload handling must remember it: the HEIC-to-WebP conversion added a call there only to keep every path consistent.

`registerCommandRoutes` registers only this route. Removing it would also remove that function and its registration in `beebox/src/webapp/server-box-scope.ts`.

Open question: is there an external caller (a script, a box procedure, an old client) that the search cannot see?
