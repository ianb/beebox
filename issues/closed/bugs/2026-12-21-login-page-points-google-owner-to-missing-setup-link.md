---
title: "The login page tells a Google owner to use a first-run setup link that is never printed"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: "worktree-auth-store-per-box-users — cross-model review of the account administration change"
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The login page and `/auth/methods` now offer first-run setup only when startup prints the link. An owner set by `BBX_OWNER_EMAIL` with no account and no Google sign-in now sees no setup hint.

With `BBX_OWNER_EMAIL` set and no local account, the login page says "Run the
first-run setup (see the server console for the link)" and `/auth/methods`
answers `setupRequired: true`. The server prints no such link: with an owner
configured, `maybeArmFirstRunSetup` (`beebox/src/webapp/setup-token.ts`) returns
early.

`computeSetupRequired` and `/auth/methods` in
`beebox/src/webapp/routes/auth/register.ts` test only that no account exists.
They should also test that no owner is configured, as startup does.

## Note 2026-12-26

Fixed. The login page, `/auth/methods`, and startup now ask the same question, `firstRunSetupOpen` in `beebox/src/webapp/setup-token.ts`.
