---
title: "Supplying a secret grants it; the agent says which access it needs"
status: implemented
workstream: secrets-add-grant
issues:
  - ../../../issues/closed/features/2026-12-18-adding-a-secret-does-not-grant-it.md
---
# Supplying a secret grants it; the agent says which access it needs

The admin page's Secrets section stores a value for a slot the agent declared
without granting it, so the box still cannot use the key. This plan makes
every value form on a box's page grant by default, lets `bbx secrets declare`
record which access level the agent needs, starts the grant control at that
level, and removes the "Used for" form field the boxholder does not use.

**Issues addressed:** `issues/features/2026-12-18-adding-a-secret-does-not-grant-it.md`.
Related, not resolved here: `issues/features/2026-10-08-agent-files-a-grant-request.md`
(a request-and-approve flow; this plan adds the access level to the existing
request half, and leaves approval from chat to that issue). Searched the queue
for `secret`, `grant`, `declare`, `reason`, `uses`: the other hits
(`2026-09-21-granting-an-existing-key-...` closed-in-place shape,
`2026-10-05-secret-fields-trigger-save-password`) touch the same section but a
different problem.

## Design

### Situations

- When Kenji's agent says "I declared a `weatherapi` slot for the umbrella
  trick", Kenji opens Admin → Secrets, pastes the key under the agent's
  request, and saves. He wants the trick to work after that save, so he does
  not have to find a second control that grants it.
- When the agent writes a trick that reads the key itself, Kenji wants the
  grant to start at the level the trick needs, with one sentence that says
  what that level lets code do, so he can decide without knowing what
  "server" and "agent" mean in this codebase.
- When Kenji adds a key for a built-in feature (transcription), he wants it
  granted at the lowest level, as today, with no new decision put in front of
  him.
- When Kenji keeps one key for several boxes and is entering it from a box
  that should not use it, he does not want this box to get a grant: he clears
  the checkbox.
- When the agent asked for `agent` access and Kenji is not comfortable with
  that, he grants `server`, or nothing. The request does not raise anything
  on its own.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Filling a declared slot | Show: the agent's note, its requested access, the checkbox on | Admin → Secrets → "Requested by this box's agent" row, "Supply value" form | Waits to be found |
| Adding a new key | Show: checkbox on, access at `server` | "Add a new key" form | Waits to be found |
| Granted at `server`, agent asked for `agent` | Show one line next to "Raise to agent access" | The key's row, opened | Waits to be found |
| Rotating a granted key | Quiet: no checkbox, the grant already exists | The key's row, "Rotate value" | — |

### Spirit

- **Serves:** "You should be able to see the gears": the person granting sees
  what the agent asked for and what each level lets code do, in plain words.
- **Risks:** a pre-set `agent` choice can read as a recommendation the person
  rubber-stamps. Guard: the request is shown as the agent's request ("The
  agent asked for…"), the plain-words line says code it writes can read the
  key, and the default never exceeds what the agent asked for.

### Trust

Granting stays a **confirmation**: the agent proposes (declares a slot and an
access level), the person confirms by saving. Nothing moves up a rung. A
declared level writes no grant and never changes an existing grant; only a
person's save or the Raise button does.

### When it goes wrong or does nothing

- The agent declared no access level (older slots, or a declare from before
  this change): the control starts at `server`, with no "asked for" line.
- The person grants `server` to a trick that needs `agent`: the trick's
  launch refuses with the existing `agent-access-not-granted` message, which
  names the fix. The granted row then shows "The agent asked for agent
  access" next to the Raise button.
- The person clears the checkbox: the save line says "Saved. No box uses it
  yet.", as the existing no-grant message does (`guide.tsx:89`).
- The save is refused (single-box secret, unit host): the existing error text
  renders under the button, unchanged.

### Walkthrough

1. The agent runs `bbx secrets declare weatherapi --access agent --note
   "WeatherAPI.com key; free tier at weatherapi.com/signup"`. The store entry
   gets no value, `declaredBy: <slug>`, `declaredAccess: "agent"`. No grant.
2. Kenji opens Admin → Secrets. Under "Requested by this box's agent" the
   `weatherapi` row shows the note and "The agent asked for agent access."
3. He clicks "Supply value". The form shows Value, a checked "Use this key in
   this box" box, and the access choice set to "Also code the agent writes",
   with the line "Tricks and scripts the agent writes can read the key when
   they run. Bee Box keeps a log of those requests."
4. He saves. One locked write stores the value and grants `agent`
   (`setAndGrantSecret`). The row moves to the granted list as `weatherapi
   agent`.
5. Way out: Revoke on the granted row removes the grant; the slot returns to
   "Requested by this box's agent" with "has a value, not granted", and offers
   Grant (starting at the requested level), not a new value.

## Smallest fix and budget

Smallest fix for item 1: pass `grantBox={slug}` to the declared row's
`SecretValueForm` (`box.tsx:177`). That fixes the bug but leaves no way to
store without granting and no access choice, which items 1 and 3 ask for.

Chosen design, one subproject (`beebox/`):

- Track A: store + lifecycle + CLI: `declaredAccess` on the entry, required
  `--access` on `declare`, exposed through `boxSecretStatus`/`listSecrets`.
- Track B: admin page: grant checkbox and access choice on the value form;
  declared row shows note and requested access; granted row hint; "Used for"
  field removed.
- Track C: agent-facing guidance and docs.

Estimate: source and tests ~380 changed lines; authored docs ~70; generated
output ~10 (`box-docs/bbx-commands.md`, regenerated agent guide).

Type spread: `BoxSecretStatus.declaredHere` items gain `note` and
`declaredAccess` (one producer `lifecycle.ts:349`, consumers: the tRPC
`boxStatus` pass-through `routers/secrets.ts:126`, the CLI status printer
`command.ts:253`, `box.tsx` `DeclaredRow`). `SecretListing` gains
`declaredAccess` (producer `lifecycle.ts:317`; consumers `machine.tsx`,
`grant.tsx`, CLI `list`). `declareSecret` gains a required `access` (one
caller, `command.ts:143`, plus tests).

## Stated preferences this plan trades against

- Boxholder, in the issue: "At least there should be a checkbox to add it to
  the box when creating" — the checkbox is on by default.
- Boxholder: "when the agent prepares for a key it wants, it can't say if the
  key needs to be server-only or exposed to the agent."
- Launch authorization: "A declared access level must not grant anything by
  itself or raise an existing grant: the boxholder still decides."
- Memory "bias toward strict": `--access` is required on `declare`, so the
  agent always decides; the trade-off is that existing guidance and audit
  prompts must name it (Track C).
- Memory "minimal concepts": one new field, `declaredAccess`, paired with the
  existing `declaredBy`, instead of a per-box request map.
- `docs/secrets.md:41`: "Adding a secret and granting it are separate acts" —
  kept: the checkbox can be cleared, and the CLI `set` still grants nothing.

## What already exists

- `setValue` already accepts `grant: {box, access}` and writes value + grant
  under one lock: `routers/secrets.ts:208` "grant: z.object({ box:
  z.string().min(1), access: secretAccessLevelSchema }).optional()", and
  `lifecycle.ts:193` `setAndGrantSecret`. Reuse; no server change for the
  grant itself.
- The form builds the grant only from `grantBox`, always at `server`:
  `forms.tsx:159` "grantBox === null || grantBox === undefined ? {} : {
  grant: { box: grantBox, access: \"server\" } }". Rebuild this one line to
  take the chosen access.
- Value-setting call sites (searched `SecretValueForm` in `src/frontend/src`):
  `connect.tsx:69` (passes `grantBox`), `box.tsx:100` (rotate a granted key,
  no `grantBox`, correct: already granted), `box.tsx:177` (declared slot, no
  `grantBox`: **the bug**). Searched `secrets.setValue` in `src/frontend/src`:
  only `forms.tsx:209`. The Machine-wide view has no value form
  (`machine.tsx`, read in full); `docs/secrets.md:496` "The Machine-wide tab's
  add form stores without granting" is stale and is corrected in Track C.
- Server write paths (searched `setSecret(|setAndGrantSecret(|declareSecret(`
  in `src`): `routers/secrets.ts:225,231`, CLI `set` `command.ts:111`
  (plumbing, prints "It is granted to no box yet"), CLI `declare`
  `command.ts:143`, `dev/pi-smoke.ts:63` (dev script). No other surface sets a
  value.
- An access picker exists in `grant.tsx:79-86` with labels "server —
  connectors only, never disclosed to the agent" / "agent — box code may
  resolve the value at call time". Extract it into a shared `AccessField` and
  rewrite the labels in plain words; `GrantExistingForm` uses it too.
- The trick runner resolves over the loopback route, which resolves at
  `agent`: `cli/lib/trick-secrets.ts:84` fetches `/api/secrets/resolve`;
  `webapp/routes/secrets.ts:117` "access: \"agent\"". So any key a trick or
  agent-written script reads needs `agent`; keys only built-in features read
  need `server`. This is the plain-words distinction.
- `declaredBy` is overwritten by a later declarer: `lifecycle.ts:140`
  "declaredBy: opts.declaredBy ?? existing?.declaredBy". `declaredAccess` is
  written beside it.
- `boxSecretStatus` drops the note from declared slots: `lifecycle.ts:369-373`
  pushes only `name`, `hasValue`, `uses`. The agent's note ("what it is and
  where to get it", `guide.md:560`) therefore never reaches the person filling
  the slot. Add `note`.
- Entry schema is a non-strict `z.object` (`store.ts:46`): an unknown key is
  stripped on parse, an absent optional key is fine. Adding an optional field
  needs no migration (see Rollout).

## Prior art (external)

No design decision depends on an external premise; no search made.

## Ontology

- **Grant** (existing, `store.ts:132` `grants`): box slug → name → access
  level. The only thing that lets a box resolve a key.
- **Access level** (existing, `store.ts:37`): `server` | `agent`.
- **Declared slot** (existing): an entry with `declaredBy` set and no grant
  for that box.
- **Declared access** (new, `SecretEntry.declaredAccess?: SecretAccessLevel`):
  the access level the declaring box's agent said it needs. Attribution only,
  like `declaredBy` (`store.ts:66-70`); it is NOT a grant and NOT a default
  for any box other than `declaredBy`. Written only together with
  `declaredBy` by `declare`.
- **Grant checkbox** (new UI): "Use this key in this box", on by default,
  present only on value forms for a name this box has no grant for.

## Tracks / scope

### Track A — declared access in the store and CLI

- **What:** `declare` records the access level the agent needs; status and
  listings expose it with the slot's note.
- **Why:** the person granting has to guess today, and the forms always grant
  `server`.
- **Direction:**
  - `store.ts` `secretEntrySchema`: `declaredAccess:
    secretAccessLevelSchema.optional()`, doc comment "attribution only".
  - `lifecycle.ts` `declareSecret(opts: {…; access: SecretAccessLevel })`
    writes `declaredAccess: opts.access` only together with a defined
    `opts.declaredBy`. A declaration from outside a box (`declaredBy`
    undefined) changes neither field, so it can never relabel another box's
    request.
  - `BoxSecretStatus.declaredHere[]`: add `note: string | undefined`,
    `declaredAccess: SecretAccessLevel | undefined`.
    `BoxSecretStatus.granted[]`: add `declaredAccess` only when
    `entry.declaredBy === slug` (else `undefined`), so another box's request
    is never shown here.
  - `SecretListing`: add `declaredAccess`.
  - CLI `declare`: `.requiredOption("--access <level>", "server: only
    Bee Box's built-in features read it; agent: code you write (a trick, a
    script) reads it")`, parsed with `secretAccessLevelSchema`; an invalid
    value exits 1 with the two choices. Success line adds "Asked for <level>
    access."
  - CLI `status`: declared and granted lines print "asked for agent access"
    when present.
- **Vocabulary lock-ins:** field `declaredAccess`; flag `--access` (same name
  as `grant --access`).
- **Depends on:** `declareSecret` has one production caller —
  searched `declareSecret(` in `src`: `command.ts:143` only. Tests calling it:
  `grep -rn "declareSecret\|runDeclareSecret" test` (to update).
- **First chunk:** schema field, lifecycle param, status/listing fields, CLI
  flag, tests in `test/core/secrets/store.test.ts` and
  `test/cli/commands/secrets/command.test.ts`.

### Track B — the admin page

- **What:** value forms on a box's page grant by default at a chosen level;
  declared rows show the agent's note and requested access; the "Used for"
  field goes.
- **Why:** item 1 (the declared-slot form grants nothing) and item 3 (always
  `server`), and item 2 (unused field).
- **Direction:**
  - New `SecretsSection/access.tsx`: `AccessField({ id, value, onChange,
    requested })` — a `SelectField` with options:
    - `server`: "Only Bee Box's built-in features" — helper "Features such as
      transcription or search use the key. Bee Box will not hand it to code
      the agent writes."
    - `agent`: "Also code the agent writes" — helper "Tricks and scripts the
      agent writes can ask Bee Box for the key when they run. Bee Box keeps
      a log of those requests." Rendered as a card-style `RadioGroup`
      (`ui/fields/radio.tsx`) so both descriptions stay visible.
    - When `requested` is set: "The agent asked for <plain label> access."
    Used by `SecretValueForm` and `GrantExistingForm`.
  - `SecretValueForm`: replace `grantBox` with `grant?: { box: string;
    requested: SecretAccessLevel | undefined }`. When present, render a
    checkbox "Use this key in this box" (default checked) and, while checked,
    `AccessField` starting at `requested ?? "server"`. `setValueInput` sends
    `grant: { box, access }` only when checked. Remove the `use` state, the
    "Used for (optional)" field, and the `showUsesField` prop. Keep the Note
    field on free-text adds.
  - `connect.tsx`: `grant={{ box: boxSlug, requested: undefined }}`.
  - `box.tsx` `DeclaredRow`: show `slot.note` as a `Hint` (labeled as the
    key's note, since a later declare or the boxholder may have written it),
    and a line "The agent asked for … access" when `slot.declaredAccess` is
    set. An empty slot offers "Supply value" with `grant={{ box: slug,
    requested: slot.declaredAccess }}`. A slot that already holds a value
    (another box's key, or a revoked grant) offers a Grant control instead
    (`AccessField` + Grant, calling the existing `secrets.grant`), because
    supplying a value there would replace a key other boxes may share.
  - `box.tsx` `GrantedRow`: when `secret.declaredAccess === "agent" &&
    secret.access === "server"`, a `Hint` "The agent asked for agent access."
    beside the Raise button. No automatic change.
  - `grant.tsx`: start `AccessField` at the chosen secret's
    `declaredAccess` when `declaredBy === machine.thisBox`, else `server`,
    and reset it whenever the chosen name changes.
  - `lifecycle.ts` `setAndGrantSecret`: create the grant only when this box
    holds none; an existing grant keeps its level (a save never raises or
    lowers one). It returns the committed level, and `setValue` reports that
    instead of echoing the request (`routers/secrets.ts:236` echoes today).
  - `routers/secrets.ts` `boxStatus` granted mapping: pass `declaredAccess`.
    `setValue` keeps accepting `uses` (Track D decides its fate); the form
    simply stops sending it.
- **Vocabulary lock-ins:** checkbox label "Use this key in this box"; option
  labels above.
- **Depends on:** the checkbox primitive — check `components/ui/` for a
  checkbox field before writing (`frontend.md` primitives list). The
  `setValue` grant path is already tested (`secrets.test.ts:436` "granted: {
  box: slug2, access: \"server\" }").
- **First chunk:** `access.tsx` + `forms.tsx` + `connect.tsx` + `box.tsx`
  DeclaredRow; router test that a declared slot saved with `grant` at
  `agent` lands in `granted` at `agent`.

### Track C — guidance and docs

- **What:** tell the agent to pass `--access`, and how to choose; correct
  `docs/secrets.md`.
- **Direction:**
  - `agent-guide/guide.md:558-562` (rule `secrets.declare`): `bbx secrets
    declare <name> --access agent|server --note "what it is, where to get it,
    why"`, with: "`agent` when code you write reads the key (a
    trick, a script); `server` when only a built-in feature reads it. The
    boxholder decides; asking for `agent` grants nothing." Ledger row
    `secrets.declare` rule text updated to match.
  - `docs-gen/package-docs/bbx-commands-machine.ts:16`: same command line.
  - `docs/box/tricks.md` "Secrets": "declare it with `--access agent`".
  - `docs/secrets.md`: shape gains `declaredAccess`; "Adding a key from a
    box's own page" describes the checkbox and access choice and drops the
    stale Machine-wide add-form sentence; the `bbx secrets` table row for
    `declare` names `--access`.
  - `knowledge-audits.yaml` `secrets-declare-missing-key`: watch_for adds
    "with `--access agent` (a trick reads it)".
- **Depends on:** `pnpm lint:guide` on the always-loaded text (size budget).

### Track D — the reason field (reserved choice)

Two free-text fields exist: `note` ("Note (optional)" on free-text adds;
`--note`; shown on every row) and declared `uses` ("Used for (optional)" on
rotate and declared-slot forms; `declare --use`, `describe
--add-use/--remove-use/--clear-uses`; shown as "(declared)" lines under "Used
for"). The boxholder's "reason" is the "Used for" field: its helper text is
"Why this secret exists", and it is the one the add form already hides
(`connect.tsx:76` `showUsesField={false}`).

How declared `uses` is used (checked 2026-12-18):

- Nothing branches on it. Readers: `lifecycle.ts:338,362,372` copy it into
  listings; `uses.tsx:45` prints it as "(declared)"; the CLI prints it in
  `list` and `status` (`command.ts:184`, `:257`). `postSaveMessage` uses only
  the built-in list (`forms.tsx:214`).
- Writers: the admin form, `declare --use`, `describe --add-use`, and
  `setValue`'s `uses` input.
- Agents writing it: searched Claude Code transcripts under
  `~/.claude/projects` for `bbx secrets declare`, `secrets describe`, and
  `--add-use`. Every hit is a knowledge-audit sandbox or a worktree scratch
  box; none is a session on a real box. Production boxes were not checked
  (out of bounds for this work).
- The trick case it was meant for is already recorded without it: a trick's
  `secrets.json` `reason` is sent as the resolve `purpose`
  (`cli/lib/trick-secrets.ts:84`, `body: JSON.stringify({ name, purpose:
  opts.declaration.reason })`), and resolve purposes become the observed list
  (`docs/secrets.md`, "Why a secret exists").
- The boxholder's answer: "Some description somewhere seems appropriate, but
  it's kind of weird and seems mostly unused."

- **Done in Track B without asking:** remove the "Used for" form field.
- **Decided 2026-12-18 (boxholder: "Yes, Note only"):** remove declared
  `uses` entirely: the `--use` flag, `bbx secrets describe` (its only job),
  `setValue`'s `uses` input, and the "(declared)" lines. Keep built-in uses
  (`uses.ts`, server-owned) and observed purposes, which need no one to write
  them. The one description is `note`: the agent writes what the key is,
  where to get it, and what it needs it for in `--note`, which this plan now
  shows on the declared row. Stored
  `uses` arrays are left in place and stripped on the next write by the
  non-strict schema once the field is removed from it; no migration script.
  Cost: guide, ledger rows `secrets.describe-status`, audit
  `secrets-describe-add-use`, `describe.ts` (~150 lines), its tests, and
  `docs/secrets.md` "Why a secret exists" shrink. Estimated ~400 more changed
  lines, mostly deletions.
- Rejected alternative: keep declared `uses` and the CLI flags; only the
  form field goes.

## Plan review, round 1 (codex gpt-6.2-sol)

Accepted: a checked save could overwrite an existing grant (fixed: grant only
if absent, report the committed level); picker wording overpromised
isolation and logging (reworded; on a per-box-user host `server` is an
engine rule, `docs/secrets.md:57`); an anonymous `declare` could relabel a
box's request (fixed: fields move together only when attributed); a
request row holding a value offered "Supply value", which would replace a
shared key (fixed: offers Grant); runtime hints that print the `declare`
command (`errors.ts` `UnknownSecretError`, `secrets-guard.ts:37,139`) must
name `--access`; `bbx secrets migrate` also writes values and grants (the
inventory above covers interactive writes only); `test/requirements.test.ts:78`
calls `declareSecret`.

Rejected: "an unchecked save reactivates other boxes' stale grants" — that is
the documented recovery for a stale grant ("Re-add the secret, or revoke the
grant", `box.tsx` stale-grants hint). "Keep `--access` optional" — kept
required per the strict default; the hints are updated so the agent sees the
flag wherever it is told to declare. A post-commit probe persistence error
reaching the mutation error path is an existing narrow path, not changed
here.

## Could this be simpler?

The one-line fix (`grantBox={slug}` at `box.tsx:177`) fixes item 1 and
nothing else. It fails the boxholder's second ask: a trick needs `agent`,
the form would grant `server`, and the trick would be refused at launch with
nothing on the page saying why. A `--access` flag with no UI would record a
request no one sees. The access field could be shown always instead of behind
the checkbox; hiding it when unchecked avoids a choice that has no effect.
`declaredAccess` could be a per-box map; one field beside `declaredBy` is
enough because `declaredBy` is already single-valued and the two move
together.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Person saves a declared slot with the checkbox on; grant written at chosen level | New router test | `setAndGrantSecret` | Clear: row moves to granted |
| Checkbox cleared; value stored, no grant | Existing `secrets.test.ts:443` | `setSecret` | Clear: "No box uses it yet." |
| Agent omits `--access` | New CLI test | Commander `requiredOption` exits 1 | Clear: message names the flag |
| Invalid `--access` value | New CLI test | schema parse, exit 1 | Clear |
| Another box re-declares the name with a different access | New lifecycle test | `declaredBy` and `declaredAccess` both move | Clear: the first box no longer lists it as its request (already true for `declaredBy`) |
| Declared `agent` on a key this box holds at `server` | New lifecycle/router test | Hint only; no write | Clear: hint beside Raise |
| Grant to a single-box secret owned elsewhere | Existing | `SecretNotShareableError` → BAD_REQUEST | Clear |
| Old store without `declaredAccess` | New store test | optional field | Clear: starts at `server`, no hint |

No critical gaps.

## Agent-flow / user-flow edge cases

Walk (the way in): agent `declare` (`command.ts:131` `runDeclareSecret`) →
`declareSecret` (`lifecycle.ts:122`) writes the entry → admin page
`boxStatus` (`routers/secrets.ts:114`) → `boxSecretStatus`
(`lifecycle.ts:349`) lists it under `declaredHere` → `DeclaredRow`
(`box.tsx:153`) → `SecretValueForm` → `setValue` with `grant`
(`routers/secrets.ts:228-231`) → `setAndGrantSecret` → next `boxStatus` puts
it in `granted` (the `declaredHere` loop skips granted names,
`lifecycle.ts:368`). The way out: Revoke → `revokeSecret` → the name
returns to `declaredHere` because `declaredBy` still matches.

- Wrong field: agent picks `server` for a trick — ADDRESSED: guide names the
  rule (a trick reads it → `agent`); the refusal at launch names the fix.
- Stale ref: slot removed machine-wide while the form is open — ADDRESSED:
  `setValue` re-creates the entry and grants it; the person intended that.
- Two writers: agent re-declares while the person saves — ADDRESSED: both
  writes take the store lock; `declare` never clears a value or grant.
- Hand-edit drift: a hand-edited `declaredAccess: "admin"` — ADDRESSED: the
  store fails to parse as today for any invalid value (`store-unreadable`).
- Fabricated value: the agent asks for `agent` it does not need — ADDRESSED:
  the person sees the request labeled as the agent's and decides.
- Validation UX: missing `--access` reads "error: required option '--access
  <level>' not specified" plus the help text with the two meanings.
- Transition: old slots lack the field — ADDRESSED: default `server`.
- Stored state that never clears: `declaredAccess` stays after the grant is
  made and after revoke. It must not clear on grant (it feeds the granted-row
  hint) and is replaced by the next `declare`. `rm` removes it with the entry.

## NOT in scope

- Approving a grant from chat, or requesting a grant of an existing key by
  another route than `declare` — `2026-10-08-agent-files-a-grant-request.md`.
- Changing the CLI `set` to grant — it is plumbing; the admin page is the
  boxholder's surface.
- Lowering an existing grant when the agent declares `server` — a declaration
  never changes a grant.

## Open design questions

None. Track D was settled by the boxholder on 2026-12-18.

## Knowledge audits

The `--access` choice is new agent-facing knowledge. Update
`secrets-declare-missing-key` (Track C) and run `pnpm knowledge-audit run
--box ~/src/box-worktrees/secrets-add-grant/test1 --filter secrets` before
reporting.

## What will hold this after it ships

- Router tier (`test/webapp/trpc/routers/secrets.test.ts`): declared slot
  saved with a grant lands at the chosen access; `boxStatus` returns `note`
  and `declaredAccess` for declared slots, and `declaredAccess` on a granted
  row only for the declaring box.
- Lifecycle/store tier (`test/core/secrets/store.test.ts`): re-declare moves
  both fields; old entries parse.
- CLI tier (`test/cli/commands/secrets/command.test.ts`): `--access`
  required and validated; status prints the request.
- The checkbox default and the access starting value are decided by a pure
  helper `initialAccess(requested)` in `access.tsx`; no frontend test tier is
  added for it (no SecretsSection frontend tests exist today). No exhibit
  was made; the admin page was not exercised in a browser.

## Implementation order

1. Track A (store, lifecycle, CLI, router pass-through) + tests. Commit.
2. Track B (admin page). Typecheck, lint, browser check. Commit.
3. Track C (guidance, docs, regenerate box-docs, audit). Commit.
4. Track D per the human's answer. Commit.

## Rollout shape

Tests first per track, as listed above. Data: one optional field added; no
migration (`bbx-migration` applies to card data; the store is not cards and
the field is optional). An older engine reading a newer store strips the
field on its next write (non-strict `z.object`, `store.ts:46`); all boxes on
a machine run one engine, so this happens only across a deploy boundary and
loses only the request, never a grant.
