---
title: "Supplying a secret does not grant it to the box; drop the reason field; let the agent say which access it needs"
workstream: secrets-add-grant
area: beebox
labels: [secrets, admin]
discovered-by: Ian
resolution: implemented
---

**Closed (implemented, 2026-12-18):** Resolved by fa47dbd6e and follow-ups: supplying a value grants it; declared uses field removed; bbx secrets declare --access added. Admin UI not browser-verified.

Three problems with adding a secret, reported by the boxholder.

## 1. A supplied key is not granted to the box

The boxholder added a key and the box still could not use it. Adding and
granting are separate acts by design ([secrets.md](../../../beebox/docs/secrets.md)),
but the admin page does not offer the grant where the person supplies the
value.

One path found in the code: when the agent has declared a slot, the admin page
shows it with a "Supply value" button
(`beebox/src/frontend/src/components/admin/SecretsSection/box.tsx`, the slot
row). That form is `SecretValueForm` with no `grantBox`, so saving stores the
value and the row then reads "has a value, not granted". The "Add a new key"
form (`connect.tsx`) does pass `grantBox` and grants at `server` access. Other
paths were not checked.

Wanted, at the least: a checkbox on the form, on by default, that grants the
key to this box when the value is saved.

## 2. The reason field is not used

The form has "Note (optional)" and "Used for (optional)"
(`SecretsSection/forms.tsx`); the store keeps `note` and a `uses` list of
declared reasons. The boxholder's report: the reason never gets used, so the
field can go. To settle: which of the two fields he means, and how far removal
goes (the form field only, or also `uses`, `bbx secrets describe --add-use`,
and `declare --use`). The observed `purposes` list is recorded by real
resolves and is separate.

## 3. The agent cannot say which access a key needs

`bbx secrets declare <name>` takes `--note`, `--format-hint` and `--use`
(`beebox/src/cli/commands/secrets/command.ts`). It has no way to say whether
the key must be resolvable by agent-written code (`agent` access) or only by
server processes (`server`). The person granting it has to guess, and the
forms that do grant always use `server`. Wanted: the declaration carries the
access the agent needs, and the grant control on the admin page starts at that
level, with the difference between the two levels stated in plain words.
