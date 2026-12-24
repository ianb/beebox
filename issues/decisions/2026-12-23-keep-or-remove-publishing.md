---
title: "Decide whether Bee Box keeps its own publishing system"
workstream: code-accounting-survey
area: beebox
labels: [publishing, code-size]
filed-by: agent
discovered-by: Ian
discovered-in: code-accounting-survey — "the whole publication system is... questionable"
---

Bee Box can publish box content to a public site through its own Cloudflare
Worker. Decide whether that is worth its size, or whether a box should publish by
some other route.

What is there: `beebox/src/publish/`, `beebox/pub-worker/`, the Cloudflare
services in `beebox/src/services/`, the connection and binding records in the
secret store, the Admin and publication screens, and the `publication` card type.

If it stays, two parts need a decision of their own:

- **Publishing to a restricted audience** (`pub-worker/src/access.ts`,
  `access-auth.ts`, about 370 lines). It was started and is not finished:
  approval refuses these audiences today. Finish it or remove it.
- **One Worker per publication** (`pub-worker/src/site.ts`,
  `ensurePinnedWorker` in `src/publish/managed-publications/workers.ts`, about 150
  lines). New publications use one shared Worker. On 2026-12-23, 1 of 3
  production publications was still bound to its own Worker. Move or revoke that
  one before removing the code.

If it goes, existing public links stop working or need a new home first.
