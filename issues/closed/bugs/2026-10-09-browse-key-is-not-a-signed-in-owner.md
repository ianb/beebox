---
title: "The browse key is not a signed-in owner at /auth/me, so Settings and Admin panels behave as signed out"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-journey-walks-oct — F-newcomer journey walks, 2026-10-09
resolution: implemented
---

**Closed (implemented, 2026-12-27):** Boxholder's decision, 2026-12-27: owner on boxes that allow it. The browse key is now the signed-in owner on a box that sets `agentBrowsing: "owner"`, and opens nothing on any other box. The hub tells the box that the key was used. Password change, sign-out and account administration stay refused. On a box that uses the machine's real key store (`main`), Secrets, publishing, backups and device pairing stay refused too.

On a box with `agentBrowsing: "owner"`, a browse-key session is treated as the owner by box routes, but `GET /auth/me` answers 401. In the F-newcomer walk (session `aa-f2`, `GET /journey-walks-oct/auth/me` gave 401):

- Settings shows "Password: Sign in to manage a local password" (`PasswordSection` shows this when `/auth/me` gives no user).
- Secrets and Cloudflare refused ("requires an authenticated owner").
- The chat treated the same person as the owner.

The boxholder has said a Secrets panel an agent cannot exercise is a bug.

## Mechanism (read in source)

`registerAuthMe` (`beebox/src/webapp/routes/auth/register.ts:201-206`) calls the base `resolveRequestIdentity`. That function never returns the `"browse"` source (documented at `beebox/src/webapp/auth.ts:369-376`). The browse rung exists only in `resolveBoxIdentity` (`beebox/src/webapp/box-identity.ts:97-111`), which the box auth hook (`server-box-scope.ts:112,241`), chat send (`routes/chat/send-routes.ts:84`) and capture (`routes/capture-request-owner.ts:20`) use. So `/auth/me` sees no email and returns 401. The frontend reads `/auth/me` through `useCurrentUser`.

The secret store in the walk was isolated, so the shared-store guard (`server-box-scope.ts:305-316`) is not the cause. The Cloudflare refusal path was not traced.

## Why the fix is not obvious

`/auth/me` is the session-cookie truth, and `auth.ts` states that the browse key is still a machine credential. Making `/auth/me` answer for it widens what the SPA believes about the browse key (password change, sign out). Options: answer `/auth/me` with `resolveBoxIdentity` and a flag such as `source: "browse"` that the SPA reads; or leave it and accept that agent walks cannot exercise these panels. This is the same defect as the 2026-10-08 F walk's harness note; the 2026-10-08 report left it unverified.

Related: [browse cannot authenticate dev pages](2026-07-31-browse-cannot-authenticate-dev-pages.md) (closed; the earlier browse-auth work).

Report: [F](../../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-09.md) (rows 42, 55, 81; harness note H3).

## Re-encounter 2026-10-22 (journey walks)

- [F-newcomer](../../../beebox/test/user-stories/journeys/F-newcomer/reports/2026-10-22.md) (row 34, H5): `/auth/me` returns 401 from the browse key on a box with `agentBrowsing: "owner"`.
- [H-handover](../../../beebox/test/user-stories/journeys/H-handover/reports/2026-10-22.md) (rows 32, 53; H5), a journey about a second person using someone else's box. The browse key is not a signed-in user, so `injectUserAttr` (`beebox/src/webapp/routes/chat/helpers.ts:261-266`) adds no `user` attribute and the agent cannot know who typed. It wrote "If Priya already knows" to Priya until she said who she was. The walk therefore cannot test whether updates record who acted. A journey that needs a second identity needs browse to sign in as a second local user.

## Re-encounter 2026-10-26 (encrypted backup Admin)

On the isolated worktree `test1` box, the browse key reaches Admin and the ordinary owner-only Backup section, but `admin.encryptedBackupStatus` returns 403 from `authenticatedOwnerProcedure`. The hub process and box child both have `BBX_SECRETS_STORE_ISOLATED=1` and the worktree-specific secret-store path. The hub's `decideHubAuth` (`beebox/src/hub/server/core.ts`) converts browse-key access into `x-bbx-hub-auth: off`; it does not pass a signed-in owner identity to the child. The child has no `BBX_BROWSE_API_KEY` and treats the request as open access, which `authenticatedOwnerProcedure` correctly refuses. This also reproduces with `secrets.boxStatus`. The Encrypted backups UI now explains that a signed-in owner is required, but the browse-key walk cannot exercise its setup form.

## Re-encounter 2026-12-18 (secrets-add-grant worktree)

`secrets.boxStatus` returns 403 for the browse key on the worktree `test1` clone, which sets `agentBrowsing: "owner"` and runs on the isolated store. `voice.capabilities`, a plain `ownerProcedure`, returns 200 on the same request. Cause, read in source: `decideHubAuth` (`beebox/src/hub/server/core.ts:257-261`) answers a browse-key request with `x-bbx-hub-auth: off`; `resolveRequestIdentity` in hub mode turns that header into `source: "open"` (`beebox/src/webapp/auth.ts:475-477`); `resolveBoxIdentity` returns an open identity before the browse rung (`beebox/src/webapp/box-identity.ts:89`). So behind a hub the box's `agentBrowsing` setting is never read.

A second consequence, not yet tested: `isOwner` is true for an open identity (`server-box-scope.ts:329`), so behind a hub the browse key is the owner on plain owner procedures of a box that does NOT set `agentBrowsing: "owner"`. `.claude/skills/browse/references/authentication.md` says the key is nobody on such a box.

Smallest fix suggested: in the `browseAuthed` branch send only the hub secret, not the auth-off header, so the child runs the browse rung. That needs the child to verify the browse key, and the 2026-10-26 note says the child has no `BBX_BROWSE_API_KEY`; check how `serverSecret` reaches the child first.

## Note 2026-12-26

Tested with a real hub and a real box process, on a box with no `agentBrowsing` setting and a browse key on each request:

- `voice.capabilities`, an owner procedure, returned 200. So behind a hub the key is the owner on a box that did not opt in. The browse documentation says it is nobody there.
- `secrets.boxStatus` returned 403.
- `/auth/me` returned 401.

The 2026-12-18 suggestion is not enough alone. The hub withholds `BBX_BROWSE_API_KEY` from its boxes on purpose (`beebox/src/lib/credential-env.ts`), so the box cannot check the key. The hub would have to tell the box "this request used the browse key", and the box would then apply its own setting.

**Question for the boxholder (2026-12-26):** The browse key is the credential that lets an agent open a box in a browser on the development machine. Should it act as the signed-in owner on boxes that allow it, and as nobody on all others?

- Yes: on `test1` and its copies an agent can use every page, Settings, Secrets and backups included. On a box without the setting, an agent loses the owner access it has today by accident. The cost is a change to the sign-in code in the hub and the box, about one session with review.
- No: agents cannot test those panels, and the key stays the owner of every box behind the development hub.

Lean: yes. Password change and sign-out would stay refused for the key.
