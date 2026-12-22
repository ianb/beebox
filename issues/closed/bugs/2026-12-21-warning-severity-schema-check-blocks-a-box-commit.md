---
title: "A schema check at warning severity blocks a box commit"
workstream: recipe-plugin-cooking
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: main — promoted from a box agent's system feedback, 2026-12-21
resolution: implemented
---

**Closed (implemented, 2026-12-21):** Confirmed: card lint counted every issue from a schema's validate hook as an error. It now goes by the issue's severity (lint-cards.ts). A box commit with two schema warnings was accepted.

A box agent added a check to a box-local schema that reported at `warning`
severity (an optional attribute missing on a tag). The box's commit was
refused because of it. The agent removed the check and moved the behavior into
the view.

Either a warning must not block a commit, or the box documentation must say
that it does.

Not verified: this is the box agent's account. Reproduce with a box-local
schema check that returns a warning, then commit a card that triggers it.
