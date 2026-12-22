---
title: "Plugins cannot contribute migrations of their own"
workstream: unattached
needs: [design]
area: beebox
filed-by: agent
discovered-by: Ian
discovered-in: worktree-recipe-plugin-cooking — landing the recipe plugin's operation table
---

When a plugin changes what its cards or stubs should look like, nothing in the
engine carries that change to a box. The plugin's README has a Migration
section, and someone must tell each box's agent to read it. The developer wants
this to go through the regular migrations (`bbx engine migrate`, the hourly
sweep, the `_config/migrations.jsonl` manifest).

This reverses a recorded decision: "manual and agent-run"
(`beebox/docs/implemented-plans/plugins-design-notes.md`, "Migration"), with
"No `MIGRATIONS` entry" in `beebox/docs/implemented-plans/plugins.md`.

## The case at hand

The recipe plugin gained an operation table, a before-you-start list and
scaling by a core ingredient. A box that had built its own versions must:

1. move each operation from its own frontmatter field into an `op` tag around
   the words that describe it, in the right step;
2. rename two frontmatter fields;
3. replace its schema and view files with the plugin's stubs.

Step 2 is a script. Step 1 needs judgment, so it fits the existing procedure
kind, with `bbx validate` as its gate. Step 3 replaces code the box may have
edited. The old field names are that box's own, so a plugin migration has to
recognize them, or the conversion has to be a one-box migration.

## What exists

- `beebox/src/core/migrations.ts` holds one ordered `MIGRATIONS` list, with a
  script kind and a procedure kind. The name is the manifest key.
- `PluginDefinition` (`beebox/src/cards/plugin-definition.ts`) has no
  migrations field.

## Questions for the design

- **Order:** where plugin entries sit relative to engine entries, given one
  ordered list that must never be reordered.
- **Which boxes:** a box that lists the plugin, or any box with its card
  types? Cards outlive the plugin being turned off.
- **Turning a plugin on later:** `bbx init` seeds a new box as having applied
  everything. A box that activates a plugin later has no old cards to convert
  and must not run its history.
- **Imports:** a plugin may import only `src/exports/*` and
  `plugin-definition.ts`. A migration script needs card reading and writing
  from somewhere.
- **Stub changes:** whether a migration may rewrite a box's stub, for example
  to add a `dependencies` glob, and what it does when the box edited it.

## Related

- `2026-10-15-connectors-as-plugins.md`: connector plugins would need the same.
