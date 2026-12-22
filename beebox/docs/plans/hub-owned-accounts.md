---
title: "Account administration runs in the process that owns the account store"
status: partial
workstream: auth-store-per-box-users
issues:
  - ../../../issues/closed/bugs/2026-12-21-per-box-user-host-splits-the-account-store.md
  - ../../../issues/closed/bugs/2026-12-21-auth-add-user-refuses-first-member-of-a-google-owner.md
---
# Account administration runs in the process that owns the account store

On a unit host each box runs as its own OS user, and the hub runs as another.
The account store and the invite store are files in the hub user's home. Admin
still mints invites and reset links in the box process, which writes a second
store nobody reads. This plan moves every account operation to the login
surface (`/auth/*`), which already runs in the process that owns the stores.
It also makes `bbx engine auth add-user` work for an owner who signs in with
Google.

**Issues addressed:**

- [Admin invite and reset links are dead](../../../issues/closed/bugs/2026-12-21-per-box-user-host-splits-the-account-store.md)
- [`add-user` refuses the first member](../../../issues/closed/bugs/2026-12-21-auth-add-user-refuses-first-member-of-a-google-owner.md)

Searched the queue for "invite", "add-user", "auth file": no open duplicate.

## Design

No design section: this restores decided behavior. Two visible differences are
listed under *Failure modes*: account controls need a browser session, and the
Admin overview tile no longer reports a broken account store.

## Smallest fix and budget

**Smallest fix:** set `BBX_AUTH_FILE` to one shared, group-readable file. It
gives every box user the password hashes and lets any box mint for any other.
Rejected.

**Chosen design:** three owner-only hub routes, one box procedure the hub calls
to grant access, one reader for a box's allowed emails, the frontend's switch to
the routes, and the CLI change.

Estimate, additions plus deletions: source and tests 1,000; authored docs 90;
generated output 0. Actual: source and tests about 1,620 (1,076 added, 541
removed), authored docs about 110. The excess is the two-process test and its
helper, the route tests, and the old Admin procedures and tests that were
removed.

**Cross-model plan review** (codex gpt-6.3-astra, 2026-12-21) changed five
things: the session cookie stays in the hub (Track 2b), account status is
returned only for the emails asked about, a member cannot take the configured
owner's email, the password-hash slot is released before the grant, and a
temporary failure gets its own page. Not taken: a second protocol for the
allowed list. The remaining gap is a one-second read cache and a failed
publication, which the box logs and the next scheduler pass repairs.

**Cross-model diff review** (same model, same day) changed four things. An open
invite's email check reads the published list past the cache, so only the failed
publication remains. The hub drops its cached copy after a grant, because the
invitee's first page asks which boxes they may open. An account removed or reset
during the grant gets no session. A failure after the invite is spent no longer
says to try the link again.

Uses of what changes: `registerAuthSurface` has two callers and one test
caller. `mintAuthInvite` and `mintAuthPasswordReset` have one source caller
each. `grantBoxAccess` has one. `admin.createInvite`,
`admin.createPasswordReset` and `admin.localAccountStatus` have one frontend
caller each. `boxConfig.allowedUserDetails` and `localPasswordStatus` have two.

## Stated preferences this plan trades against

- The request: "fail closed, no box gains read access to the credential file",
  "Keep single-process and dev-router modes working."
- Principle 8, one way to do each thing. One set of routes serves the hub and
  the standalone server; there is no unit-host branch in the account code.
- Principle 4, never silent. An unknown allowed list refuses; it does not read
  as empty.
- `docs/adding-api-endpoints.md`: tRPC is the default. The hub has no tRPC
  router, and `/auth/*` is a 404 in a hub-mode box, so these are raw routes
  beside `/auth/password`, the shipped precedent.
- `src/webapp/auth.ts` says cross-box browser isolation is a non-goal. A page
  in one box can call these routes with the owner's cookie, as it can call a
  sibling box's Admin procedures today.

## What already exists

- **The login surface.** `registerAuthSurface` (`src/webapp/routes/auth/register.ts:90`)
  is registered by the hub (`src/hub/server/core.ts:337`) and by a server that
  is not in hub mode (`src/webapp/server/app.ts:199`). Reuse.
- **A browser-to-hub account call.** Settings posts to `withBase("/auth/password")`
  (`src/frontend/src/components/settings/PasswordSection.tsx:60`). It runs in
  the hub, so password change already works on a unit host. Reuse the pattern.
- **Hub-to-box requests.** `fetchEndpoint` (`src/hub/endpoint-fetch.ts:25`)
  reaches a box over TCP or its socket; GET only today. Extend.
- **Hub-to-box identity.** A box trusts `x-bbx-authenticated-email` with a valid
  `x-bbx-hub-secret` (`src/webapp/auth.ts`, `resolveRequestIdentity`). Reuse.
- **The published allowed list.** `readHubMeta(boxRoot)?.allowedEmails`, used by
  `canAccessBox` (`src/webapp/box-access.ts`). Reuse.

## Prior art (external)

No decision depends on an external premise. No search made.

## Ontology

- **Account store**, **capability store**: existing (`local-users.ts`,
  `routes/auth/capabilities.ts`). Owned by the login process.
- **Login process**: the process that registers `registerAuthSurface`: the hub,
  or a standalone server. Never a hub-mode box.
- **Allowed emails**: existing; the box owns the list in `_config/box.json`.
- **Grant**: adding one email to a box's allowed emails. The box performs it.

No new noun.

## Tracks / scope

### Track 1: allowed emails the login process can trust

**What.** `readAllowedEmails(boxRoot): Promise<string[] | null>` in
`box-access.ts`. `null` means unknown: no hub metadata, or an unreadable config.

**Why.** `openEmailIsClaimable` (`routes/auth/invite.ts`) calls `loadBoxConfig`,
which returns `{}` when the read fails (`src/core/box/config.ts:431-434`). On a
unit host every read fails, so an open invite could claim an address that
already has Google access.

**Direction.** `canAccessBox` treats `null` as no access. `openEmailIsClaimable`
throws on `null`; the route's existing handler answers 503 and keeps the invite.

**Depends on.** `loadBoxConfigResult` separates `absent`, `invalid` and `valid`
(`src/core/box/config.ts:440-485`). Absent is a known empty list.

### Track 2: the box grants access for the hub

**What.** `admin.grantAccess({ email })`, an `ownerProcedure` that calls
`grantBoxAccess`. The hub calls it over the box's endpoint with that box's hub
secret and the owner's email. A standalone server calls `grantBoxAccess`
directly.

**Why.** Invite acceptance runs in the hub and writes the box's config
(`routes/auth/invite.ts`, `grantBoxAccess({ boxRoot, email })`). The hub user
has no write access there.

**Direction.** `AuthRoutesOptions` gains a required
`grantAccess: (box: BoxSpec, email: string) => Promise<void>`. The hub's
implementation is `src/hub/server/box-grant.ts`; it resolves the endpoint with
`ensureRunning`, so it wakes a sleeping box, and
bounds the whole exchange. Acceptance releases the global password-hash slot
before the grant, so a slow box cannot block other logins. The hub uses this path in dev too,
so tests and the dev router run what production runs.

The procedure adds no authority. An owner can already set the whole list with
`updateBoxConfig`. A gate on the hub secret alone would be wrong: the hub adds
the secret to every proxied request, so any signed-in user would pass it.

**Depends on.**

- The box sees the hub's header as the owner: `isOwner` is
  `user.email === getOwnerEmail()` (`server-box-scope.ts:329`), and a box unit
  gets `BBX_OWNER_EMAIL` through `box.env` (`child-env.ts`, `box-env-file.ts`).
  In dev a child shares the account store and reads the local owner from it.
- `mutateConfig` calls `refreshHubMeta`, so the hub sees the new list.

### Track 2b: the session cookie stays in the hub

**What.** The hub removes `bbx_session` from every request it sends to a box:
HTTP, the Google-services callback, and WebSocket upgrades.

**Why.** The hub proxied the person's cookie unchanged
(`test/hub/server.browser-pass.test.ts` expected it). A compromised box could
replay the owner's cookie at the hub and mint for any box. A hub-mode box never
reads the cookie (`src/webapp/auth.ts`, `resolveRequestIdentity`), so nothing
is lost. `takeHubAuth` in `src/hub/server/core.ts` does the removal: every
proxied path must call it to get an identity decision.

### Track 3: account routes on the login surface

**What.** `src/webapp/routes/auth/account-admin.ts`:

| Route | Body | Answer |
|---|---|---|
| `POST /auth/account-status` | `{ emails }` | `{ accounts: [{ email, role }], googleLogin }` |
| `POST /auth/invites` | `{ box, email? }` | `{ invitePath, expiresAt }` |
| `POST /auth/password-resets` | `{ box, email }` | `{ resetPath, expiresAt }` |

**Gate, the same for all three.** `resolveRequestIdentity` must return
`source: "cookie"` and the owner's email. A request that carries a box browser
pass cookie is refused, whatever else it carries: that browser acts as the
agent. POSTs require `application/json`, which a cross-origin page cannot send
without a preflight. Failures: 401 no session, 403 not the owner, 503 store
unavailable. Every answer is `Cache-Control: no-store`.

`account-status` answers only for the emails sent, so a page never receives the
fleet's account list. Adding an email asks again at that moment.

**Removed.** `admin.createInvite`, `admin.createPasswordReset`,
`admin.localAccountStatus`, and from `boxConfig`: `allowedUserDetails`,
`localPasswordStatus`, `passwordResetEligibleEmails`, `googleLoginConfigured`.
The last was always false in a hub child, because the Google login credentials
are not in the child environment.

**Frontend.** A `lib/account-admin.ts` client, queried from `useAllowedEmails`.
`allowedUserKind` in `src/shared/account-admin.ts` replaces
`describeAllowedUsers`: it names how one allowed email signs in. `AllowedEmailsSection` keeps its list when
`/auth/account-status` fails and shows the server's message.

**Depends on.** The hub's wildcard body parser leaves `request.body` undefined;
`readAuthJsonBody` handles both servers (`password-post.ts:127`).

### Track 4: `add-user` for a Google owner

**What.** `addUser` may create the store when `BBX_OWNER_EMAIL` is set.

**Does the reason for the refusal still hold?** `plan:google-owner-member-credentials`
says only that ordinary insertion "continues to require an existing owner". The
hazard is that any store file closes first-run setup (`password-post.ts`,
`isLocalAuthStoreInitialized`). With `BBX_OWNER_EMAIL` set, setup is never armed
(`setup-token.ts`, `getOwnerEmail() !== null`), so there is nothing to close.
With no owner anywhere the refusal stays.

**Direction.** Remove `allowMemberOnlyStore`; the owner check that follows it
covers both callers. A member insert refuses the configured owner's email: that
record would say `member` for the person every check treats as the owner.
`NoOwnerError` names `BBX_OWNER_EMAIL`, because an operator
shell does not load the server's env file.

**Box access.** `add-user` takes no box argument. The operator's shell runs as
the hub user, which cannot write a box's config. The command prints the second
step: add the email under Allowed users on the box's Admin page. The docs say
the same.

### Track 5: docs

Updated: [server configuration](../server/configuration.md),
[Docker install](../install/docker.md),
[developer install](../install/developer.md) and
[the hub's guide](../../src/hub/AGENTS.md).

Still to do: [the security overview](../security-overview.md) and
[the security report](../security-report.md) do not yet describe this change.
Their new text waits for the boxholder's review. The report still names
`admin.createPasswordReset` and `auth-capabilities.ts`, which this change
removed and moved.

## Could this be simpler?

Making the box ask the hub to mint needs a box-to-hub channel: a new
credential, a new listener path, and a rule for which box may mint what. A
queue of mint requests in hub metadata cannot return a token, which must not be
written to a world-readable file. The browser already talks to both processes,
so it needs neither.

Skipping Track 2 leaves an accepted account that can open no box. Skipping
Track 1 leaves an open invite able to claim a listed Google address.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The box cannot start or refuses the grant after the account is created | yes, invite route test | existing partial-account page names the email; hub logs the cause | clear |
| A box has no hub metadata when an open invite is accepted | yes, box-access test | 503 page that says to try again, invite kept, log names the box | clear |
| Admin opened from a paired phone (no browser session) | yes, route test | 401 text shown in the section; the box's list still loads | clear |
| Agent browsing with the browse key opens Admin | same gate | same | clear |
| An Admin tab loaded before the deploy reads removed fields | no | the page fails until it is reloaded; accepted, one owner, once | clear |
| Unit host with no `BBX_OWNER_EMAIL` | no | the box recognizes no owner, so Admin does not open at all; the docs state the requirement | clear |
| Corrupt account store | yes, route test | 503 text in the section; the overview tile no longer says so | clear |
| Box's git commit fails after the grant | existing | saved, box logs it | clear |

No critical gap. The phone row removes something that works on a standalone
server today. The hub cannot tell which person paired a phone (it holds token
hashes only), so it cannot verify an owner there; refusing is the strict choice.

## Agent-flow / user-flow edge cases

**Invite, unit host.**

1. The owner signs in; the hub sets `bbx_session`.
2. Admin posts `/auth/invites` with the box slug. The hub checks the owner and
   that the slug is registered, and writes its own capability store.
3. The invitee opens `/auth/invite?token=…`. The hub finds the record.
4. The invitee submits. The hub checks the email, consumes the invite, writes
   the account, and calls `admin.grantAccess` on the box.
5. The box writes `_config/box.json`, commits, and publishes hub metadata.
6. The hub sets the session and redirects to `/<slug>/`. The box allows it.

**Way out.** An unused invite expires in 15 minutes. Removing the email in Admin
removes box access; `remove-user` deletes the account.

**Reset, unit host.** Admin joins the box's list with `/auth/account-status`, so the
member shows as resettable. `/auth/password-resets` checks the member role and
the published list, then mints. Redemption already runs in the hub and reads
the published list through `canAccessBox`.

**Kiosk account from the shell.** `add-user` as the hub user with the hub's
environment writes the hub's store. The owner adds the email under Allowed
users. The kiosk signs in at `/auth/login`.

- Wrong tag / field, stale ref, two agents on one card, fabricated values:
  not applicable; no cards.
- Partial migration: ADDRESSED. Hub and boxes restart together on deploy. An
  old box behind a new hub has no `admin.grantAccess`: the partial-account page.
- Stored state that never clears: ADDRESSED. Invite files already written in box
  users' homes hold only hashes of expired invites. Nothing reads them.

## NOT in scope

- Migrating box-side invite files: every record in them expires in 15 minutes.
- A box argument for `add-user`: see Track 4.
- Phone administration of accounts: see *Failure modes*.
- `BBX_AUTH_FILE` in the child allowlist: dev children still read the local
  owner from the shared store.

## Open design questions

None.

## Knowledge audits

None: no agent-facing concept.

## What will hold this after it ships

`test/hub/server.split-homes.test.ts`: a real box process with its own `HOME`
and no `BBX_AUTH_FILE`, and a hub with a different store that reaches the box
only through its published metadata and its socket. It mints, accepts, opens the
box as the new member, and resets the password. Route tests cover the gate.

## Implementation order

1. Tracks 1 and 2.
2. Track 3 with the split-store test.
3. Track 4.
4. Track 5.

## Rollout shape

The split-store test comes first. Its first form mints with the old
`admin.createInvite` through the hub and must show the hub answering 410 on the
current code (done 2026-12-21: the box wrote the invite to its own home and the
hub answered 410); it then moves to the new route. It also asserts that the box's
home holds neither store. No data
migration. A deploy restarts the hub and the boxes, which is enough.
