---
title: "Source marks have no person: two people cannot tick one list separately"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, withheld-example audits
---

A mark on a source record (`bbx source mark <Name> <id> seen|dismissed|starred`)
is one of three names and belongs to the record. A mark line is `{ id, mark,
at }` (`beebox/src/core/sources/marks.ts`).

The request that hit this: Tomas and Wren follow 40 video channels and each
wants to tick videos as watched on one shared list. The box agent asked to
design it found that marks cannot hold "watched by Wren" and designed its own
tick file and view in place of marks.

To decide: whether a mark carries who made it, whether the set of mark names
is open, and how a view writes a mark (today only the CLI does).
