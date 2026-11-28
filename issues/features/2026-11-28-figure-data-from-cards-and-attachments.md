---
title: "Figures can import JSON and images only; card data and jsonl or geojson attachments need a generated module"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — moving a data-driven map figure into a real box
---

A canvas-loop figure that draws real data (streets, buildings, trees, events) cannot read that data from cards or from common data files. A box therefore needs a trick that reads the cards and attachments and writes `.ts` modules that the figure imports.

What a figure can read today:
- The bundler resolves `@/` box imports, relative imports, `.json`, and image bytes (`boxPlugins`, `beebox/src/webapp/views/compiler/compile.ts:209`). `.jsonl`, `.geojson` and `.card` files have no loader.
- canvas-loop's `init` is synchronous, and `bbx figure run` evaluates only the module's exports. The asynchronous `figure.file.readFile` (`beebox/src/frontend/src/components/FigureView/FigureMount.tsx:42`) cannot feed `init`.
- The card's `data:` field reaches the factory as `figure.data`, but `mountSketch` passes only `initialParams` to the TEA module.

The generated layer works, and committed generated modules give a readable diff when a correction changes the data. The cost is a second copy of the data in the box and a rebuild step that an agent must remember.

Options to decide between:
- Loaders for `.jsonl` and `.geojson` (and possibly card frontmatter, as a module of parsed fields) in the figure bundler.
- A documented convention: a build trick writes `generated/` modules beside the entry, with a header that says not to edit them.
- Both.
