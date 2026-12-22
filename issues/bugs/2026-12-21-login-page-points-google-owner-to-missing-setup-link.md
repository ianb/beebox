---
title: "The login page tells a Google owner to use a first-run setup link that is never printed"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: "worktree-auth-store-per-box-users — cross-model review of the account administration change"
---

With `BBX_OWNER_EMAIL` set and no local account, the login page says "Run the
first-run setup (see the server console for the link)" and `/auth/methods`
answers `setupRequired: true`. The server prints no such link: with an owner
configured, `maybeArmFirstRunSetup` (`beebox/src/webapp/setup-token.ts`) returns
early.

`computeSetupRequired` and `/auth/methods` in
`beebox/src/webapp/routes/auth/register.ts` test only that no account exists.
They should also test that no owner is configured, as startup does.
