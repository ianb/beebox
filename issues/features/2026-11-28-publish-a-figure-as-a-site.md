---
title: "A box cannot publish a canvas-loop figure as a standalone page"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — moving a large map figure into a real box
---

A box holds a finished canvas-loop figure (a 1440×900 neighbourhood map with about 40 modules and 1.3 MB of generated data), and the boxholder wants it on a public site. The box has no supported path from a figure card to a published page.

- `bbx figure` has one verb, `run` (`beebox/src/cli/commands/figure/`). There is no export or page command.
- `@ianbicking/canvas-loop` is `"private": true` (`canvas-loop/package.json:6`), so a publication project cannot install it and bundle the figure itself.
- Before the move, the map was a single-file HTML page of 3.8 MB built by a dev-repo script. A file over 1 MB in `static/` that is not an asset type blocks the box commit (`beebox/docs/box/publishing.md:117`), so that form does not fit either.

Open questions:
- Whether publishing bundles the figure like the figure route does (the entry, its imports, `@/` box imports, image imports) and writes a page plus a script and its images, or whether a publication gets a canvas-loop runtime it can import.
- How a page publishes only public content: the map's build reads private household corrections from the box, and a public build must leave them out. That filtering belongs to the box's own build, but publishing needs a way to say which build output is public.
- Where page chrome goes (a title, credits, a full-screen control): the figure card body, a publication template, or the figure itself.
