---
title: "Refs inside data attachments (JSON) are not checked or moved, so data cannot reliably point back to the card that explains it"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — recording a boxholder's map corrections as notes in a real box
---

A box map keeps each boxholder correction as an ordinary `doc` card (the boxholder's words), and the structured change the map build applies is an entry in a JSON file. Each entry starts with `"ref": "/_content/map/notes/<Note>.doc.card"`, the box's ordinary ref form, so a reader of the data can find why the entry exists. Code that carries a correction has a `// Note: <card path>` comment.

The ref convention covers card frontmatter and Markdoc body tags only (`extractRefs` in `beebox/src/cards/schema.ts`, `beebox/docs/cards/format.md`, "Refs"). For refs in a JSON attachment or a code comment:
- `bbx validate` does not report a broken one. The map's build trick checks its own refs and fails, but that is per-box code.
- `bbx mv` of a note does not rewrite them, so moving a note breaks the build.

This pattern (an instruction in a person's words, applied as data or code, possibly superseded later) is likely to recur in other boxes. A new card type was considered and rejected: plain doc cards with refs need no new concept.

Questions:
- Should `bbx validate` and `bbx mv` treat `ref` keys inside `.json` (and `.jsonl`) attachments as refs, by the same convention as frontmatter?
- Is a `// Note: <path>` comment in code worth recognizing, or is a grep enough?
