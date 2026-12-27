---
title: "dapple: a sketch cannot bring its own font files, so text depends on machine fonts"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — PixiJS feature survey (2026-11-22)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/16

Not a current focus (boxholder, 2026-11-22). Notes from the PixiJS survey, `research/pixijs-features/README.md` (drawing row 65, interaction row 71, ranked candidate 9).

`dapple/docs/draw-text.md` says "Which fonts exist depends on the machine" and that headless runs and a browser can measure the same font slightly differently. A figure cannot use a handwriting or display font in a self-contained way, and hits near text edges can differ between headless and the browser.

Proposed change: `export const fonts = { name: bytes }` beside the sketch, decoded before `init` the way `export const images` is (`draw-images.md`). A `v.text` `font` names the declared family. The same bytes in both runtimes would make text measure and draw the same. Survey estimate: cost M-L.

PixiJS has this as `Assets.load` with the `loadWebFont` parser: it loads `.ttf`, `.otf`, `.woff` and `.woff2`, registers a `FontFace` (`data.family`, `weights`, `unicodeRange`, `featureSettings`), and the family is then usable as `fontFamily`. dapple rejects async `Assets` loading by design; the import-time `images` model fits better.

Open question: can the headless glyph rasterizer load font bytes? Glyphs are rasterized by the runtime's 2D canvas (`dapple/src/gpu/glyphs.ts`), which in Node is `@napi-rs/canvas` (`dapple/src/device/open.ts`, `nodeRaster`). Lead, not checked: `@napi-rs/canvas` has a `GlobalFonts` registry that takes a buffer. The browser side would use `FontFace` with an `ArrayBuffer`. Also open: licensing and a size limit for font bytes in a sketch.

PixiJS pages: [canvas text guide](https://pixijs.com/8.x/guides/components/scene-objects/text/canvas), [assets guide](https://pixijs.com/8.x/guides/components/assets), [`loadWebFont` API reference](https://pixijs.download/v8.23.0/docs/assets.loadWebFont.html.md).
