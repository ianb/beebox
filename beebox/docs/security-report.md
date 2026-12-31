---
generated-by: .claude/skills/security-report/SKILL.md
generated-at-rev: c0844b44e
date: 2026-10-26
model: GPT-6 Codex
reviewed-by: Ian Bicking
---

# Security report — structured version

**Scoped amendment (2026-11-13, view and figure code), reviewed by Ian:**
Adds §7c: agent-written view and figure code runs in the page with the
person's session and can call the raw file routes directly, so a figure's
or view's write reach is the whole box's underscore areas regardless of the
helpers it is handed. Adds roll-up item 18. Scoped to that threat; not a
re-audit of other changes since `c0844b44e`.

**Scoped amendment (2026-12-31, OpenRouter first), not yet reviewed:** A box
holding both an `openrouter` key and a service's own key now sends embeddings,
audio questions, and the OpenAI HQ transcription pass through OpenRouter
(boxholder's decision). The direct Gemini Transcribe service is removed.
Updates the optional-services row (§3). Scoped to that row; not a re-audit of
other changes since `c0844b44e` or of the private security tier.

**Scoped amendment (2026-12-29, view buttons), not yet reviewed:** Adds
`POST /<slug>/api/view-trick`, through which a view's button runs a box trick
([plan](implemented-plans/app-cards-decisions.subplan.md)): its row (§1) and its limits
(§7c). Scoped to those items; not a re-audit of other changes since
`c0844b44e` or of the private security tier.

**Scoped amendment (2026-12-27, browse key), not yet reviewed:** The browse
key opens a box only when the box sets `agentBrowsing: "owner"`, and is its
signed-in owner there. Before this, behind a hub it was the owner of every box
(boxholder's decision, 2026-12-27). Updates the wall's list of credentials
(§1), the key's row (§2), and adds the hub's rule for telling a box (§4).
Scoped to those items; not a re-audit of other changes since `c0844b44e` or of
the private security tier.

**Scoped amendment (2026-12-28, Codex account data), not yet reviewed:** Adds
the row for what a box's Codex sessions can reach through the host's Codex
login: connected services (off unless the box opts in) and the account owner's
memories (off for every new or resumed chat). Scoped to that row (§3); not a re-audit of other changes
since `c0844b44e` or of the private security tier.

**Scoped amendment (2026-10-30, box browser), not yet reviewed:** Adds the
shared box browser ([plan](plans/shared-browser.md)): the person's
`/<slug>/browser/` page and its accepted third-party script (§1, §8), the
agent's exec route and the host's command socket (§1), the browser profile's
cookies (§2), and the per-box network namespace on the production server
(§5). Scoped to those rows; not a re-audit of other changes since
`c0844b44e` or of the private security tier.

**Scoped amendment (2026-11-08, box browser pass; reviewed by Ian):** Adds
the box browser pass ([plan](implemented-plans/agent-self-view.md)): a one-hour signed
cookie that lets the box browser open its own box's pages as the agent. It
updates the wall's list of admitted credentials (§1 auth architecture), the
exec route (§1: box paths, `screenshot --card`), and the person-page refusal
(§1), and adds the credential (§2), the hub's forwarding rule (§4), and its
accepted residuals (§8).
Scoped to those rows; not a re-audit of other changes since `c0844b44e` or of
the private security tier.

**Scoped amendment (2026-10-30, credential environment table; reviewed by
Ian):** Adds the long-lived Claude token row and the single credential table
behind the child-env, agent, and tooling allowlists (§2); records the Codex-run
and procedure-shell environment fixes and the open view-metadata gap (§2, §7b
channel C). Scoped to those rows; not a re-audit of other changes since
`c0844b44e` or of the private security tier. Later on 2026-10-30, also reviewed
by Ian: the view-metadata gap is fixed, and two other open gaps are recorded
(§2, §7b channel C).

**Scoped amendment (2026-10-26; reviewed by Ian):** Adds the signed-in-owner
Admin page backup setup and schedule controls, machine-local attempt record, and
host-specific runner behavior on this worktree. This amendment updates the backup
rows below; it is not a full re-audit of intervening main-branch changes.

**Scoped amendment (2026-10-26; reviewed by Ian):** Adds the opt-in
restic backup credential, local Mac command socket, egress, and operational rows for the box-backups
worktree. This reflects its implementation at `56be01944`, not a full
re-audit of unrelated changes or the private security tier.

**Scoped amendment (2026-10-15, background work on an OpenRouter default), not yet reviewed:**
Widens the third-party-models egress row in §3. On a box whose default is an
owner-added OpenRouter model, background agent work (procedures, the review
judge, chat titles and reviews, retro, triage) now runs on the box's OpenRouter
models instead of first-party Claude, so that content goes to OpenRouter too
(boxholder, 2026-10-15). No new credential or provider. Scoped to that row.

**Scoped amendment (2026-10-12, iOS quick capture), reviewed by Ian:** Adds the owner-scoped
multipart capture endpoint, receipt/recovery procedures, retained media and
native shared-container storage, and their use of existing transcription and
routing providers. This draft reflects the siri-app-intents implementation;
the full-inventory baseline remains `c8428cca5`; the provenance header identifies
the current code for this scoped amendment. It does not re-audit
unrelated changes, the surface map, or the private security tier.

**Scoped amendment (2026-10-06, Codex telemetry), reviewed by Ian:** The
telemetry row now covers Codex. Codex analytics follow a per-box
`codexTelemetry` setting, default off (the boxholder's call, 2026-10-06),
and every Codex invocation skips Codex's update check and feedback upload
(`src/services/codex-sdk-session/core.ts`, `src/services/codex-binary.ts`). Scoped to that row.

**Scoped amendment (2026-10-06, third-party engine privacy), reviewed by Ian:**
Adds the egress row for chat and agent turns on third-party models through
the claude engine (owner-added OpenRouter models, GLM through Z.ai). Narrows
the OpenRouter row to the optional services. Corrects the telemetry row: the
Claude Code subprocess sends its own usage metrics, and the earlier
"verified absent" covered only Bee Box's code. Runs on third-party models now
set `DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING`, and
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` (`src/core/provider-env/core.ts`).
Runs on Claude models follow a new per-box setting, `claudeCodeTelemetry`
(default on; the boxholder's call, 2026-10-06).
This is a scoped update. It does not re-audit unrelated changes, the surface
map, or the private security tier; the full-inventory anchor is unchanged.

**Scoped amendment (2026-10-06), reviewed by Ian:** Quick chat only,
against the box-screen workstream (`worktree-quick-chat-design`, through
`cd5dbf9ca`). `quickChat.prepare` and `quickChat.receipt` are removed.
`quickChat.submit`, `choose`, `discard`, and `home` replace them, and the
paired iOS app now calls them with its device token. `submit` stores the
thought, asks Jev, and posts only when the judged place reaches the
provisional 0.9 floor; otherwise the thought waits for the person. The server
now performs delivery through the send route's shared sender. The Jev egress
path and its controls are unchanged. This is a scoped update. It does not
re-audit unrelated changes, the surface map, or the private security tier;
the full-inventory anchor is unchanged.

**Scoped amendment (2026-10-05; DRAFT — unreviewed):** Adds the explicit
owner-only credential reveal procedures. This amendment does not re-audit the
rest of the inventory.

**Scoped amendment (2026-10-02; reviewed by Ian Bicking):** Reflects the removal of
the legacy publication flow (`bec8749e3`, `6b8968965`) and the static-Markdown
render step. Gone: `bbx pub draft/go/ls/revoke/setup`, `_publish/<pub-id>/`
drafts, the Wrangler/Access/token services, the `publish/<box>` R2 secret and
ingestion bucket, submissions, tombstone revoke, the `/__version`, `/__submit`
and `/p|s|a/<key>` legacy Worker routes, and the Worker access log. The Worker
now serves only shared-host or pinned-site (managed) mode and answers 500 "not
configured" with neither binding set. Static publications render `.md` to
`.html` at prepare time; the leak scan covers the rendered output. Earlier
amendments below that mention legacy Workers, `bbx pub go`, or submissions
describe removed surface. Scoped to publishing; the private tier and unrelated
changes were not re-audited, and the full-inventory anchor is unchanged.

**Scoped amendment (2026-09-24; DRAFT — unreviewed):** Adds the managed
static-site publishing credential, server/member procedure boundary, project
build egress and privileges, and isolated Worker serving controls. The full
inventory anchor remains `67f4d34ea59c91840d6444b907dc31ed937f8e21`; this
scoped amendment covers changes through `aa084d01ebdee12e2e88d210c2c5a5c85b7cc294`
plus the uncommitted publish-pages worktree. This is a targeted update, not a full inventory of the many
unrelated changes since the prior anchor or of the private security tier.
Review the current diff before treating it as complete.

**Scoped amendment (2026-09-25; DRAFT — unreviewed):** Adds the custom-host
mutation and Cloudflare DNS/routing side effect. The full inventory anchor
remains `67f4d34ea59c91840d6444b907dc31ed937f8e21`; the previous publishing
amendment remains in effect, and this one covers through `0136dfb34` plus the
current uncommitted worktree. It records authenticated-owner authorization,
the server-derived publication binding, reservation and candidate update
before the remote attach, exact provider read-back, and the fail-closed
pending state. DNS/certificate work can begin while serving remains disabled;
HTTPS readiness and the added permissions are not live-verified. Bee Box only
checks existing Worker Custom Domain assignments, not DNS records or Workers
Routes; pre-existing routing/traffic effects remain a risk. A hostname
reservation is permanent in Bee Box v1, including after a manual Cloudflare
detach. This is targeted, not a full inventory of unrelated changes or the
private security tier. Review the current diff before treating it as complete.

**Scoped amendment (2026-10-06; DRAFT — unreviewed):** Reflects the
publication-card change on the `publication-home` branch (base `d8ae1cd1a`).
The publication request (connection, tier, slug, emails, title, pubId) moved
from `src/publications/<name>/publication.json` to the frontmatter of a
`_content/**/<Name>.publication.card`. It stays agent-editable desired config;
approval, served audience, hostname, and status stay server-owned.
`publications.ensureCard` (wrote and committed a pointer card) and the
Publications page are removed, and `prepare` writes no card or config into the
box. `publications.releaseFile` replaces the member-only `previewFile` and is
open to the box agent by boxholder decision (2026-10-06: agent read access to
published files is a debugging tool). Changed rows: §1 `publications.list,
prepare`, `releaseFile`, `approve/enable/disable/revoke`; §6a intro and the
new "Publication card input" row. Migration `publication-cards-2026-10`
rewrites box files only and touches no binding, R2 object, or credential; the
new `git check-ignore --stdin -z` helper is a local subprocess with no shell
and adds no surface. `generated-at-rev` is not advanced: the 232 `main`
commits between it and this branch's base were not reconciled in this pass.
The private security tier holds no publishing item. The overview's Publishing
paragraph now names the card and the agent's read-back of published files.

**Scoped amendment (2026-09-26; DRAFT — unreviewed):** Replaces per-publication
hostname setup with one owner-configured shared Worker and hostname per box.
New managed sites enroll their approved public slug or secret PubId path by a
route marker; legacy per-publication Workers and URLs remain readable, while
the setup UI/RPC is removed. The boxholder explicitly accepts that pages in a
box share browser origin, storage, and same-origin script access. CORS and
iframes are not isolation controls, and the pages are treated as mutually
trusted. Account-restricted tiers remain disabled pending a separate design.
This scoped update reflects the current publishing worktree, not unrelated
security surfaces or a full private-tier review.

**Scoped amendment (2026-09-21), reviewed by Ian:** Quick chat only, against
`34eaa95fc3f9a48d29f4e2d32c6e8aab3e3de04b`. The unchanged `generated-at-rev` remains the
previous full-inventory anchor. Unrelated historical changes, the private
security tier, and the complete surface map were not re-audited.

**Scoped amendment (2026-09-28), reviewed by Ian:** Adds opt-in admitted-document
triage and replay against `5844a1024`. The OpenRouter → TypeSafe row below now
covers prepared document and attachment text plus compiled intake and landmark
rules; preparation may invoke the existing scan-vision and Docling services.
Unclear cases may invoke the full box agent, whose ordinary privileges and
persistent prompts/transcripts apply. Applied receipts retain prepared text and
effective rules in box Git history. This pipeline applies only to admitted
material; Gmail pre-materialization filtering and quick capture are not included.
This is a scoped update, not a re-audit of unrelated security changes or the
private security tier; the full-inventory anchor remains unchanged.

The exhaustive accounting behind [security-overview.md](security-overview.md). An agent
is the primary consumer; updates are adjudicated against
`generated-at-rev` per the rubric in
[`.claude/skills/security-report/SKILL.md`](https://github.com/ianb/beebox/blob/main/.claude/skills/security-report/SKILL.md)
(repo root).

**Scoped amendment (2026-09-17):** Added box package installs (§5 row, §8
item 13, and the §4 blast-radius clause) for `worktree-box-host-packages`,
fixed the §5 process-model user, and recorded the `files.kind`
transport-auth and cross-box tests. Targeted, not a full refresh; the
`generated-at-rev` anchor is unchanged. Ian reviewed this amendment and the
2026-09-09/09-14/09-16 amendments below on 2026-09-17.

**Scoped amendment (2026-09-14):** This draft adds migration-maintenance
accounting against `23e37c44c6438f9f5832baa1fd2437144b5b89a8` plus the
migration-reliability worktree changes. It does not refresh unrelated inventory
or the private security tier; the full-inventory revision remains unchanged.
The overview is unchanged: existing authentication and agent permissions remain
the boundaries, and maintenance does not provide additional process containment.

**Scoped amendment (2026-09-09):** Added only the `files.kind` accounting below,
against `35a480fd64e738fe4457608d5745362a89d1f381` plus its uncommitted
interface-as-cards changes. This is a targeted addition, not a full report
refresh. The existing `generated-at-rev` remains the full-inventory anchor;
other changes since that anchor and the private security tier were not reviewed
in this pass. The broader report was reviewed by Ian on 2026-09-03; this
amendment is unreviewed. The readable overview is unchanged because the new
query uses the existing authenticated file-read boundary.

Item vocabulary:

- **State**: `ok` (as intended) / `mitigated` (real risk, named control) /
  `accepted` (known weakness, deliberate decision, rationale linked) /
  `gap` (known weakness, tracking issue linked, no acceptance decision).
- **Severity**: `low` / `medium` / `high` — what an attacker gains.
- **Reachability**: `public` (anyone reaching the port) / `authed` (needs
  a logged-in identity) / `owner` / `local` (needs the host machine) /
  `unreachable` (requires conditions absent on the blessed deploy path).

## 1. Endpoints, auth, abilities

### Auth architecture

One global wall: `addBoxAuthHook` (`src/webapp/server-box-scope.ts:66-144`),
a Fastify `preHandler` installed on every box's `/<slug>` scope
(`registerBoxRoutes`, `server-box-scope.ts:161-163`). It is active in every
real deployment — the only way to construct an unauthenticated server is
the in-process, test-only `openAccess` option, which no CLI flag, env var,
or config field exposes. The wall also gates the tRPC **WebSocket
upgrade**: `useWSS` registers the WS endpoint as an ordinary Fastify route
(`{websocket: true}`), so the upgrade request runs the same preHandler as
any HTTP request; `createContext` then re-derives identity independently
(defense in depth, never trusting the hook's verdict).

A request passes the wall by exactly one of: CORS preflight; a static
asset extension on a non-API URL; the diagnostic bearer bypass
(`BBX_DIAG_API_KEY`, GET-only, whitelisted to `health.check` +
`debugLog.get`, exact-match against the full tRPC batch —
`auth.ts:68-119`); the mobile pairing-redeem carve-out; the per-box agent
loopback token; the box browser pass (`bbx_browser_pass`, §2), which acts as
the agent and wins over any person credential on the same request; the
machine-wide `BBX_BROWSE_API_KEY`, only in a box that sets
`agentBrowsing: "owner"`; mobile device
auth (bearer or `bbx_mobile` cookie); or session identity + `canAccessBox`
(`box-access.ts:21-35` — **fail-closed**: an empty/missing `allowedEmails`
list means owner-only). A corrupt credential store answers **503**, never
"no session" (`server-box-scope.ts:112-114`) — a store outage cannot fail
open for gen-revoked sessions.

So "unauthenticated" below never means "reachable by anyone on the
internet" unless explicitly listed under *intentionally public*. In hub
mode a box process never verifies cookies at all — identity arrives only
via `BBX_HUB_SECRET`-gated headers the hub injects after stripping any
client-supplied `x-bbx-*` headers (`auth.ts:373-449`,
`hub-server.ts:249-294`).

tRPC procedure tiers (`src/webapp/trpc/procedures.ts`): `ownerProcedure`
narrows to the owner; `authedProcedure` checks `ctx.authed`;
`publicProcedure` is plain `t.procedure` with **no auth middleware of
its own** — it is safe only because the transport wall already ran, a
transport-level guarantee, not a procedure-tier one. In practice the
two non-owner tiers admit the same population (member or machine
credential); the distinction only matters on multi-member boxes — see
the member-tier gap below.

### Intentionally public (no credential of any kind)

| Route | Justification | State | Sev | Reach |
|---|---|---|---|---|
| `GET /api/build-info` (`server-root.ts:209`) | Pre-auth "what's running here" probe; build hash + open-mode flag only | ok | low | public |
| Hub static bundle (`/assets/*`, `/icons/*`, `/earcons/*`, `manifest.webmanifest`, `sw.js`) | The SPA must load before the user can log in; no box data | ok | low | public |

### Own-credential routes (outside the session wall)

| Route | Auth | State | Sev | Reach | Notes |
|---|---|---|---|---|---|
| `/auth/login`, `/auth/methods`, `/auth/me`, `/auth/logout` (`src/webapp/routes/auth/register.ts:144-228`) | Login is the credential; throttled scrypt verify (per-IP + per-account backoff, global scrypt cap) | ok | — | public | Necessarily pre-auth |
| `/auth/setup` (`setup-token.ts`) | One-time in-memory token, 15-min TTL, printed to server console only | accepted | high | public | The setup-token window: a zero-user box with an exposed port is claimable until the owner account exists. Accepted with the TTL + self-disabling route as mitigation; provision promptly (`bbx auth create-user`). |
| `/auth/invite` (`auth-invite.ts:224,247`) | 32-byte single-use invite capability, 15-min TTL, hash-at-rest, throttled | ok | — | public | See invite items in §2 and the open-invite accepted risk in §8 |
| `/auth/reset-password` (`auth-password-reset.ts`) | 32-byte single-use password-reset capability (same store as invites), 15-min TTL, hash-at-rest, its own throttle isolated from login/invite throttles, re-checks the member is still eligible (role + `allowedEmails`) at both inspect and consume time | ok | — | public | Operator-minted per member from Allowed Users (`admin.createPasswordReset`, ownerProcedure); success bumps `gen`, revoking the member's other sessions. See §6b account lifecycle and §2 credentials |
| `/auth/password` (`auth-password-change.ts`) | Session + current-password re-verify; bumps `gen` | ok | — | authed | |
| `/auth/google`, `/auth/callback` (`auth-google.ts:46,62`) | Google-issued code/state; `email_verified` required; registered only when `GOOGLE_OAUTH_CLIENT_ID` set | ok | — | public | |
| `/auth/google-services/callback` (`routes/admin.ts:27`) | Single-use OAuth `state` nonce + owner binding (403 on mismatch) | mitigated | med | public | Nonce closes the historical token-fixation hole (`google-oauth-state.ts`) |
| `POST /api/scan/check`, `PUT /api/scan/files/:sha256` (`scan-upload.ts:292-294`, `scan-auth.ts`) | Scan-token bearer (any member may mint one; valid only while its creator can still open the box) or full owner identity; per-key rate limit; 503 if box not annex-converted | ok | — | public | Uploads land in quarantine: hash-verified, format/malware-validated before promotion |
| `POST /api/pairing/redeem` (`routes/pairing.ts:20`) | One-time pairing ticket (10-min TTL, in-memory) | ok | — | public | The carve-out that bootstraps mobile auth |
| Hub `GET /healthz`, `GET /healthz/canary` | `BBX_DIAG_API_KEY` bearer (503 unconfigured / 401 wrong) | ok | — | public | Canary actively cold-starts the named box; was open pre-2026-07 (leaked slugs/PIDs/ports), now key-gated |

### In-wall surface (session/member level unless noted)

Everything under `/<slug>/api/...` and the tRPC tree rides the wall.
Notable abilities, and the items that are more than routine:

| Surface | Abilities | State | Sev | Reach | Notes |
|---|---|---|---|---|---|
| `api-files.ts`, `api-files-write.ts`, `api-browse.ts`, `api-image.ts`, `history.ts` | Read/write/delete/commit raw box files; read any historical git blob | ok | — | authed | Path containment via `ref-path.ts` + route guards |
| tRPC `files.kind` (`src/webapp/trpc/routers/files/router.ts:72`) | Classify a box path as file, directory, or missing; no file contents or writes | ok | low | authed | `publicProcedure` relies on the existing transport wall (`server-box-scope.ts:68,172`), not procedure-local auth. `file-kind.ts:9-17` uses `resolveBoxNamespacePathOnDisk` in read mode before `stat`; the shared guard checks namespace containment and symlink targets. Empty/root path returns directory without disk access. `test/webapp/trpc/routers/files/kind.test.ts` covers classification, lexical traversal, and a symlink into package internals; `test/webapp/auth.required.test.ts` covers the transport wall (401 without a credential, 200 with one), and `test/scenarios/cross-box-probe.test.ts` covers a sibling box's path (`BAD_REQUEST`). |
| `POST /api/quick-captures/:captureId`; tRPC `quickCapture.capabilities` / `list` / `detail` / `retry` / `choose` / `delete` (`src/webapp/routes/quick-capture/register.ts`, `src/webapp/trpc/routers/quick-capture.ts`) | Accept one complete text/material capture, read caller receipts, retry processing, choose an offered destination, or delete a source | mitigated | medium | authed | Same capture owner resolution as existing uploads; older ownerless mobile tokens are refused outside open mode. UUID, strict declaration, bounded multipart parts/bytes, declared digest and owner-scoped replay protect acceptance. Choices come from stored offers. Deletion tombstones under the same capture lock before removing source bytes; chat messages already sent and Git history remain. |
| tRPC `quickChat.submit` / `choose` / `discard` / `home` (`src/webapp/trpc/routers/quick-chat.ts`) | Store a thought, route it with Jev, and post it to a chat as the caller; post to a destination the stored record offered; end an unsent thought; list open thoughts, recent chats, and `nav.card` shortcuts | mitigated | medium | authed | `authedProcedure`; a paired device's token passes (`mobileOk`), as for `share.*`. `submit` sends context to Jev (§3) and can incur provider spend. Delivery uses the send route's sender and message-id claim, so a thought posts once per id; `choose` accepts only a candidate id stored in the record. Record ids must be UUIDs. |
| tRPC `share.destinations` / `share.saveTextual` | Write a new card (inbox or a landmark dir) from shared URL/text content; used by the iOS share extension | ok | — | authed | Card-schema-validated before write, `withCardLock`-serialized, `share-id`-deduped against replay; same auth tier as the file-write surface above |
| `ALL /<slug>/browser/*`, its WebSocket stream (`src/webapp/routes/browser/proxy/route.ts:141`, gate in `proxy/person-gate.ts`) | Drive the box browser through agent-browser's dashboard: navigate, type, read pages, and read the profile's cookies in its Storage pane | accepted | high | authed | Person only: the agent bearer, the box browser pass and the browse key get 403 (`person-gate.ts:checkPerson`), then a box-access check; this gate runs on every request below `/browser`, assets and the upgrade included, because the box auth hook lets asset paths through. A request naming an `Origin` must be same-origin (`isSameOrigin`); a WebSocket handshake without fetch metadata relies on the `SameSite=Lax` session cookie. The upstream hop carries no cookie, `Authorization` or hub header (`route.ts:45-50`). **Accepted:** the dashboard is third-party JavaScript served on the box origin, so its script holds the person's beebox authority (`connect-src 'self'`); a dashboard bug that renders page content as HTML would reach the box. Mitigations: React escaping, an exact pinned version reviewed at each bump, a CSP that keeps script to the dashboard's own files (`proxy/response.ts:18`). Boxholder decision 2026-10-30 ([plan, Failure modes](plans/shared-browser.md#failure-modes)); revisit with a separate host name if boxes get members other than the boxholder |
| `POST /<slug>/api/view-trick` (`src/webapp/routes/view-trick/route.ts`, checks in `gate.ts`) | Run a box trick, which is code the box's agent wrote, with one JSON argument, and read its JSON output | mitigated | medium | authed | For the box's own pages only. Every request must carry the browser's `Sec-Fetch-Site: same-origin`, a `cors` or `same-origin` mode and an `empty` destination; a missing header is a refusal, so another website, a form post, a link and a plain HTTP client get 403. Any `Authorization` header is refused. The route then asks who the caller is itself: a session with box access, a paired phone's cookie, the browse key on a box that opted in, or the box browser pass; open access is refused. The trick must name the view in a literal `views` export, the view must draw the card's type, and real paths must stay in the box. No shell, 64 KB in, 1 MB out, 30 seconds, one run at a time for each trick. Declared secrets and the agent token are removed from the output, and standard error stays in the server log. Each run is a line in `.beebox/view-tricks.jsonl`. Limits: §7c |
| `POST /<slug>/api/browser/exec` (`src/webapp/routes/browser/exec-route.ts:43`) and the host's command socket (`src/core/browser/host-process/command-server.ts`) | The agent's `bbx browser`: run one agent-browser command in the box browser | mitigated | medium | authed (agent) | Agent bearer only; a session cookie gets 403. Arguments are checked before they reach the host (`src/core/browser/exec-args.ts`): `REFUSED_FLAGS` (profile, CDP, executable, config and similar) and `REFUSED_SUBCOMMANDS` (`connect`, `batch`, `dashboard`, `install`, `upgrade`, `plugin`, `mcp`) give 400, so the agent stays on the box profile and inside the namespace. The engine passes the arguments to the browser host's command socket (0600 in a 0700 directory, `command-server.ts:180`), and the host runs the pinned CLI with an environment built from nothing; the agent's own environment carries no `AGENT_BROWSER_*` value. Before each command the engine installs the box browser pass (§2) through the same socket (`src/core/browser/agent-command/pass-install.ts`); the agent never handles it. An address starting with one `/` on `open`/`goto`/`navigate`/`tab new` is rewritten to this box's page under the operator's app URL (`agent-command/box-path.ts`); `//host` is refused. `screenshot --card` runs a fixed measuring script and an element capture on a box card page only (`src/core/browser/card-shot/`) |
| `POST /api/chat/*`, `transcribe-ws` | Drive chat, transcribe (consumes box's provider keys) | ok | — | authed | `mock: true` TTS is rejected unless explicit development surfaces are enabled; it cannot silently fall through to a paid provider call |
| `POST /api/chat/screenshot/request` (`chat-screenshot-routes.ts:208`) | Pull on-screen state from a connected browser | mitigated | med | authed | Extra gate: requires the agent bearer specifically; a plain session 403s |
| `ANY /api/adapters/:adapter/*` (`api-adapters.ts:63`) | Proxy to Replicate/Mistral/Anthropic/OpenAI, injecting the box's stored key server-side | ok | — | authed | Key never reaches the client |
| `GET /api/task-output` | Reads this box's own background-task output files (`isTaskOutputPathForBox`, `transcript-paths.ts:116`; re-checked after `realpath`) | ok | — | authed | Was host-tmp-wide until 2026-09-03 — a cross-box read on multi-box servers, tracked privately while unpatched; now fixed and disclosed in §7b |
| `GET /api/proxy-image` | Server-side fetch of arbitrary public image URLs | gap | low | authed | SSRF-guarded (see §4). A possible auth-scope mismatch is under verification and **tracked privately** until confirmed harmless or fixed |
| tRPC `admin.*` except encrypted backup procedures, `pairing.*`, `scanTokens.*` | Connector setup, device pairing, credential minting | ok | — | owner | `ownerProcedure` for this group; encrypted backup procedures use the stricter gate below. |
| tRPC `admin.encryptedBackupStatus`, `configureEncryptedBackup`, `updateEncryptedBackupSchedule` (`src/webapp/trpc/routers/admin/backup.ts`) | Read local backup status; create a protected recovery-password file and initialize a repository; turn scheduled runs on or off | mitigated | high | owner | `authenticatedOwnerProcedure` requires a signed-in owner even on open-access boxes. Setup is first-time only, rejects URL-embedded credentials, bounds and validates the password, and returns no password bytes. Status masks repository URL userinfo and does no remote read. The Daily switch confirms the server timer through read-only `systemctl show`, or a local serving-process runner, before saving; the server timer is installed with the box unit and the CLI requires a separate server opt-in flag. The Mac loop belongs to the app process; its liveness is inferred from the VM install kind. |
| tRPC `cloudflarePublishConnections.*` | Save/verify/revoke host Cloudflare API credentials and grant/revoke a named connection for a box | mitigated | high | owner | Credentials are saved server-side; box agents never receive them. A grant scopes server-mediated publication operations, not arbitrary same-user code. |
| tRPC `secrets.revealValue`, `cloudflarePublishConnections.revealToken` (`src/webapp/trpc/routers/secrets.ts`, `cloudflare-publish-connections.ts`) | Return one stored credential after explicit Admin Show | mitigated | high | owner | `authenticatedOwnerProcedure`; UI refuses when `navigator.webdriver` is true; successful reveal is fail-closed on the `owner-read` audit event. Values are transiently held in the owner browser response/DOM and cleared on Hide, timeout, blur, page hide, secret-row collapse, or component unmount/navigation. |
| tRPC `publications.list`, `publications.prepare` (`routers/publications.ts:58`, `:64`) | Read managed publication status; prepare/refresh the publication defined by one box card | mitigated | med | authed (user or agent) | `publicationReadProcedure` (`routers/publications.ts:30-35`) admits a signed-in member or the box agent. `prepare` takes only a box-relative `<Name>.publication.card` path under `_content/`, resolved through `parseRef`/`resolveRefPath` (`publish/prepare/card-source.ts:47-61`). The card is agent-editable desired config and grants no authority: the server derives the box, pubId binding, Worker, bucket, and connection grant. Prepare writes and commits nothing into the box. Same-approved-scope refresh may publish immediately; scope changes become candidates. |
| tRPC `publications.releaseFile` (`routers/publications.ts:96-102`; `publish/managed-publication-queries.ts:147-182`) | Read one file of the active release or pending candidate (card review UI, `bbx pub files`/`cat`) | mitigated | low | authed (user or agent) | Read-only; agent access approved by the boxholder 2026-10-06 as a debugging tool. Path syntax is validated (`:155`), the binding lookup is scoped to this box (`:158`), any release other than the manifest's active release or the binding-matched candidate is refused (`:163-169`), and the path must be in that release's inventory (`:171-172`). Only text files under the size limit return bytes, checked against the inventory length and sha256 (`:175-180`); binaries return metadata only. No write, approve, enable, or disable power (test `test/publications/managed-publications.test.ts`). |
| tRPC `publications.configureSharedHost` (`routers/publications.ts`) | Configure one hostname and selected publishing connection for this box | mitigated | high | owner | Requires `authenticatedOwnerProcedure`; mapping is machine-owned and immutable. The server verifies the box grant, creates or reuses this box+connection bucket, deploys the shared Worker with `workers.dev` and previews disabled, attaches the hostname, and marks it attached only after exact provider read-back. A pending mapping blocks preparation and can be retried from Admin. An owner can repeat setup to redeploy a changed Worker bundle; an attached hostname is read back rather than reattached, and pinned-site Workers are not touched. DNS/certificate changes begin during initial setup before any site is enabled; there is no automatic detach, move, or reassignment. HTTPS and minimum provider permissions remain unverified. |
| tRPC `publications.approve`, `enable`, `disable`, `revoke` (`routers/publications.ts:86`, `:104`, `:113`, `:122`) | Mutate publication serving authority from the publication card (or, for publications without a card, Disable from the owner-only Admin list) | mitigated | high | member | `publicationHumanProcedure` (`routers/publications.ts:38-43`) requires a signed-in member who can access this box; agent and open contexts get FORBIDDEN (`test/publications/managed-publications.test.ts`). Global Cloudflare administration is not required. The Admin list (`frontend/.../CloudflarePublishConnectionsSection/OrphanPublications.tsx:75`) is owner-only but its Disable button calls the same member-gated `publications.disable`. Agent config and CLI cannot approve audience or destination. |
| tRPC `scheduler.trigger`, `drive.updateConfig`, `calendar.updateConfig` | Run scheduled script cards; rewrite sync config | gap | med | authed | Member-level code execution and config writes; moot single-operator (fail-closed owner-only), bites on multi-member boxes — [member-level-writing-procedures](../../issues/code-quality/2026-08-07-member-level-writing-procedures.md) |
| tRPC `transcription.deepgramTempKey` / `openaiRealtimeKey` | Mint short-TTL (≤20 min) scoped third-party keys for browser-direct streaming | mitigated | low | authed | Long-lived provider keys never leave the server |
| tRPC `clerk.*` (Chrome extension) | Page capture/commentary, tab arrangement | ok | — | authed | Rides the session cookie + per-origin CORS reflection for `chrome-extension://`; no separate extension credential |
| Hub catch-all proxy + WS proxy (`hub-server.ts`) | Routes `/<slug>/...` to children with injected identity | ok | — | public→authed | WS reconnects never cold-start an idle box (anti-resurrection-storm). A per-box credential — mobile token, scan token on a scan path, or the box's agent token over HTTP (`core/agent/token.ts`) — is verified against that box only and proxied with no identity headers; the child verifies it again |
| WS-auth end-to-end test coverage | — | gap | low | — | The `gen`/identity resolver is unit-tested but no test drives a real socket-level subscription upgrade — [no-socket-level-ws-auth-test](../../issues/code-quality/2026-08-07-no-socket-level-ws-auth-test.md) |

pub-worker (Cloudflare Worker, GET/HEAD only, no box credentials): the entry
point picks shared-host or pinned-site mode from its bindings and otherwise
returns 500 "not configured" without reading R2 (`pub-worker/src/worker.ts`,
`route`). It has no writable routes and no public status endpoint. Details in §6a.

## 2. Credentials

| Credential | Lives at | Gates (blast radius) | Scope | Lifetime / revocation | State |
|---|---|---|---|---|---|
| Local password store — `~/.bbx-auth.json` (`local-users.ts:87`) | 0600 self-healing (`:124-127`), symlink-rejected, scrypt N=2^17, atomic writes | Account takeover for stored users | **Machine-global** (all local boxes) | Permanent; password change bumps `gen`, revoking live sessions | ok |
| Session secret — `~/.bbx-session-secret` / `BBX_SESSION_SECRET` (`auth.ts:30-59`) | 0600; env preferred | **Forge any user's session** (symmetric HMAC) | Machine/hub only — **not inherited via env** by box children or agent subprocesses; the 0600 file remains readable by any same-OS-user process (`script-env-allowlist.ts` concedes this) | Cookie TTL 30 days; revocation via `gen` bump only | ok — env-level control, see the allowlist note below |
| Invite & password-reset capabilities — `~/.bbx-auth.json.invites.json` (`auth-capabilities.ts`, one shared store since `68c5e537`; the file keeps its legacy name, on-disk `version: 2`, auto-upgrades from `version: 1` on first write) | SHA-256 hash at rest, 0600, atomic + locked | Invite: create one member account on one box. Reset: replace one existing member's password on one box | Per-box | 15-min TTL, single-use, 100-live cap shared across both kinds | ok |
| Box browser profile — cookies and site storage of every site the person or agent signs into (`src/core/browser/paths.ts:75`, `<state dir>/browser/<slug>-<key>/profile`; on the server under `/var/lib/beebox/<slug>/.local/share/beebox/`) | Directories 0700 (`host-process/run.ts:55`); Chrome's Linux store with no keyring, so cookies are **unencrypted** in effect | Every site session in the profile: whoever reads the directory signs in as the person on those sites | Per box (per box user on the server; on a shared-user dev machine, readable by sibling boxes as in §7b channel B) | Until the person signs out of the site or the directory is deleted; outside the box's git repository and not in the restic backup (`src/core/box-backup/run/inventory.ts`), so a restore does not bring sessions back | mitigated — the person page and exec route keep agents off the Storage pane (§1); the agent can still act as the person on signed-in sites through `bbx browser`, which is the feature |
| Box browser pass — cookie `bbx_browser_pass` in the box browser's profile (`src/core/browser/pass.ts`, installed by `agent-command/pass-install.ts`) | HMAC-signed `{ exp }`, keyed by an HKDF subkey (`beebox box browser pass v1`) of the box's mobile-cookie key: the per-box 0600 secret file, or on a unit host the key derived from the box's hub secret, so the hub verifies it without reading the box. Set `HttpOnly`, `SameSite=Strict`, `Secure` on https, path = the app base (`/` in production) | The agent's authority on this box's pages and APIs (actor `agent`, `user: null`, no owner flags), the same as the agent bearer: no Settings, pairing, Secrets reveal or Admin, and refused by every route that requires the bearer header (browser exec, secrets resolve, chat UI and screenshot routes) and by the person's `/browser/` page. Counted only on a request with `Sec-Fetch-Site: same-origin` or `none`, or an unlabelled WebSocket whose `Origin` is the app's (`passSiteOk`), so a same-site or cross-site page cannot use it | Per box | One hour; the engine refreshes it when under 30 minutes are left. Rotates with the mobile secret file, or with the hub secret at reboot on a unit host. The app URL comes from operator environment only (`BBX_PUBLIC_URL`/`PUBLIC_URL`, or `BBX_DEV_APP_URL` from the dev router), never from the agent-editable `_config/box.json`; plain http only on loopback | mitigated — accepted residuals (§8): a WebSocket opened with a pass outlives it, until Chrome exits 30 minutes after the last browser command (`AGENT_BROWSER_IDLE_TIMEOUT_MS`, `host-process/agent-browser.ts`), the tab leaves the page, or the engine stops; while open it also keeps the box from idling out. The agent, which can read the profile, holds the never-expiring bearer anyway. The value can appear in the dashboard's activity feed, which only the person opens. In dev, cookies are not port-scoped, so the pass also reaches other servers on `localhost` under the worktree path if the agent opens them |
| Setup token (`setup-token.ts`) | Memory only; printed once to console | Claim a zero-user box | Per-process | 15-min TTL, self-disabling | accepted (§8) |
| `BBX_HUB_SECRET` (`supervisor.ts:106,429`) | Env only, minted per hub boot | Impersonate any user to hub-fronted boxes | Hub + direct children; never allowlisted into box subprocesses (`script-env-allowlist.ts`) | Hub process lifetime | ok |
| `BBX_DIAG_API_KEY` | Server `.env` (0600, written by `deploy/hetzner/provision.sh`) | Read-only: fleet health + debug log (exact-match whitelist, `auth.ts:90-98`) | Fleet-wide | Operator-set, no rotation | ok |
| `BBX_BROWSE_API_KEY` (`browse-key.ts`) | Env only; fail-closed when unset | **The owner of every box that sets `agentBrowsing: "owner"` in `_config/box.json`** (test boxes built for agent-driven browsing), plus the dev router's worktree assets and its read-only dev surfaces — `GET`/`HEAD` on `/<w>/dev/…` and `/workstreams/…`, the `dev-read` class in `workstreams-app/src/router/server/auth.ts`. In such a box it resolves to the owner's identity (`webapp/box-identity.ts`): `ownerProcedure`, capture, chat attribution, and `authenticatedOwnerProcedure` only on an isolated secret store (`secretsStoreIsIsolated`), never on the machine's shared one. In every other box it opens nothing, as with no credential. Refused everywhere: password change, sign-out, account administration, completing a Google grant, the person's `/browser/` page. NOT the control surfaces: `/`, `/__router/*`, and every mutating `/workstreams/*` verb stay owner-session-only | Machine | No expiry | mitigated — dev-only by design, absent on deploys; a unit host's hub refuses it even if set (`browseKeyOwner`); module warns against public use |
| Agent loopback token — `.beebox/agent-token` (`agent/token.ts:26-48`) | 0600, gitignored; injected as `BBX_AGENT_TOKEN` into box subprocesses | Call back into its **own** box only | Per-box | Permanent, no rotation | ok — trust boundary is explicit: the agents are the box |
| Declared trick secrets — `secrets.json` plus `bbx trick` child environment (`cli/lib/trick-secrets.ts`, `cli/commands/trick.ts`) | Value remains in the machine secret store; the runner resolves it at launch and injects it only into the selected trick child under its declared env name | Spend/abuse the granted provider account | Per-box grant; one selected trick invocation | Re-resolved each run; revoke by changing the box grant or rotating the store entry | mitigated — the runner never puts the value in argv, files, logs, or the parent environment; a trick can still print its own environment because it runs with the box agent's permissions |
| Mobile device tokens — `.beebox/mobile-devices.secret.json` (`pairing.ts`, `token-store.ts`) | SHA-256 hash at rest, 0600, locked atomic RMW | Full member-level box access per device | Per-box, per-device | **No expiry**; explicit revoke propagates ≤1h via the `bbx_mobile` cookie TTL; refused at once, bearer and cookie, when its pairer can no longer open the box | gap — [mobile-device-token-no-expiry](../../issues/code-quality/2026-07-19-mobile-device-token-no-expiry.md). On-device (iOS) storage moved from plaintext JSON to Keychain (`AfterFirstUnlockThisDeviceOnly`, shared app-group access group for the main app + the new share extension) in `571bb83f` — [ios-token-plaintext-not-keychain](../../issues/closed/bugs/2026-07-17-ios-token-plaintext-not-keychain.md), now closed |
| Mobile session secret — `.beebox/mobile-session.secret` (`mobile-session.ts`) | 0600; 1-hour signed cookie | Rides WS upgrades without exposing the device token | Per-box | 1h TTL, renewed per response | ok |
| Scan-uploader tokens — `.beebox/scan-tokens.secret.json` (`scan/tokens.ts`) | Same TokenStore guarantees; deliberately a separate store from mobile | Scan-ingestion only | Per-box | Until named revoke, or until its creator can no longer open the box | ok |
| Google OAuth client — login surface: `GOOGLE_OAUTH_CLIENT_ID`/`GOOGLE_OAUTH_CLIENT_SECRET` env vars (`getLoginGoogleClientCreds`, `google-auth.ts`); box connectors: `google-oauth-client-id`/`google-oauth-client-secret` in the machine secret store, per-box grant (`getBoxGoogleClientCreds`) | Env: redacted, shared to children by design. Store: same guarantees as every other secret-store entry (§ secrets.md) | OAuth app identity | Fleet (login) / per-box grant (connectors) | Operator-set | ok |
| Google tokens — `BBX_GOOGLE_TOKENS_FILE` (`google-token-store.ts`) | 0600 atomic, double-locked, fail-closed read-for-update | **All authorized Google services (gmail/calendar/drive), fleet-wide** — one shared refresh token | **Fleet** (legacy per-box fallback exists) | Effectively permanent; dead-grant tracking | accepted (§8) — [google-auth-policy-proxy](../../issues/features/2026-07-28-google-auth-policy-proxy.md) |
| VAPID keys — `BBX_VAPID_*` (`send-push.ts:46-60`) | Env only; redacted | Send push notifications as the box (no data access) | Server-wide | Operator-set | ok |
| Provider keys — Mistral / Deepgram / OpenAI / Gemini / OpenRouter (`mistral-key.ts`, `deepgram-key.ts`, `search/query/core.ts`, `openai-thinking-key.ts`, `gemini-key.ts`, `openrouter.ts`) | Machine secret store only, per-box grant (`docs/secrets.md`) — the box-file and env-var fallbacks (`BBX_MISTRAL_API_KEY`, `BBX_DEEPGRAM_API_KEY`/`_PROJECT`, `BBX_OPENAI_API_KEY`, `THINKING_OPENAI_API_KEY`, `GEMINI_KEY`, `SKE_GEMINI_API_KEY`) have been removed, along with their entries in `SECRET_ENV_NAMES` and the hub/tooling allowlists | Spend/abuse the provider account | Per-box grant | Operator-set | ok — the file-mode gap this row used to carry is closed with the fallback that created it: [connector-secret-file-modes](../../issues/closed/bugs/2026-08-07-connector-secret-file-modes.md) |
| Restic recovery password and backend credentials (`src/core/box-backup/admin-config.ts`, `config.ts`, `run/backup.ts`, `restic.ts`) | Owner enters a password once on the Admin page or provides a 0600 file through CLI; the Admin server endpoint writes a new 0600 file outside the box, and the per-box 0600 config stores its path and repository URL, not the password. Restic backend credentials come from the standard environment or per-user credential files | Unlock encrypted backups; destination credential may also permit deletion | Per-box repository; local to box's OS user | Owner keeps an independent recovery copy; a lost password makes snapshots unreadable | mitigated; high / local — the Admin server endpoint refuses leading/trailing whitespace and line breaks, checks repository identity before saving config, and removes its new key file on setup failure. Restic receives arguments without a shell. A process running as the box user can still read the unattended key and may delete backups; destination versioning or immutability is recommended. |
| Mac backup command socket (`mac-app/Sources/BeeBoxMac/BackupControl.swift`) | Unix socket under the app's private run directory, mode 0600; accepts typed configure/run/status/check requests and executes them as the VM's `node` user | Configure destination and cause an encrypted backup from the local Mac box; no arbitrary guest command | Same Mac OS user; only while the app runs | App closes the socket at exit | mitigated; medium / local — no password bytes cross the socket, but the guest password-file path and repository URL do. A same-user process can already read the app's mounted home and control its files. |
| Long-lived Claude token — `claude-oauth-token` in the machine secret store (`core/claude-oauth-token.ts`) | Secret store, per-box grant; injected as `CLAUDE_CODE_OAUTH_TOKEN` into first-party Claude runs and the `claude auth status` probe only. An ambient `CLAUDE_CODE_OAUTH_TOKEN` is in no allowlist and is dropped from the probe (`src/lib/credential-env.ts`) | Run Claude Code as the boxholder's subscription | Per-box grant | Long-lived, no refresh; rotate by minting a new one with `claude setup-token` and replacing the store entry | ok |
| `ANTHROPIC_API_KEY` | **Deliberately withheld** (absent from both the hub and script-env allowlists; also stripped in `cli/bootstrap.ts`) | — | — | — | ok — a leak-prevention control forcing subscription auth, not a stored credential |

**Positive control — the hub child-env allowlist**
(`src/hub/supervisor/child-env.ts:42-119`): per-box children receive an exact-name
allowlist of env vars, never a spread. `src/hub/supervisor/child-spawn.ts` explicitly sets
`extendEnv: false`, so the subprocess library cannot merge ambient parent
variables back into that allowlist. `BBX_SESSION_SECRET` never reaches a
child (a box that could verify a cookie could forge one for a sibling);
`ANTHROPIC_API_KEY` is excluded; widening requires a named entry with a
reasoned comment. `src/core/script-env/core.ts` applies the same posture one
level down (Track 1 of `docs/implemented-plans/secret-custody.md`, 2026-08-17): a box
subprocess inherits only `script-env-allowlist.ts`'s named entries, so the
hub trust secrets, `BBX_SESSION_SECRET`, `BBX_BROWSE_API_KEY`,
`ANTHROPIC_API_KEY`, and any unlisted name never reach an agent. Connector
credentials never reach either allowlist at all now: both
`script-env-allowlist.ts` and `child-env.ts` have had every connector
credential name and prefix removed, since the store is the only place a
connector reads one from and a spawned `runs:` command has no reason to
inherit it. State: mitigated (this is the named control for
cross-box credential isolation). Tested in `test/hub/supervisor.test.ts`.
Since 2026-10-29 the credential entries of all three lists come from one table,
`src/lib/credential-env.ts`, which gives every credential variable a visibility
(inherit, inject, blank, deny) for the hub child, the agent and tooling
profiles, and a Claude CLI run, with a reason; the warm-slot comparison takes
its credential keys from it. `test/credential-visibility/every-consumer.test.ts`
reads each consumer's environment at its process boundary and pins every cell;
`test/lib/credential-env.test.ts` fails when a credential-looking name enters a
plain list. Codex agent runs without explicit additions now get the agent
profile; before, the Codex SDK copied the whole server environment into the
CLI. Procedure shell steps (`core/procedure/shell.ts`) likewise received the
whole server environment beneath the agent profile, because execa merges
`process.env` by default; they now get the agent profile plus four named
per-run values (`TRIAGE_ITEMS`, `BBX_CHAT_SESSION_ID`,
`BBX_CHAT_SESSION_ID_FILE`, `CODEX_THREAD_ID`), none a credential
(`test/core/procedure/shell.test.ts`). **Fixed 2026-10-30:** view metadata import
(`webapp/views/compiler/meta-import.ts`) ran box-authored view code in a child
with the whole server environment, so a view could return `BBX_HUB_SECRET`,
`BBX_DIAG_API_KEY`, or `BBX_VAPID_PRIVATE_KEY` as metadata when the server
listed views. That child now gets the agent allowlist without the injected
values, and the `bbx view check` render child gets the agent profile
([view-metadata-import-runs-box-code-with-the-server-env](../../issues/closed/bugs/2026-10-29-view-metadata-import-runs-box-code-with-the-server-env.md)).
**Fixed 2026-11-08:** every Git child the engine starts gets an allowlist
(`lib/git/env.ts`: the agent list plus Git's identity and repository
variables), so a hook, `core.fsmonitor` command, or filter an agent writes into
`.git/` no longer runs with the server's environment
([server-commits-run-box-hooks-with-the-server-env](../../issues/closed/bugs/2026-10-30-server-commits-run-box-hooks-with-the-server-env.md));
an ESLint fence on `simpleGit` and a source scan of raw `git` spawns
(`test/lib/git/env.test.ts`) keep it so. The `claude auth` and Codex CLI
commands and gws take the agent list
([claude-auth-commands-and-gws-spread-the-server-env](../../issues/closed/code-quality/2026-10-29-claude-auth-commands-and-gws-spread-the-server-env.md)),
and `bbx upgrade`/`bbx migrate` children take a package-manager list or the
tooling list
([upgrade-and-migrate-spawn-box-code-with-the-callers-whole-env](../../issues/closed/bugs/2026-10-30-upgrade-and-migrate-spawn-box-code-with-the-callers-whole-env.md)).
**Open gap, high:** box card schemas load inside the server process
([box-schemas-load-inside-the-server-process](../../issues/bugs/2026-10-30-box-schemas-load-inside-the-server-process.md)).
The standard trick runner is a deliberate exception by declaration: it resolves
only the selected trick's named dependencies and puts those values in that
single child environment for that invocation; it does not widen the general
allowlist or persist the values.
**Scope of the control**: env-level, not OS-level. Everything runs as
one OS user, so file-backed secrets (`~/.bbx-session-secret`,
`~/.bbx-auth.json`) stay readable by any process that goes looking; the
allowlist stops inheritance and accident, not a determined same-user
reader.

## 3. Data egress

Every place data leaves the machine. "Automatic" means it happens on the
wakeup cycle or routine use without a per-action confirmation.

| Destination | Trigger | Data sent | Credential | Scoping / opt-out | State |
|---|---|---|---|---|---|
| **Anthropic** (`agent/run.ts`, via Claude Code subprocess) | Automatic — every wakeup job, chat turn, and scan batch on a Claude model (the default); runs on a third-party model go to the next row instead | Full agent-turn context: prompts plus **whatever box files the agent reads during the turn** (any card, email, chat); user-uploaded images; scanned photos (`scan-vision-claude/`, hermetic `tools: []` call) | Claude subscription auth (`ANTHROPIC_API_KEY` stripped to force it) | None — this is the product | ok (stated plainly) |
| **Third-party models on the claude engine — OpenRouter** (`src/core/provider-env/core.ts`, `provider-env/openrouter-chat.ts`) | Every chat turn, prewarm, and agent run whose model is an owner-added OpenRouter model, including a box whose default is one. On an OpenRouter-default box this covers all background agent work: wakeups, procedure steps (tiered or not), the procedure review judge, chat titles and reviews, retro observation, triage, triage research, and migration repair (`core/model-policy.ts` `resolveTierModel`, `resolveSmallModelForEngine`). Scan-import photo reading stays on Claude (Anthropic row) | Same as the Anthropic row: the full agent-turn context, meaning the system prompt, the conversation, and every tool result, which includes card text, files the agent reads, and connector content. Claude Code sends it to `openrouter.ai`, which forwards each request to an upstream host that can change per request. Claude Code also sends each WebFetch hostname to `api.anthropic.com` for its domain check; the flags below do not stop that | `openrouter` secret (the same entry the optional services use); store-only, server access, per-box grant, set as `ANTHROPIC_AUTH_TOKEN` in the child env | OpenRouter: the owner adds each model in Admin → OpenRouter models. Every spawn re-checks the list and the key, and so does each turn of a running chat. Without the key or the listing, the run refuses; it never falls back to Claude | mitigated; medium / owner — the per-request pins of the optional-services row cannot apply, because Claude Code builds these requests. Host choice, training, and retention follow the OpenRouter account's privacy settings, which are account-wide and which the box cannot read or verify; the admin section links to them and recommends allowing only no-training, zero-retention hosts. Claude Code's own telemetry, error reports, and other nonessential Anthropic traffic are off for these runs (`DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`) |
| **Mistral** (`voxtral.ts`) | Automatic — the **default** transcription backend (batch + streaming) | Raw voice audio | Per-box key | `_config/transcription.json`; switch service | ok |
| **OpenAI** (`openai-audio.ts`, `openai-embeddings.ts`) | When configured: GPT Transcribe is the default HQ transcription pass; embeddings run on the automatic index refresh | Raw audio + context prompt; **each card's searchable text** + literal search queries; TTS reply text | Separate keys (transcription ≠ embeddings, deliberate) | Switch transcription service; grant neither `openai` nor `openrouter` → text-only search (either key enables embeddings) | ok |
| **Deepgram / OpenAI Realtime — browser-direct** (`deepgram-key.ts`, `openai-realtime-key.ts`) | Live dictation when selected | Raw microphone audio streamed **from the browser straight to the vendor** | Server-minted ephemeral key (≤20 min); long-lived key stays server-side | Per-box transcription config | ok — distinct risk shape, named in SECURITY.md |
| **Cloudflare publishing API token** (`src/core/secrets/cloudflare-publish.ts`, `src/webapp/trpc/routers/cloudflare-publish-connections.ts`) | Server machine secret store (`~/.config/beebox/secrets.json` by default; `BBX_SECRETS_FILE` override; atomic mode 0600) | Per-box R2 buckets/objects, shared Worker scripts/settings, and exact Worker-domain listing/attachment in the selected account | Admin-managed connection plus per-box grant and server-derived box-host mapping; hostname setup requires zone access in addition to Worker/R2 permissions | Admin can revoke the token/grant; this blocks future server operations but does not unpublish already-live sites. Cloudflare's permission labels and API authorization behavior have not been live-verified. Same-OS-user processes can read machine state; no hostile-local-code boundary is claimed | accepted (§8) |
| **OpenRouter — optional services** (`core/openrouter.ts`) | Whenever the box holds the `openrouter` key, ahead of the service's own provider key (boxholder's decision, 2026-12-31; before, only when that key was absent). Covers embeddings, audio questions, and the OpenAI HQ transcription pass. Also the sole route for the `mai` HQ transcription services (Microsoft MAI-Transcribe-2, served by Azure) and for the `gemini` TTS backend, neither of which has a direct arm. Quick chat has a separate TypeSafe row below | Whatever that service already sends: card text and search queries, voice audio, chat reply text | Single `openrouter` secret, store-only | Omit the OpenRouter key: a service with its own provider key then goes direct (`mai` and Gemini speech have no direct route: choose another service or voice) | ok — requests pin `data_collection: "deny"` (Gemini speech also sends `zdr: true`), and pin the upstream provider (`only`), transcription included since 2026-12-31, so the data reaches the same company the direct call would. Chat and agent turns on OpenRouter models have their own row above; none of these pins apply to them |
| **OpenRouter → TypeSafe Jev** (`src/services/jev.ts`, `src/services/jev-wire.ts:52`; `src/core/triage/judge.ts`; `src/core/triage/routine/judge.ts`; `src/core/chat/routing/quick-chat-submit/judge.ts`) | Quick chat on each new `quickChat.submit` from the web box screen or the iOS app, and on each new `clerk.send` from the Clerk extension (a repeat with the same id does not call Jev again); document triage only when explicitly run with the Jev engine, including judge and replay; routine mail on each wakeup, only while `routineMail` in `_config/box.json` is `"jev"` (default absent) | Quick chat sends captured text and bounded conversation context as described above; for a page sent from the Clerk it also sends the page's title, site name, and URL (browsing metadata), never the page text. Document triage sends prepared admitted-document and attachment text, evidence refs/digests, and compiled intake/landmark rules; replay makes a fresh paid call. Routine mail sends each waiting Gmail thread's headers and body text, up to 24,000 characters, never an attachment, with the same rules and the guides for intake jobs. Preparation can separately send images through the existing scan-vision backend and PDFs through existing Docling extraction. No new provider or credential is introduced | Existing `openrouter` secret, resolved at server access for this box; never sent to the browser | Omit the box grant to disable Jev calls; direct chat and legacy agent triage remain available. Gmail admission is unchanged. Unclear document cases may invoke the full box agent, which has ordinary box privileges and persistent prompts/transcripts | mitigated; medium / authed — fixed Decisions URL, `only: ["TypeSafe"]`, `allow_fallbacks: false`, `data_collection: "deny"`. These are requested provider policy controls, not a verified zero-retention promise. Existing request cap and timeout apply; response keys/probabilities are validated before selection. Prepared text and effective rules are retained in applied Git-backed triage receipts until those records are deleted; deleting the source alone does not erase them. |
| **Google Gmail** (`gmail.ts`, `gmail-drafts.ts`) | Automatic sync | IN: full messages/attachments. OUT: **drafts only — no `gmail.send` scope exists**; autonomous sending is architecturally impossible today | Shared fleet OAuth token | `googleServices.gmail` per-box flag (default off) | ok |
| **Google Calendar** (`google-calendar.ts`) | Automatic sync | Event create/edit/delete (title, description, attendees) | Same token | `googleServices.calendar` | ok |
| **Google Drive/Sheets/Docs** (`google-drive.ts`, handlers) | Automatic sync | Two-way edits to files the box already tracks; **full `drive` scope**, not `drive.file` (deliberate, to sync pre-existing docs by URL) | Same token | `googleServices.drive` | accepted (§8 — shared broad token) |
| **Web Push** (`send-push.ts`, `services/push.ts`) | Automatic on finalize | Full notification payload (agent-authored title/body/URL), VAPID-encrypted, through the browser's push service (FCM/Mozilla/Apple) | Server VAPID keypair | Browser subscription | ok |
| **Box git remote** (`lib/git.ts:416-460`, `wakeup.ts:149`) | Automatic at the end of every wakeup | **The entire incremental box history** — every card, email, chat | Host git credentials | Operator-chosen remote; no remote → skipped | ok (stated plainly; see [git-push-confirmation](../../issues/decisions/2026-07-20-git-push-confirmation.md)) |
| **Operator-chosen restic repository** (`src/core/box-backup/run/backup.ts`, `run/inventory.ts`) | Manual CLI capture, or daily when the server timer, Mac app, or serving-process catch-up loop calls CLI `--scheduled` and the schedule is on. New Admin setups start off; legacy server CLI configs need explicit Admin opt-in. CLI configuration captures once by default; Admin configuration only initializes or validates the repository | Encrypted box tree, Git history and annex bytes, per-box secret-store share, available per-box transcripts, and per-box Claude/Codex login files when present. Mac/Compose dedicated homes also include local auth/session files and available token/origin files; the server's hub-owned auth/session state stays out | Local password file plus backend credential, if needed | Opt-in per box; no configuration means no upload. SFTP/S3 and other supported destinations require credentials reachable by the scheduled runner; native B2 requires its env variables | mitigated; high / local — restic encrypts content before upload and the capture selects one box's secret share. The box user holds the unattended key and can potentially delete remote snapshots. A configured local or Docker box runs automatic checks only while it is serving. |
| **Cloudflare (managed static sites)** (`src/publish/managed-publications/core.ts`, `src/publish/managed-publication-shared-host.ts`, `src/services/managed-publication-runtime/core.ts`) | Authenticated owner configures one hostname and connection for a box before its first site; agent `bbx pub prepare <name>` uploads release files; a signed-in member approves first enable and scope changes; same-approved-scope refresh may update live content immediately | Static release files and serving manifest; one shared Worker and R2 bucket per box use the server-side API token | Machine secret-store Cloudflare token, never returned by box API; server validates connection grant and box-host mapping | Member can disable; removing token/grant blocks new mutations but does not itself disable already-live sites. Hostname attachment begins DNS/cert changes during Admin setup before a site is enabled. | mitigated |
| **Tailscale** (`tailscale-setup.ts`) | Manual CLI | Traffic to the tailnet via `tailscale serve` — **never `funnel`** (a discovered funnel grant is a hard failure); control-plane traffic belongs to the OS daemon | — | `bbx tailscale stop` / don't install | ok |
| **Adapter proxy** (`api-adapters.ts:33-104`) | Box-local code calling `/api/adapters/:adapter/*` (never automatic) | The authed request body, forwarded to **Replicate**, Mistral, Anthropic, or OpenAI with the box's stored key injected server-side | Per-box stored keys | Only reachable behind the wall; inert without a stored key | ok |
| **Outbound URL fetches** (`proxy-image.ts`, `url-fetch.ts`) | Image proxy per render; link check on validate | The URL itself (query strings can carry data) | None forwarded | — | mitigated — SSRF guards, §4 |
| **iOS app** | — | All box traffic goes only to the paired box. Exception: legacy dictation fallback streams mic audio to **Apple** cloud speech, no app-level opt-out | — | On-device path preferred (iOS 26+) | gap — [ios-cloud-speech-fallback-no-optout](../../issues/closed/bugs/2026-08-07-ios-cloud-speech-fallback-no-optout.md) |
| **Chrome extension** (`beebox-clerk`) | User-initiated capture | Readability-extracted page markdown, URL, optional screenshot + frozen HTML; selected tab titles/URLs — only to the user's own enabled box (per-origin permission granted at enable time) | Browser session cookie | Per-box enablement | ok |
| **Services connected to the host's ChatGPT account** (`src/services/codex-binary.ts`, `src/services/codex-sdk-session/core.ts`) | Only on a box with `codexConnectedApps: "on"` in `_config/box.json`, when its Codex agent calls such a tool | Whatever the agent reads from or writes to the connected services (mail, files, code hosts), with that account's access | The host's Codex login | Per box, default off; an invalid value reads as off. A change applies to Codex processes that start after it, so a running chat keeps its tools until its process ends. Codex's memories (`~/.codex/memories`) are off for every run in both directions: the owner's summary is not loaded, and the box's threads are stored as not for memory | open; medium / local — with the setting on, every member of the box acts through the one account, and an agent can edit `_config/box.json` to turn it on. A thread made before 2026-12-28 stays usable for the host's memories until its chat is resumed. Host tool servers in `~/.codex/config.toml` still load; they add little to an agent that already runs commands as the host user |
| **Telemetry / analytics / update checks** | Bee Box code: none. Claude Code subprocess: every run on a Claude model while the box's `claudeCodeTelemetry` is on (the default). Codex subprocess: every Codex run while the box's `codexTelemetry` is on (default off) | **Bee Box's own code sends none — verified absent.** No analytics/crash/telemetry dependency in any `package.json`; no version/update check on any box or server code path. (Developer maintenance scripts in the monorepo's `bin/` query npm/PyPI; they are not shipped and never run on a box.) **The Claude Code subprocess sends its own.** Anthropic documents only categories: latency, reliability, and usage, never code, prompts, or file paths (code.claude.com/docs/en/data-usage). In the 2.1.289 binary, events to Anthropic's event-logging endpoint carry the event name, session and device ids, account and organization UUIDs, the login email, model, version, platform and terminal, and, where relevant, skill, plugin, MCP server and MCP tool names and the git HEAD SHA; the copy sent to Anthropic's logging vendor is cut to an allowlist of ids, model, version, and status fields. Pro/Max sign-ins also send error messages and stack traces to an error-tracking vendor after pattern redaction of secrets, paths, and email addresses. **Codex sends its own analytics** to OpenAI (`chatgpt.com/…/codex/analytics-events/events`). OpenAI documents "anonymous usage and health data" with login type, model, and version (learn.chatgpt.com/docs/config-file/config-advanced). In the 0.160.0 binary the events also cover turns, tool calls, and plugin installs with thread ids, and a `codex_accepted_line_fingerprints` event with `repo_hash` and `line_fingerprints` (format `file-line-v1`), which appear to be hashes of the lines a change adds; whether headless runs send that event was not settled | Claude Code's | Admin → Agent engine and model, "Let Claude Code send usage data to Anthropic" (`claudeCodeTelemetry` in `_config/box.json`; `src/core/provider-env/core.ts`). Off sets `DISABLE_TELEMETRY` and `DISABLE_ERROR_REPORTING`; an invalid value reads as off. A change applies to agent runs that start after it: a chat whose agent is already running keeps the old setting until that run ends (10 minutes after its last activity once no browser view has it open, or on a restart). Always off for third-party-model runs (row above). A host environment that sets the variables still wins (`src/hub/supervisor/child-env.ts`). Codex: "Let Codex send usage data to OpenAI" in the same section (`codexTelemetry`; `src/services/codex-sdk-session/core.ts` `codexSdkConfig`); off passes `analytics.enabled=false`, and only an explicit `"on"` enables it. Every Codex model run also passes `check_for_update_on_startup=false` and `feedback.enabled=false`; direct CLI calls with no box (plugin install, login, the auth and history app-servers) pass those and `analytics.enabled=false` (`src/services/codex-binary.ts`). Codex's OpenTelemetry export is off unless configured; the box configures none | ok — usage metadata, no content by Anthropic's account; default on is the boxholder's call (2026-10-06). Residual: error messages can quote fragments of whatever failed, and redaction is pattern-based, so a fragment of box content could reach the error-tracking vendor on a Pro/Max login; turn the setting off to prevent it. Codex analytics default off because the line-hash event is undocumented and derived from box content; turning them on is the owner's choice |

## 4. Internal security practices

| Practice | Where | State | Notes |
|---|---|---|---|
| Quick chat records and automatic selection | `src/core/chat/routing/` (`policy.ts`, `quick-chat-record.ts`, `quick-chat-store.ts`, `quick-chat-submit/`) | mitigated | Routing uses enumerated destinations. A thought posts without confirmation only when the judged place reaches a provisional 0.9 floor; that post can trigger agent actions before the person sees the result, and it cannot be undone. Otherwise, and whenever routing is unavailable, the thought is stored and waits for the person. The views returned to clients carry no probabilities. Local records retain the message, candidate context, probabilities, and state under `.beebox/quick-chat/` and `.beebox/quick-chat/open/` (mode 0600; no automatic expiry), with one per-id file lock. A delivery more than 6 days after its first attempt is refused, because the 7-day message-id claim may have expired. |
| Maintenance admission | `src/lib/box-maintenance/admission.ts`, `src/webapp/server/box-admission.ts`, `src/webapp/trpc/procedures.ts` | mitigated | Low severity; authenticated/local reachability. `BBX_BOX_WORK` and its loopback header must match a live, box-scoped lease or maintenance owner. They preserve accepted work through draining and do not replace route authentication. Global login/setup remains available while box writes are closed. `actions.answer` delegates admission to the shared answer command; only a pending migration question with its real Git recovery ref can be answered under a recovery owner while closed. That path keeps maintenance closed and does not run a generic follow-up job. |
| Migration recovery | `src/core/migration-recovery.ts`, `src/core/migration-repair.ts` | mitigated | Medium severity; local/operator reachability. Git recovery refs preserve tracked and unignored input without changing HEAD/index; ignored runtime data and missing annex objects are outside that snapshot. Bounded repair uses the configured agent's existing permissions, with human questions for unresolved data choices; the bound is not a sandbox. |
| Fail-closed credential store | `local-users-errors.ts`, `server-box-scope.ts:112-114` | ok | Corrupt/unreadable store → 503, never "no session" |
| Client error sanitization | `webapp/trpc/trpc.ts`, `webapp/server.ts:114-128` | ok | tRPC unconditionally removes response stacks and replaces internal-error messages; raw 5xx responses stay generic; full errors remain in server-side logs |
| Development-surface opt-in | `server-types.ts`, `lib/env.ts`, `routes/chat-audio-routes.ts` | mitigated | `BBX_DEV_SURFACES=1` is a strict positive opt-in set only by development launchers; omission rejects mock TTS before provider lookup |
| Path traversal containment | `src/shared/ref-path/core.ts` | ok | All ref/path resolution goes through one pure module; `..` escaping the box root → `null` everywhere, never clamped (frontend clamping removed 2026-07-30); callers must degrade visibly |
| Login throttling | `login-throttle.ts` | ok | Per-(IP,email) exponential backoff + per-IP and per-email buckets (X-Forwarded-For rotation defeated) + global scrypt concurrency cap 2 (memory-DoS guard); all maps hard-capped at 4000 entries; throttle, never lockout |
| Session mechanics | `auth.ts` | ok | HMAC-SHA256 cookie, 30-day TTL, timing-safe verify with length pre-check; `gen`-based revocation on password change/user removal; hub mode never verifies cookies in the box process |
| Timing-safe comparisons | `auth.ts:68-76,171-184`, `browse-key.ts:57-72` | ok | All bearer/secret compares |
| CSP | `src/lib/csp.ts`, [content-security-policy.md](content-security-policy.md) | ok | Single policy builder; Fastify always selects the built-frontend policy (`script-src 'self'`) and Vite explicitly selects its HMR policy. Enforced since 2026-12-23. The hub's own pages (login, box picker) carry only `frame-ancestors 'self'`; a violation shows only in the browser console |
| Framing, referrer, permissions, HSTS headers | `src/webapp/document-security-headers.ts` | ok | HTML documents from a box and from the hub (login, box picker) get `X-Frame-Options: SAMEORIGIN` and an enforced `Content-Security-Policy: frame-ancestors 'self'` (before 2026-11-11 any site could frame the app; a box's documents carry the full CSP, which has the same directive), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: usb=(), serial=(), hid=(), payment=()`, and `Strict-Transport-Security: max-age=86400` (Cloudflare did not send HSTS, checked 2026-11-11; one day, no subdomains, to raise later). Routes that set their own value keep it (frozen-page `sandbox` CSP; auth routes' `no-referrer`) |
| Cross-box browser isolation | — | accepted | Boxes share one origin; a script in one box can make same-origin requests to a sibling. Accepted single-operator; server-side forgery still blocked (session secret never reaches boxes). [boxes-share-one-origin](../../issues/closed/decisions/2026-07-19-boxes-share-one-origin.md) |
| Browse key forwarding | `src/hub/server/core.ts` (`takeHubAuth`), `src/hub/server/box-credentials.ts` (`browseKeyAuthed`, `stripHubCredentials`), `src/webapp/browse-key-request.ts` | mitigated | The hub verifies the key, removes it from the request, and tells the box in `x-bbx-browse-key` beside the hub secret; the box then applies its own `agentBrowsing` setting. A client's copy of the header is removed with every `x-bbx-*` header, over HTTP and WebSocket, and a box ignores it without a valid hub secret (`test/hub/server.browse-key.test.ts`, `test/webapp/browse-key-request.test.ts`). A box process never sees the key |
| Box browser pass forwarding | `src/hub/server/box-credentials.ts` (`takeBrowserPass`, `stripForeignPasses`) | mitigated | The pass cookie's path is the app base (`/` in production), so it would ride a request to a sibling box's path. The hub forwards only the target box's own pass and removes every other value, on HTTP and WebSocket upgrades (`test/hub/server.browser-pass.test.ts`). A sibling box never receives a pass it could replay |
| SSRF guards | `proxy-image.ts:50-121`, `url-fetch.ts:122-190` | ok | http(s) only; DNS-resolved block of loopback/private/link-local (incl. cloud metadata)/CGNAT/multicast, v4+v6+mapped; every redirect hop re-validated (max 3); 25MB/10s caps; `image/*` only; no cookie/Referer forwarding |
| Locking | `lib/file-lock.ts` (proper-lockfile, atomic mkdir guard), `lib/card-lock.ts` | ok | Hand-rolled reclaim retired after failing adversarial review; lease-steal residual in §8 |
| Input validation | Zod at tRPC/route boundaries; `bbx validate` for cards; strict manifest unions (`publish/manifest-edge.ts`) | ok | |
| Markdown body rendering (raw HTML) | `src/shared/markdoc-config/html-policy.ts`, `src/shared/markdoc-config/parse/` (`html-tokens.ts`, `html-inline.ts`), `tags/html-schema.ts` | mitigated | Medium severity; authed reachability (anyone or anything that writes a card body, connectors included). Card bodies, chat and published Markdown pages accept raw HTML only through an element/attribute allow-list. Each fragment is rebuilt as a Markdoc node at parse time, so raw HTML text never reaches `innerHTML` and renderers only see allowed element names. Raw HTML keeps no `style`/`class`/`id`/event-handler attributes (Markdoc's own `{% .cls %}`/`{% #id %}` annotations can still set `class`/`id`, as before); no `script`, `iframe`, `form`, `svg` or `object`. `<a href>`/`<img src>` become Markdown links/images and get markdown-it's URL check (no `javascript:`/`vbscript:`/`file:`; `data:` only for images). The app CSP (`script-src 'self'`) is a second control against inline script in a body. Markdoc tags stay live in every body. |
| Ingested-text escaping | `src/shared/markdoc-config/ingest.ts`; callers `webapp/trpc/routers/clerk.ts`, `webapp/trpc/routers/share/router.ts`, `core/commands/scan-import/pdf.ts` | mitigated | Low severity. Web clips, PDF text, iOS shared text and share titles have raw HTML and Markdoc tag openers backslash-escaped at write time. Third-party text then renders literally instead of as allow-listed HTML, links or box tags. Agent-written cards built from outside text (e.g. `record`/`doc` cards from scraped posts) are not escaped and rely on the allow-list. |
| Published project preparation | `src/publish/prepare/core/project.ts`, `src/publish/prepare/core/files.ts` | accepted | Site-local `pnpm install --frozen-lockfile` and `pnpm run build` execute as trusted box code with existing same-OS filesystem privileges. A reduced child environment removes server credential variables, but this is not a sandbox. Registry/network access is possible during installation/build. Only validated `dist/` output is staged; failures before activation do not promote a partial release. |
| Shared-host setup | `src/publish/managed-publication-shared-host.ts`, `src/webapp/trpc/routers/publications.ts`, `src/core/secrets/cloudflare-publish.ts` | mitigated | Authenticated global owner configures one immutable hostname/connection mapping per box before publication setup. Server checks the box grant, reserves pending state, verifies the shared Worker identity and exact provider attachment, then records attached state. It does not rewrite or delete old per-publication Workers/hostnames. DNS/certificate changes can start before a page is enabled; no detach/move/reassignment is available. HTTPS readiness and minimum provider permissions remain unverified. |
| Published-site browser policy | `pub-worker/src/headers.ts`, `pub-worker/src/shared-site.ts`, `pub-worker/src/site.ts` | accepted | Enforced CSP, same-origin CORP, no permissive CORS, `nosniff`, and `no-referrer` apply. New publications for one box share a hostname and browser origin; their JavaScript can access shared web storage and make same-origin requests to other publication paths, including a known secret PubId path. The boxholder explicitly accepts mutual trust among pages in that box. CORS and iframe isolation are not provided. Different boxes use different hosts. |
| Atomic secret writes | `lib/atomic-write.ts` + per-store 0600 modes | ok | Exceptions tracked as the §2 connector-mode gap |
| **Agent blast radius** | `agent/run.ts:70-97` | accepted | `permissionMode: "bypassPermissions"`, unconditional; **no tool allowlist**; cwd = box root. `additionalDirectories` is unguarded caller input forwarded to the SDK (`run.ts:50-51,85-87`) — current call sites pass only the box root, but containment is call-site convention, not an enforced bound. Hooks (card validator, git-mv nudge) advise, don't block. The agent can run arbitrary shell as the box user, plus root package installs through the §5 wrapper (distro-only, service-free). This is the product's design; containment direction: [agent-containment-allowed-directories](../../issues/features/2026-07-20-agent-containment-allowed-directories.md) |
| Connector schedules off by default | `core/box/structure/defaults.ts`: fresh boxes seed the connector syncs and chat review `enabled: false`; map refresh, run cleanup, retrospective and todo review are seeded on | mitigated | No schedule pulls outside content until the user turns it on. Retrospective and todo review run an agent over content already in the box, and their prechecks skip when there is no quiet chat session or due todo — [schedules-off-by-default](../../issues/closed/features/2026-07-20-schedules-off-by-default.md) |

## 5. Operational security

| Item | Detail | State | Sev | Reach |
|---|---|---|---|---|
| Process model | `bbx hub` (systemd, dedicated non-root `beebox` user, `deploy/hetzner/cloud-init.yaml`) spawns one `bbx serve` child per box, bundled `dist/cli.mjs` | ok | — | — |
| Bind defaults | `bbx serve` → `localhost` (`serve.ts:99`); hub → `127.0.0.1` (`hub-config.ts:104`); no `0.0.0.0` anywhere in `src/` | mitigated | med | local | Control is default-loopback + nginx as the only public listener. Residual: operator-overridable — nothing in code *refuses* a non-loopback bind. (No recorded decision that this is fine, so it is not marked `accepted`.) |
| TLS — public path | Cloudflare-proxied, SSL mode "Flexible": **edge→origin is plain HTTP** (nginx :80 → 127.0.0.1) | gap | high | public (passive on-path) | [cloudflare-flexible-ssl-origin-plaintext](../../issues/bugs/2026-08-07-cloudflare-flexible-ssl-origin-plaintext.md) |
| TLS — Tailscale path | Terminated by `tailscale serve` (LE certs), tailnet-only | ok | — | — |
| Tailscale exposure gate | `tailscale-target.ts`, `tailscale-setup.ts:100-160` | mitigated | — | — | Refuses to expose a target that can't prove an auth-enforcing posture (`/auth/me` probe, anonymous-401 check); funnel never invoked, detected funnel = hard failure |
| Cross-box env isolation | Hub child-env allowlist (§2) | mitigated | — | — | |
| Box browser network namespace | On a unit host the browser host, agent-browser's daemon and dashboard, and Chrome run in a private network namespace per box (`src/core/browser/host/namespace.ts`): `unshare` maps the box uid to itself, `pasta` gives outbound access with `-t none -u none -T none -U none --no-map-gw`, and the command drops every capability. The deploy installs `passt`, Chrome for Testing, the 0750 `root:beebox-boxes` unshare copy and two AppArmor `userns` profiles, then checks `chrome://sandbox` as a box user (`deploy/server-bin/bbx-browser-install`, `deploy/apparmor/beebox-browser`) | mitigated | high | local (box users) | Another box user cannot reach this box's dashboard, stream or debugging port, and the browser cannot reach host loopback or the host's own address (verified, [linux-verification.md](../../research/embedded-browser/linux-verification.md)); the engine reaches the browser only through 0600 Unix sockets. pasta's port forwarding is off; its default would forward to every host-loopback listener, and `test/core/browser/host/namespace.test.ts` pins the flags. No fallback: without `pasta` or the launcher the host refuses to start. Residual: the cloud metadata address is reachable from the namespace, as from every box process, and a web page can aim the browser at it; tracked privately with box-user egress |
| Codex sandbox user namespaces | Codex runs prompt-only and read-only turns in its bubblewrap sandbox (`src/services/codex-sdk-session/core.ts`). Ubuntu 24.04 restricts unprivileged user namespaces, so the deploy installs `bubblewrap`, sets `/usr/bin/bwrap` to 0750 `root:beebox-boxes` with `dpkg-statoverride`, loads an AppArmor profile granting that binary `userns`, and checks `codex sandbox -- /bin/true` as a box user (`deploy/server-bin/bbx-codex-sandbox-install`, `deploy/apparmor/beebox-codex`) | mitigated | medium | local (box users) | Only box users and the hub can run the exempt `bwrap`; other host users keep the restriction. A box user can use it to create namespaces, which bubblewrap exists to do and which the box browser's `unshare` copy already allows them. Without the grant, Codex's sandbox fails closed: the command does not run |
| Box package installs (root) | `bbx host install` → `sudo -n /usr/local/sbin/bbx-host-apt` (`deploy/server-bin/bbx-host-apt`); NOPASSWD sudoers entry for the `beebox` user, that one path only; `deploy.sh` installs both from the build checkout via stdin, never from the box-user-owned `/opt/beebox`, and `visudo -c` checks the entry. The Docker image carries the same wrapper for `node`. | accepted | high | local (any box agent) | The wrapper is the whole boundary: re-execs under an empty environment with `bash -p`; exact package names only (apt's regex fallback blocked); a private apt config reads only the distro's deb822 sources file (the legacy `sources.list` is ignored), so third-party sources are invisible; refuses any upgrade or removal; installs only the inspected `name=version` set with `--no-download`; refuses packages that ship system units (including under `/etc/systemd/system`), init scripts, root cron jobs, D-Bus system services, systemd generators, sudoers/polkit rules, or setuid/setgid files. Every attempt is logged to `/var/log/beebox/host-apt.log`. Residual: distro maintainer scripts run as root, a `postinst` `setcap` is not detected, and installs are host-wide (every box sees them). Boxholder decision 2026-09-17 (sudo wrapper, distro only, refuse services); `docs/implemented-plans/box-host-packages.md`. Regression: `deploy/server-bin/bbx-host-apt.smoke.sh` (Docker, Ubuntu 24.04 + Debian trixie). |
| Secrets on the server | `/home/beebox/.env`, 0600 (`deploy/hetzner/provision.sh`) | ok | — | — | |
| Deploy drift | Provisioning (`cloud-init.yaml`, `provision.sh`) is not re-run by `deploy.sh` | gap | low | — | Infra changes require manual application; documented in `deploy/README.md` but not decided-acceptable — [deploy-infra-drift-setup-server-not-rerun](../../issues/closed/code-quality/2026-08-07-deploy-infra-drift-setup-server-not-rerun.md) |
| Backups | Opt-in restic snapshots include secrets, Git history and annex objects; an exclusive box maintenance hold protects capture, default `restic unlock` clears stale locks left by interrupted runs, `restic check` precedes a `verified` tag, and restore is to an empty target (`src/core/box-backup/`, `deploy/systemd/beebox-backup@.service`). Admin stores the last local attempt and last verified snapshot, warns after 36 hours with daily enabled, and checks runner presence before accepting Daily. Server timers are installed for all registered boxes but cannot capture without a per-box opt-in; local and Docker catch-up requires `bbx serve` to remain running. Unconfigured boxes still have no complete backup; Git remotes do not carry annex bytes. | gap | med | local | [server-backup-story](../../issues/closed/decisions/2026-08-07-server-backup-story.md); see [backup guide](backups.md). The first local synthetic restore passed; production destinations and schedules have not been exercised. |

## 6. Feature-specific

### 6a. Publishing

Publishing has one flow. Static sites render `.md` to `.html` at prepare
time (`src/publish/prepare/core/markdown.ts`); box Markdoc component tags are
rejected, `redacted` content is omitted, and the leak scan runs over the rendered
output (`src/publish/prepare/core/files.ts:218`). Sites use `bbx pub prepare
<card path>` through the authenticated box API; the publication request is
the frontmatter of a `<Name>.publication.card` under `_content/`. A signed-in box member approves
first enablement and every audience/destination change. After that, a prepare
inside the approved scope may immediately replace the live content. This is
an ongoing publication permission, not a per-snapshot review. The server-side
Cloudflare credential is outside the box API response, but build scripts run
as trusted box code under the same OS user and can read machine state; this is
an accepted host-trust tradeoff, not cryptographic agent isolation.

| Item | Detail | State | Sev | Reach |
|---|---|---|---|---|
| Leak scan (`leak-scan.ts`) | Scans text entries for likely leaks, with blind spots including contextual prose and image content. A signed-in member reviews findings and file summary for first enablement/scope change; same-scope updates after approval do not receive a snapshot approval | mitigated | med | — |
| Bundles are fully public regardless of tier | Tier gates *who can reach the page*, not what a viewer does after saving it; `public` and `secret` bundles are stored and scanned identically | accepted | — | — |
| `secret` tier = capability URL | `/s/<pub-id>` has **zero authentication** — the ≥128-bit CSPRNG pub-id is the credential (`manifest.ts:39-53`, `pub-worker/src/shared-site.ts:121-124`, `site.ts:164-166`) | accepted | med | public | The name invites misreading as access-controlled; SECURITY.md states it plainly |
| `accounts` / `any-account` tiers | The pinned-site Worker path validates an Access JWT for these tiers (`pub-worker/src/site.ts:164-189`; the switch ends in `assertNever`, so a new tier cannot fall through to open). The shared-host path serves only `public` and `secret` manifests and 404s the rest (`shared-site.ts:97-104`). No Access bindings are provisioned for managed Workers, and enablement remains blocked pending separate consent and security design | mitigated | — | unreachable | The current managed path fails closed and does not expose an unprotected account-restricted route |
| Managed publication binding and URLs | Server binds each publication to its box, PubId, Worker host handle, account, and storage target. New sites use the per-box shared Worker and approved paths; pinned per-PubId Workers (one publication each) remain a supported mode. Secret PubIds are path capabilities | mitigated | high | public | A route marker enrolls the approved host/path but does not override manifest status, release, or audience. Same-box origin access is an accepted trust decision (§4, §8). |
| Per-box shared-host setup | `src/publish/managed-publication-shared-host.ts`, `src/core/secrets/cloudflare-publish.ts` | mitigated | high | owner | Authenticated owner selects one granted connection and hostname for the box before any site exists. The hostname is reserved as pending before remote writes, then marked attached after exact Worker-domain read-back. DNS/certificate changes may begin during setup. No automatic detach, move, or reassignment exists; HTTPS and provider permissions remain live-validation gaps. |
| Machine credential / build trust | API token stays in server secret store and is never sent to agent API. Site install/build runs with reduced environment but same OS user and filesystem privileges | accepted | high | local | A hostile or compromised same-user process can read host secrets; managed publication does not claim that boundary |
| Rendered Markdown pages (`prepare/markdown-page.ts`) | `.md` sources in static-mode publications render through the same parser and HTML allow-list as in-app cards, without bare-URL autolinking. The publication CSP permits `script-src 'self' https:` for built sites, so the allow-list is what keeps script out of a rendered page | ok | low | public |
| Publication card input (`src/publish/prepare/card-source.ts`, `src/schemas/publication.ts`) | Prepare accepts only `_content/**/<Name>.publication.card` (`card-source.ts:47-61`). It refuses a symlink at the card, its parent directories, the attach folder, and the source folder (`:66-99`, `:126-131`), and refuses a pubId claimed by more than one card (`:112-118`). The source root is exactly `<Name>.attach/static/` or the build output `<Name>.attach/project/dist` (`:120-137`, `prepare/core/prepare-publication.ts:65`) | mitigated | med | authed | The card is agent-writable request config; these checks keep prepare inside one declared folder and stop two cards from driving one binding. Audience and destination still need member approval |
| Edge manifest hygiene | Provenance/box identifiers stripped from everything edge-side (`manifest-edge.ts:10-12`) | ok | — | — |
| Pre-auth status oracle (pinned-site mode) | `handleSite` returns 404/410 for missing, disabled, revoked or expired publications before `authorizeViewer` runs (`pub-worker/src/site.ts:50-64`), so an unauthenticated requester holding a PubId can tell states apart. Matters only once Access-gated tiers are live (no Access vars are bound today). The access-log flood half of the old finding left with the legacy `/a/` route | gap | low | public | [pub-worker-preauth-oracle-and-log-flood](../../issues/code-quality/2026-07-31-pub-worker-preauth-oracle-and-log-flood.md) |
| Unconfigured Worker fails closed | Neither binding set: every request gets a 500 naming the misconfiguration, with no R2 read (`pub-worker/src/worker.ts`, `route`) | ok | low | public | |
| Revocation and serving state | The Worker re-reads the manifest per request and returns 410 for revoked, disabled, or expired publications (`site.ts:57-58`, `shared-site.ts:55-56`), and sends `Cache-Control: no-store` on every response (`pub-worker/src/headers.ts:41`), so revoked URLs do not serve from cache. The tombstone-first revoke and bundle deletion of the legacy flow are gone; serving state is the manifest status alone | ok | low | public | |
| Legacy flow removed | No box-side write path to R2, no ingestion bucket, no submissions endpoint, no per-publication connector secret remain; the Worker has no write routes | ok | — | — | Removes the former submission-intake and connector-token surface |

### 6b. Account lifecycle

Onboarding and recovery have their own threat shape: who can claim an
identity, and what happens when someone is locked out. The rows below
also appear in §1/§2/§8 where they belong structurally; they are
gathered here so the lifecycle reads as one story.

| Item | Detail | State | Sev | Reach |
|---|---|---|---|---|
| First-run setup | `POST /auth/setup` claims the owner account on a zero-user box; in-memory token, 15-min TTL, printed to server console, self-disabling (`setup-token.ts`) | accepted | high | public | The setup-token window (§1, §8.1) — provision the owner promptly |
| Invite onboarding | 32-byte single-use capability, 15-min TTL, SHA-256 at rest, throttled; `/auth/invite` (`auth-invite.ts`, `auth-capabilities.ts`) | ok | — | public | The credential itself is a §2 row |
| Open-invite email ownership | An open invite lets the holder claim any unclaimed email; pinning to a known email is the mitigation | accepted | med | public | Bearer-link tradeoff (§8.3); pre-positions the claimed email for later grants |
| Password change | `/auth/password` requires the current password, bumps `gen`, revokes other sessions (`auth-password-change.ts`) | ok | — | authed | |
| Member password reset (operator-issued) | Owner mints a 15-min single-use reset link for one Allowed-User member (`admin.createPasswordReset`, `68c5e537`); member redeems it at `/auth/reset-password` without exposing the new password to the owner; consuming it bumps `gen`, revoking the member's other sessions; eligibility (member role + still on `allowedEmails`) is re-checked at redemption | ok | — | public route, owner-only mint | Reuses the invite-capability store/guarantees (§2). Implements option 2 of [web-password-reset-account-recovery](../../issues/closed/features/2026-08-07-web-password-reset-account-recovery.md) |
| Recovery / reset | Members now self-serve via an operator-issued reset link (row above). Owner recovery is still host-side only: `bbx auth set-password`. Full email self-service reset was explicitly rejected (no outbound-mail identity); no MFA | accepted | med | local→owner | §8.2 — [web-password-reset-account-recovery](../../issues/closed/features/2026-08-07-web-password-reset-account-recovery.md) (resolution: implemented, option 2; option 3 rejected) |
| Member capability tier | A logged-in non-owner member reaches every non-`ownerProcedure` surface, including `scheduler.trigger` (member-level shell execution) and `drive`/`calendar.updateConfig` | gap | med | authed | Moot single-operator (fail-closed owner-only); a multi-member design decision — [member-level-writing-procedures](../../issues/code-quality/2026-08-07-member-level-writing-procedures.md) |

### 6c. iOS quick capture

| What | State | Severity | Reachability | Notes |
|---|---|---|---|---|
| App-group capture source, draft AAC segments and multipart bodies (`ios-app/BeeBox/Storage/QuickCaptureStore.swift`, `Services/VoiceNoteCoordinator.swift`, `Services/QuickCaptureUploadCoordinator.swift`) | mitigated | medium | local | Immutable local acceptance keeps box identity and bytes without credentials in the manifest. Protected-box files request complete protection; other files request protection until first authentication. Local protection upgrades survive pairing removal, and recovery rows hide protected words before unlock. Simulator checks verify policy requests; effective locked-device Data Protection remains a phone gate. Siri/App Intents refuse protected boxes even when the phone is unlocked; explicit main/share UI uses device authentication. Confirmed receipt removes the temporary multipart copy; original media remains for local playback until explicit deletion. Removed-pairing copies and interrupted drafts can be exported only by explicit foreground action through the OS share/file UI, behind their original protection gate; there is no automatic reassignment or new provider destination. |
| Retained source and acceptance ledger (`src/core/quick-capture/store.ts`, `source.ts`, `worker.ts`) | mitigated | medium | authed | Material is retained in a Git-backed source outside automatic inbox intake. Receipt ownership and stable IDs survive recovery; source refs pass shared namespace containment and real-path checks before reads or transcription updates. Supplied words and derived audio transcript are distinct. Save-only images/URLs/clippings do not start chat work. Source deletion removes active bytes and prevents replay; it does not erase prior Git history or already delivered messages. |
| Capture transcription and routing egress (`src/core/quick-capture/worker.ts`, `src/core/chat/routing/quick-chat-submit/submit.ts`) | mitigated | medium | authed | User-initiated audio is automatically sent to the box's configured transcription backend, then nonempty transcript or supplied words use existing Jev routing and the selected chat engine. Providers and per-box grants remain those in §3; this is a new trigger, not a new destination. Empty audio transcripts retain audio without automatic repeated paid transcription. Shared material is evidence, not authority; framing and prompt guidance do not contain prompt injection (§7a). |

## 7. Cross-cutting threats

Sections 1–6 inventory what exists. This section names threats that do
not reduce to any single row — the emergent risks of the architecture.
Three entries: prompt injection (7a), cross-box leakage on a shared host
(7b), and agent-written page code with the person's session (7c); add an
entry when another architecture-level threat earns one.

### 7a. Prompt injection via external content

**This is the most consequential security property of the system, and its
mitigations are thin. Stated plainly rather than reassured.**

beebox is, by design, an agent that (a) reads your private data,
(b) ingests untrusted external content, and (c) acts with no tool
allowlist under `bypassPermissions`. That is the lethal trifecta: content
authored by someone else, reaching the agent's context, can attempt to
steer the agent's full capability (§4 agent blast radius is the "what it
can do" half of this; this is the "who can trigger it" half).

**Attack surface — every channel by which outside content becomes agent
context:**

| Channel | Source | file:line |
|---|---|---|
| Email bodies + attachments | Gmail connector | `src/connectors/gmail/connector.ts` |
| Web clippings + frozen-page HTML | Chrome extension (`beebox-clerk`) | `beebox-clerk/src/platform/clerk-api.ts` |
| Calendar event content | Calendar connector (attendee-supplied titles/descriptions) | `src/connectors/google-calendar/connector.ts` |
| Image text (OCR/vision) | Scan-import + vision models — injection can hide *in a screenshot* | `src/services/scan-vision-claude/core.ts` |
| Voice transcripts | Transcription pipeline | `src/core/transcription/` |
| Card bodies generally | Any of the above lands as a card, and cards become agent context | `src/core/card-io.ts` |

**State: `gap` — high severity, largely unmitigated.** There is no tool
allowlist, no injection filter, no content-provenance boundary in agent
context. The controls that exist are indirect and deployment-shaped, not
containment:

- **Deployment model** — the audience is single-operator boxes; the
  blast radius is your own data, not other tenants'.
- **Connector schedules off by default** — no schedule pulls outside
  content into a fresh box until the operator enables it; the seeded
  retrospective and todo-review agents read only content already in the box ([schedules-off-by-default](../../issues/closed/features/2026-07-20-schedules-off-by-default.md)).
- **Human-in-the-loop on the few gated actions** — the publish flip and
  credential-writing `bbx auth` refuse to proceed unattended.
- **Ingest escaping is a display control, not an injection control** —
  clipped pages, PDF text and shared text are escaped so they cannot
  render as HTML or box tags (§4), but the agent still reads the same text.

Honest read: a determined injection that reaches the agent has the
agent's full shell/file capability, and nothing structural stops it. The
containment direction is [agent-containment-allowed-directories](../../issues/features/2026-07-20-agent-containment-allowed-directories.md);
until that lands, this is a real and accepted-by-deployment-model risk,
not a solved one.

### 7b. Cross-box leakage on a shared host

A host serves several boxes as one OS user: the hub spawns one `bbx serve`
child per box, and the boxholder's own machine typically runs more boxes
than a server does. Isolation is **env-level, not OS-level** (§5 process model, overview
"Threat model"): the hub strips cross-box credentials from each child's env,
and every box-scoped surface derives its box from the request scope, never
from caller input. A leak here is one box's confidential content reaching
another box's caller. Three channels, and what covers each:

| Channel | What a leak looks like | Control | Verified by |
|---|---|---|---|
| **A. Network** — a request carrying box A's credential (session cookie, agent bearer, mobile token) reaches box B's data, through B's scope or through A's scope with a path that climbs out | The recurring shape: a caller-supplied path-like input joined onto `boxRoot` without a containment helper (`boxRelativePath`, `containWithinBox`, `resolveContainedRef`, `resolveCardPath`, …) | Per-scope auth wall (`server-box-scope.ts`, §1) rejects A's credential on B; every path input in the route and tRPC inventory (§1) is bounded by a containment helper — must be **zero** exceptions | `test/scenarios/cross-box-probe.test.ts` (the regression anchor: box A's bearer against every read surface of box B); `schedules/cross-box-leak-scan` static sweep, weekly, hands off any new unbounded path input |
| **B. Filesystem** — a box process reads another box's files or shared host state directly | `~/.bbx-session-secret`, `~/.bbx-auth.json`, the machine secret store, the shared Google token, `~/.claude/projects/<encoded cwd>`, `/tmp/claude-<uid>/…` | **Accepted for now** as the env-level posture (§8), with a fix on the books — [cross-box-filesystem-isolation](../../issues/closed/features/2026-09-04-cross-box-filesystem-isolation.md): one OS user, files are readable by any same-user process. Compensations: 0600/0700 modes; per-cwd keying of transcripts and task output; `bbx secrets` refuses an agent asking about another box (`secrets-guard.ts`) | `schedules/cross-box-leak-scan` host audit (local, and production over SSH from the main checkout): modes, per-cwd keying maps each project dir to at most one box, no nested box roots, no undocumented file under `~/.config/beebox` / `~/.local/share/beebox` |
| **C. Inheritance** — a hub secret reaches a box child's env | `BBX_SESSION_SECRET` in a child process | Child-env allowlist (§2), whose credential entries come from `src/lib/credential-env.ts`. Fixed 2026-10-30: view metadata import gave box-authored view code the whole server environment; it now gets the agent allowlist. Fixed 2026-11-08: server-side Git children, including box hooks, get an allowlist. Open gap: box card schemas load inside the server process (§2) | `test/hub/supervisor.test.ts`; `test/credential-visibility/every-consumer.test.ts`; `test/lib/git/env.test.ts` |

**Findings of the 2026-09-03 scan** (state after this pass):

| Item | Where | State | Sev | Reach | Notes |
|---|---|---|---|---|---|
| `GET /api/task-output` read any host-tmp task output | `routes/api.ts:100` | fixed | med | authed | Was not box-scoped; now `isTaskOutputPathForBox` (`transcript-paths.ts:116`) requires this box's encoded-cwd segment, re-checked after `realpath`, regular files only. Previously the §1 "tracked privately" gap; disclosed here because the fix reveals it |
| `chatControl.reserveSession` accepted an unbounded `contextDir` | `trpc/routers/chat-control-procedures.ts:317`, `core/landmark/features.ts:67` | fixed | low | member | The directory was joined onto the box root without containment. Input now uses the shared `boxRelativePathSchema` (`core/landmark/nearest.ts:41`, which also replaced four duplicated inline refines and the raw `/api/chat/send` body's `contextDir`, `routes/chat-helpers.ts:69`); the core reader also refuses a dir outside the box |
| `files.summarize` accepted a relative `..` path | `trpc/routers/files.ts:30` | fixed | med | member | `normalizePath` contained only absolute inputs, so a relative path could resolve outside the box. Found by the probe; now every input goes through `containWithinBox` |
| `listSessionRoots` joined a history-file `contextDir` | `core/chat/session/history.ts:193` | fixed | low | local file | Source is the box's own history file, not a request; now resolved through `containedSessionCwd` — [listsessionroots-contextdir-no-containment](../../issues/closed/bugs/2026-08-26-listsessionroots-contextdir-no-containment.md) |
| Aggregated scheduler stderr | `~/.local/share/beebox/scheduler-stderr.log` (`schedule/scheduler.ts:36`) | accepted | low | local file | One file collects stderr from every box's scheduled runs; same-user readable like everything in channel B. The host audit reports it while it exists |
| Box paths and slugs in shared config | `~/.config/beebox/{hub,boxes}.json`, `~/.codex/config.toml` | ok | — | — | Not confidential: a box's existence and path is not its content |

**Scope of the claim.** Channel A is tested to zero and re-swept weekly,
with one stated residual: containment is string-level (`containWithinBox`)
at most read sinks, and only `views.resolveRef` re-checks after
`fs.realpath`. A symlink planted *inside* box A that points at box B would
carry A's credential to B's content through `files.summarize`,
`/api/image/*`, or the landmark feature reader. Planting it needs same-user
filesystem access to A, which already reads B directly (channel B), so it
is not a credential-only path; recorded as accepted rather than closed
(cross-model review, 2026-09-04). Channel B is not defended and is not
claimed to be; a determined same-user process reads what it likes. That is
accepted for now and tracked for a fix in
[cross-box-filesystem-isolation](../../issues/closed/features/2026-09-04-cross-box-filesystem-isolation.md)
(the agent-side half is
[agent-containment-allowed-directories](../../issues/features/2026-07-20-agent-containment-allowed-directories.md),
which shares the two-box fixture). Boxes also share one browser origin
(§4, accepted).

### 7c. Agent-written view and figure code runs with the person's session

Box agents write views (`src/views/*.tsx`) and figures (dapple and
other figure entries). Both run in the app's own page, same origin, with the
signed-in person's session cookie. Nothing isolates them: no iframe, no
separate origin, no capability token.

- **What they are handed.** Views and figures get the view file helpers
  (`src/frontend/src/hooks/useViewFileHelpers.ts`): read, `writeFile`,
  `appendFile`, `commitFile`, and `adapterFetch` (connected services, with
  keys the server adds). Figures get them as `figure.file`
  (`src/frontend/src/components/FigureView/view.tsx`).
- **What they can reach anyway.** Because the code runs in the page, it can
  call any in-wall route itself with `fetch`, whatever helpers it is given.
  The raw write route (`src/webapp/routes/api/register/files-write.ts`,
  `guard`) admits any path that resolves inside an underscore area and is
  not a card or a dotfile: `_content`, `_config`, `_tmp`, attach folders,
  and so on. Taking helpers away from figures (planned:
  `docs/implemented-plans/activity-log.md` Track A) is API hygiene, not enforcement.
- **Running tricks.** `runTrick` lets a view run a trick that names it (§1,
  `POST /<slug>/api/view-trick`). The browser's headers keep other websites out.
  They do not stop a program that already holds a credential for the box, which
  can forge them, and they do not tell one view from another: page code can name
  any view. The press check is in the page, so it guards against mistakes, not
  against hostile page code. Boxes on one host share an origin, so page code in
  one box can call another box that the same person can open.
- **Who writes the code.** The box's own agents, from the box's own
  instructions and content, so prompt injection (§7a) can reach it: a
  poisoned input that leads an agent to write a hostile view gets the
  person's in-wall abilities when the person opens it.
- **Mitigations.** Card files are not writable through the raw route, but
  page code can call the card API itself, so cards are reachable too; they
  only have to pass schema validation. Raw writes are uncommitted until a
  commit call, and Git history keeps prior versions of committed files.
  `.beebox/` and dotfiles are out of the raw route's reach.
- **Status.** accepted for now (boxholder, 2026-11-13: no hard block and no
  iframes yet), as a high priority to revisit. Narrowing view writes:
  [view-file-writes-too-broad](../../issues/decisions/2026-11-13-view-file-writes-too-broad.md).
  Isolating view and figure code:
  [isolate-view-and-figure-code](../../issues/decisions/2026-11-13-isolate-view-and-figure-code.md).

## 8. Accepted risks (roll-up)

Every `accepted` item, with its rationale:

1. **Setup-token window** — first-run setup is reachable unauthenticated
   until an owner exists; 15-min TTL + self-disabling route; provision
   promptly. (§1)
2. **No MFA; owner recovery is host-side** — members can now self-serve a
   forgotten password through an operator-issued reset link
   ([web-password-reset-account-recovery](../../issues/closed/features/2026-08-07-web-password-reset-account-recovery.md),
   implemented in `68c5e537`); the *owner's* own recovery is still
   `bbx auth set-password` on the host, and full email self-service reset
   was explicitly rejected (no outbound-mail identity). MFA/passkeys
   deferred. (§1, §6b)
3. **Open invites don't verify email ownership** — an explicit
   bearer-link tradeoff; pin the invite when the email is known, transmit
   through a trusted channel. Claiming an email pre-positions that
   account for later grants; the admin-UI warning is advisory. (§2)
4. **Shared broad-scope Google token** — one refresh token, full
   `gmail`/`calendar`/`drive` scopes, fleet-wide; per-box `googleServices`
   policy is application-enforced, not a hard boundary. Single-owner
   assumption; hardening direction in
   [google-auth-policy-proxy](../../issues/features/2026-07-28-google-auth-policy-proxy.md). (§2, §3)
5. **Agent blast radius** — `bypassPermissions`, no tool allowlist,
   arbitrary shell as the box user; the product's design. Containment
   direction: [agent-containment-allowed-directories](../../issues/features/2026-07-20-agent-containment-allowed-directories.md). (§4)
6. **Boxes share one origin** — same-origin browser reach between
   sibling boxes; accepted single-operator; server-side forgery blocked.
   (§4)
7. **The hub's own pages carry only `frame-ancestors`** — login and the box
   picker do not get the full CSP that a box's documents carry. (§4)
8. **Cross-process lock lease-steal** — inherent to lease locks; needs a
   >5-min mid-critical-section suspension against a sub-millisecond
   synchronous RMW; effectively unreachable on the server deploy path.
   Accepted 2026-07-21 over fencing-token CAS. (§4)
9. **Leak-scan blind spots + bundles-are-public** — members review the
   file summary and findings for first enablement/scope changes, but an
   already-approved scope permits immediate content refresh without
   snapshot approval; binaries and contextual appropriateness remain
   scan limitations. Public and secret-link content is fully readable by
   anyone who can reach its URL. (§6a)
10. **`secret`-tier publications are capability URLs** — unguessability
    (≥128-bit) is the entire access control. (§6a)
11. **Prompt injection is unmitigated by containment** — accepted for now
    on the strength of the single-operator deployment model, not because
    the agent is contained; see §7a. This is the roll-up's most important
    entry.

12. **Cross-box filesystem reach on a shared host** — one OS user, so a
   box process can read a sibling box's files and the shared host state
   (`~/.bbx-session-secret`, the machine secret store, `~/.claude/projects`,
   the aggregated `scheduler-stderr.log`), and a symlink it plants inside its
   own box is followed by string-contained read sinks. Env-level isolation is
   the posture for now — a per-box boundary is tracked in
   [cross-box-filesystem-isolation](../../issues/closed/features/2026-09-04-cross-box-filesystem-isolation.md);
   the network channel is tested to zero and re-swept weekly. (§7b)

13. **Box agents install distro packages as root** — through one validating
   sudo wrapper: distro sources only, additive only, no services, root jobs,
   privilege grants or setuid files. Distro maintainer scripts still run as
   root for a package an LLM chose, a `postinst` `setcap` goes undetected,
   and the install is host-wide. Accepted 2026-09-17 on the boxholder's
   judgment that distro packages are safe, over asking the boxholder for
   each install. (§5)

14. **Managed publication shares host trust with the box agent** — the
   Cloudflare API token stays in the server's machine secret store and is
   never returned by the box API, but box project install/build code runs
   under the same OS user and existing filesystem privileges. A reduced
   child environment is credential hygiene, not a sandbox. This is the
   accepted host trust boundary; member approval protects audience/destination
   changes, not each content update. Accepted 2026-09-24 in the
   [managed-site publishing plan](plans/publish-sites-admin.md). (§1, §2, §6a)

15. **Pages within one box share an origin** — JavaScript on one publication
   can access shared web storage and make same-origin requests to other paths
   on that box host, including a secret path whose PubId is known. CORS does
   not separate them, and the product adds no iframe. Accepted 2026-09-26 by
   the boxholder; publications within one box are mutually trusted. Separate
   boxes have separate hostnames. [Shared-host plan](plans/publish-shared-host-per-box.md).
   (§4, §6a)

16. **The box browser's dashboard runs on the box origin** — agent-browser's
   dashboard is third-party JavaScript with the person's beebox authority on
   that origin; a bug that renders browsed content as HTML would reach the
   box. Mitigated by React escaping, an exact pinned version reviewed at each
   bump, and a CSP limiting script to the dashboard's own files. Accepted
   2026-10-30 by the boxholder over a separate host name
   ([plan](plans/shared-browser.md#failure-modes)). (§1)

17. **Box browser pass residuals** — a live-update WebSocket opened with the
   pass stays open past the pass's hour, until Chrome exits 30 minutes after
   the agent's last browser command (and keeps the box awake meanwhile); the
   pass value can appear in the dashboard's activity feed; in dev it also
   reaches other `localhost` servers under the worktree path. Accepted
   2026-11-08 by the boxholder: the pass acts as the agent, whose bearer
   never expires, and the dev case is the developer's own machine
   ([plan](implemented-plans/agent-self-view.md#not-in-scope)). (§2)
18. **View and figure code runs with the person's session** — agent-written
   views and figures run in the app's page and can call the raw file routes
   (any non-card, non-dot file in the underscore areas) and other in-wall
   routes (cards through the card API), whatever helpers they are given.
   Accepted 2026-11-13 by the boxholder: no hard block and no iframes yet;
   a high priority to revisit; tracked by two issues. (§7c)

Not in this roll-up because no acceptance decision has been made — these
are **gaps**, tracked, awaiting fix or a decision: bind host being
override-able (`mitigated`, §5), deploy infra drift (§5), the
member-capability tier (§6b), Cloudflare Flexible SSL edge→origin
plaintext (§5), the connector secret-file modes (§2), and one
location-precise defect tracked privately (§1).
