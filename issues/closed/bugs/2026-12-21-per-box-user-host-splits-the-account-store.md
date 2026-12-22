---
title: "Admin invite and password-reset links are dead when each box runs as its own OS user"
workstream: auth-store-per-box-users
area: beebox
filed-by: agent
discovered-in: "worktree-auth-store-per-box-users — creating a member account on a per-box-unit host"
resolution: implemented
---

**Closed (implemented, 2026-12-21):** Resolved on worktree-auth-store-per-box-users (through 85a649ec2): account status, invites and reset links are created by the login process at /auth/*, the box grants access when the hub asks, and an unreadable allowed list refuses. Plan: hub-owned-accounts. Verified with a two-process test as one OS user; file permissions between users and production were not exercised.

On a host where each box runs as its own OS user, Admin → Invite creates a link
that always answers "Invite unavailable". Password-reset links fail earlier: the
box sees no local accounts, so Allowed Users offers no reset.

**Cause.** The account store and the invite store default to a path under the
process's home (`beebox/src/webapp/local-users.ts`, `authFilePath`). The box
process mints the link (`admin.createInvite`) and writes it under the box user's
home. The hub serves `/auth/invite` and reads its own home. Neither user can or
should read the other's file: the hub's file holds password hashes.

**Also wrong on such a host.**

- Accepting an invite writes the box's `_config/box.json` from the hub process,
  which has no access to the box's files.
- An open invite checks whether an email is already allowed on a box by reading
  that file. The hub cannot read it, and the failed read counts as "not listed".
- Admin labels every allowed user as having no password account, and calls a
  Google-only user "Needs account setup".

Tests did not catch it because they run the box and the hub as one user with one
store.
