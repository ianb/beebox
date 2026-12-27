---
title: "Go over the wake word model licenses again"
workstream: unattached
area: beebox
activate-on: 2027-03-26
category: decisions
needs: [decision]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-wake-word-frontend — accepted the model files, and asked for a later review
---

Bee Box ships five wake word model files whose terms are not fully open. The
developer accepted them on 2026-12-26 for now. Decide whether to keep, replace,
or stop shipping them. Sources, terms and checksums:
`beebox/src/frontend/src/lib/audio/wake-word/engine/models/README.md`.

They are in the public repository, the packaged release and the container image,
beside GPLv3 code. The exposure grows if a business runs Bee Box, or if anyone
charges for it.

What to check:

- **openWakeWord's two shared files** (CC BY-NC-SA 4.0). Upstream issues #313,
  #338, #346, #348, #357 and #362 ask whether the non-commercial license really
  applies to them; none had an answer on 2026-12-26. The embedding re-implements a
  Google model released under Apache-2.0.
- **The three phrase files.** The collection has an MIT license, but its
  `LICENSES.md` calls these three unclear. See whether that changed.

Ways out, none tried:

- **Download on demand.** The box server fetches the pinned files the first time
  someone turns the wake word on, and keeps them. Bee Box then redistributes
  nothing. It needs a signed-in route, a cache, and a message for a box that
  cannot reach the source. The terms still bind the person who uses the files.
- **Train our own phrase**, on data with clear terms. This may also give a better
  "hey potato", which wakes too often in a room where people talk.
- **Replace the shared files.** The mel step is a fixed formula and can be written
  in code. The embedding might be converted from Google's original.
