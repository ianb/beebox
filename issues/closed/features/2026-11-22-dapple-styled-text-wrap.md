---
title: "dapple: styled text runs cannot wrap, so a paragraph with emphasis is hand-wrapped"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — dapple head-to-head with D3, p5.js and PixiJS (2026-11-22)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/19

Text runs (bold, italic, color within one text) are one line: `dapple/docs/draw-text.md` "Runs are one line" and "A `w` box aligns the line inside it and does not wrap". The head-to-head worksheet asked for a wrapped explanation with emphasized quantities. The dapple agent wrote its own word-by-word wrapper over runs; the D3, p5 and PixiJS agents used HTML. The code judge listed the wrapper as machinery the library lacks.

Proposed change: let runs wrap at word breaks inside a `w` box, the way plain strings do, keeping the existing `textBounds` result shape (`lines`, `overflow`). Sub- and superscript runs stay unbreakable.

## Research (2026-11-22): PixiJS `tagStyles`

Not a current focus (boxholder, 2026-11-22). From the PixiJS survey, `research/pixijs-features/README.md` (drawing row 70, ranked candidate 6):

- PixiJS `TextStyle.tagStyles` maps tag names to styles, so `"<red>text</red>"` styles a span. dapple runs take only `style`; `draw-text.md` throws on any other key, so a run in another color is its own `v.text`.
- Input-form option: besides run objects, accept a tagged string with a tag-to-style map. Runs would also carry `fill` and weight (and possibly `size`) on one baseline. Survey estimate: cost M.
- Open question: whether tags and wrapping combine. The PixiJS 8.16 notes do not say how `tagStyles` interacts with `wordWrap`, so PixiJS is not evidence either way.

PixiJS pages: [HTML text guide](https://pixijs.com/8.x/guides/components/scene-objects/text/html), [`TextStyle.ts` source](https://github.com/pixijs/pixijs/blob/dev/src/scene/text/TextStyle.ts).
