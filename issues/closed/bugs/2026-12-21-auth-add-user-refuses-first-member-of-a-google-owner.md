---
title: "`bbx engine auth add-user` refuses the first member when the owner signs in with Google"
workstream: auth-store-per-box-users
area: beebox
filed-by: agent
discovered-in: "worktree-auth-store-per-box-users — creating a member account from the server's shell"
resolution: implemented
---

**Closed (implemented, 2026-12-21):** Resolved on worktree-auth-store-per-box-users (through 85a649ec2): add-user works with BBX_OWNER_EMAIL set and no accounts, says to add the email under Allowed users, and the docs name bbx engine auth.

When `BBX_OWNER_EMAIL` names the owner and no local account exists yet,
`bbx engine auth add-user` fails with "No owner account exists yet". Accepting an
invite in the same state works, since
[Google owners can invite](2026-08-08-google-owner-invites-require-local-owner.md)
(`addUser` in `beebox/src/webapp/local-users.ts` passes `allowMemberOnlyStore: false`).

Two related gaps:

- The command does not say that the new account can open no box until its email
  is added to a box's allowed users.
- `docs/server/configuration.md` and `docs/install/docker.md` call the command
  `bbx auth ...`. The command is `bbx engine auth ...`.
