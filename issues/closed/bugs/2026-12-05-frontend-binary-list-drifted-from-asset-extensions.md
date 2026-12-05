---
title: "The frontend's binary-file list is a hand copy of the asset extension list and has drifted"
workstream: mirrors-cleanup
area: beebox
labels: [frontend, files]
filed-by: agent
discovered-by: agent
discovered-in: main session — a Coherence Mirrors scan of the repo
resolution: implemented
---

**Closed (implemented, 2026-12-05):** Resolved on worktree-mirrors-cleanup (9fbd58625..677d15f6e); cross-model review fixes in 042708101 and 40abf9972.

`beebox/src/frontend/src/lib/binary-files.ts` keeps its own `BINARY_EXTS`
set (and an `IMAGE_EXTS` subset). `beebox/src/lib/asset-extensions.ts` keeps
`ASSET_EXTENSIONS`, and its comment calls it the one list. The two share
about 34 extensions.

Commit `f5ba1d0` added `heif`, `avi`, and `mkv` to `asset-extensions.ts`
only. The frontend therefore does not treat those files as binary, so a
`.heif`, `.avi`, or `.mkv` file can open in the text renderer and not in the
image, media, or download renderer.

## Expected

The frontend derives its binary and image sets from `asset-extensions.ts`, or
from one shared module that both import. A test fails if the two disagree.

## Tensions

- The frontend may intentionally treat some asset types differently (for
  example, `.svg` as an image, or a type that has a text view). Keep such
  differences as explicit exceptions next to the derivation.
