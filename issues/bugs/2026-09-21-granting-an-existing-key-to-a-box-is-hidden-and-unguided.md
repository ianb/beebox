---
title: "Granting a key the system already holds is hidden, duplicating one is silent, and nothing says whether to grant server or agent"
workstream: unattached
area: beebox
labels: [admin, secrets, ui]
filed-by: agent
discovered-by: Ian
discovered-in: main — boxholder working in the admin Secrets section
priority: normal
---

Three complaints about one flow, from the boxholder:

> it's not obvious how to grant a key to a box that doesn't have it, but is
> available in the system. Also it's easy to add a key that's also available
> in the system, and no warning. And it's not clear if you should grant such a
> key to the server or agents.

## 1. The grant is behind a disclosure

`GrantExistingForm` sits inside `<details id="bbx-admin-secrets-advanced">`
labelled "Use a key another box already has"
(`beebox/src/frontend/src/components/admin/SecretsSection/view.tsx:90-93`). The
disclosure is closed by default and appears only when `grantable.length > 0`.

That placement was deliberate: the section's own comment says "granting is the
advanced, multi-box case, not the primary one"
(`SecretsSection.tsx:11`, `SecretsSection-grant.tsx:2`), and the primary case
— paste a key, have it work — is the top form. The boxholder now has several
boxes, so the case the design called advanced is the ordinary one, and the
form that does the right thing is the one folded away.

## 2. Adding a duplicate is silent

The add form (`SecretsSection-forms.tsx`) does not check the machine store for
the name being typed. A boxholder who does not find the grant disclosure will
paste the same provider key again under the same name, and nothing says the
system already holds it. The result is two custodies of one credential:
rotating it in one place leaves the other stale, and the access log splits.

The form already does adjacent work — it suggests a known name when the typed
one matches nothing (`SecretsSection-forms.tsx`, the `suggestion` path), so
the machinery to compare against known names is present. The missing piece is
the opposite direction: the name IS known, elsewhere.

## 3. Server versus agent is a real decision with no guidance at the point of choice

The grant form offers exactly two options, labelled
(`SecretsSection-grant.tsx:83-85`):

- `server — connectors only, never disclosed to the agent`
- `agent — box code may resolve the value at call time`

The rule behind them is in `core/secrets/resolve.ts:9-14`: `server` is asserted
by connector code inside a server process; `agent` is asserted by anything
resolving on behalf of box-authored code, and an `agent` grant includes server
access. So `agent` is strictly wider, and the comment is explicit that nothing
enforces the assertion below the call — it is "a legibility and blast-radius
boundary, not a wall".

What the boxholder cannot tell from the two labels is which one THIS key needs,
which depends on what will consume it: a connector wants `server`; a trick or
box-authored code wants `agent`. Nothing in the form knows which, though the
system does have the information in places — the format and guide registries
(`core/secrets/format-registry.ts`, `guide-registry.ts`) describe what each
known name is for, and declared uses exist (`SecretsSection-uses.tsx`).

## Why this is one issue

All three are the same gap: the form treats a key as a value to store, while
the boxholder is deciding about a credential that already exists somewhere in
their system. Fixing the duplicate warning without surfacing the grant just
tells them they are stuck; surfacing the grant without answering server-versus
-agent moves the confusion one step later.

Related: [the add form hides the names that work](../closed/features/2026-09-09-secrets-add-form-hides-the-names-that-work.md)
solved the neighboring problem (which names the system recognizes) in the
same form; its approach is the obvious prior art.

## Partly addressed (2026-09-25, worktree-admin-structure)

Complaint 1 is addressed: the grant form is no longer behind a disclosure. The
"This box" view lists the box's keys as collapsed rows, then "Add a key to
this box" with the grant picker first (when the machine has something to
grant) and the new-key service picker second.

Complaints 2 (no warning when adding a name the machine already holds) and 3
(no guidance on server versus agent access) are still open.

## Re-encounter (2026-11-13)

The boxholder wanted to give a production box keys the machine already held (OpenAI, Gemini, OpenRouter): "I couldn't find any way to bring them from the system into the individual box." An agent made the grants with `bbx engine secrets grant` over ssh instead.

The disclosure from section 1 is gone, but on production the form never renders. Production runs per-box units: each box process reads its own copy of the store, exported from the master by `bbx engine secrets export-box`. `machineView` (`beebox/src/webapp/trpc/routers/secrets.ts`) lists that copy, so it holds only the box's own grants. `grantableSecrets` is then empty, and `view.tsx` hides `GrantExistingForm`. The page offers only "Add a new key", which pastes a duplicate value.

A grant made on the master does not reach the box either. Only `deploy/add-box.sh` refreshes the box's copy. `bbx engine secrets grant` changed the master and reported success, and the box still resolved one secret. The agent then re-exported the box's copy by hand, following the steps in `add-box.sh`.

On a unit host the box UI therefore has no grant path. The CLI grant needs a manual re-export that nothing tells the operator to run.

The `normal` priority may be stale after this report.

## Update 2026-12-26

Complaints 2 and 3 are fixed.

- Complaint 2 was worse than section 2 says. The store keeps one value for each
  name, so adding a name that another box uses did not make a second copy. It
  replaced the key for every box, with no warning. The form now says which boxes
  use the key and how to use the stored one, and the button reads "Replace the
  key and verify".
- Complaint 3: the grant form says in plain words what each access level lets
  happen, and starts at the level that the box's agent asked for
  (`beebox/src/frontend/src/components/admin/SecretsSection/access.tsx`).

What remains is the 2026-11-13 report: on a server that runs each box as its own
system user, a box's page cannot see or grant the keys that the server holds.
The page now says this and names the two commands to run.

**Question for the boxholder (2026-12-26).** The production server keeps one main
list of keys, and each box has its own copy with only the keys it was given.
Should there be a page where you give a box a key from the main list? On
2026-10-24 you chose no page for now, "(b) if the operator's grant workflow turns
out to need a page"
([question 9](../../beebox/docs/implemented-plans/per-box-units.md)); the
2026-11-13 report suggests that it does.

- With the page: you open it on the server's own address, pick a key and a box,
  and the box can use the key. It is a new part of the hub (the process in front
  of all boxes), which would then be able to change every box's keys from the
  web. That needs a security review.
- Without it: you, or an agent with server access, run `bbx engine secrets grant`
  and then `deploy/add-box.sh`. The box's page now says so.

Lean: no page. Make `grant` refresh the box's copy itself, so that it is one
command.

## Changed 2026-12-26

The agent took the lean above: no page, one command. `bbx engine secrets grant` and `revoke`
run as root now also update the box's own copy of its keys, and Admin names the command.
Without root the command changes the main list, prints the command that finishes, and fails.

Left:

- See it work once on the server. The change from root to the box's account was only simulated.
- `bbx engine secrets set`, `rm` and `copy-grants` do not update the boxes' copies, so a
  changed key reaches a box only when it is granted again.

## Changed 2026-12-27

`bbx engine secrets set`, `rm` and `copy-grants` run as root now also update the copy of
each box they reach. Without root they change nothing when a box's copy must follow, and
print the root command. A change to one key no longer replaces a value or access level that
the box saved on its own Admin page for another key.

Left: see it work once on the server. The change of account was only simulated.
