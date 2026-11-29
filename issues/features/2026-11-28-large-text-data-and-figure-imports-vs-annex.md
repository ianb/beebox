---
title: "Large text data has no place in a box: over 1 MB it blocks the commit, and the annex takes only binary extensions"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — moving a map's datasets and generated modules into a real box
---

A map figure needs downloaded datasets (an OpenStreetMap extract of 14 MB, GeoJSON layers, parcel JSON) and generated data modules (`.ts`, up to 650 KB each). The boxholder asked for the generated modules to be stored in the annex. The box conventions do not allow it, and the datasets needed workarounds.

What happens now:
- A file over 1 MB in an attach scope whose extension is not on the asset list blocks the commit (`beebox/docs/media/assets.md:70`). `.json`, `.geojson`, `.jsonl` and `.ts` are not on the list (`beebox/src/lib/asset-extensions.ts`). The OSM extract had to be stored as `.json.gz`, which is annexed because `gz` is on the list.
- `annex.largefiles` and `.git/info/attributes` are both rendered from the extension list. A per-directory `.gitattributes` that annexes `.ts` files would need a matching line in `.git/info/attributes`, which `bbx doctor annex` rewrites and which does not propagate to clones; `annexed-coverage` would then report the path as uncovered.
- A figure import reads the working-tree file. An annexed file without its content is a pointer, so the figure fails to compile. Boxes have no annex remote yet (`assets.md`, "Not yet"), and a box pushed to GitHub carries pointers only. A clone made from GitHub (for example, a server box) would have neither the raw datasets nor annexed generated data.

So the generated modules stayed in git as text, trimmed to what the figures read, and the raw datasets that are binary (TIFF, gzip) are annexed.

Questions:
- Should text data over a size threshold in an attach scope be annexed, and how does that interact with code that imports it?
- Should `.gz` be the documented convention for large text datasets?
- Until there is an annex remote, should the box warn when a figure imports an annexed file, since a clone cannot render it?
