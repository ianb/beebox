# PixiJS features for canvas-loop

Dated snapshot, 2026-11-22. A survey of PixiJS v8 for features canvas-loop could adopt. It replaces a shallower survey of the same date (commit `ec54e7c2f`), which cited no PixiJS pages; that survey's account of the PixiJS builds is kept below. Three passes mined the PixiJS docs, one each for drawing and text, effects and rendering, and interaction and application. Each pass judged canvas-loop's status from `canvas-loop/docs/`. Every `missing` or `partial` row that made a ranked list was then checked against `canvas-loop/src/`, and corrected where the code differed. Evidence of use comes from the five PixiJS builds of the [head-to-head](../canvas-loop-head-to-head/README.md), in `~/src/workstream-exhibits/canvas-brushes/head-to-head/builds/<piece>/pixi/src/main.ts`, and the judge notes in `results/judge-*.md` beside them.

## Summary

Ranked adoption list (cost in brackets; details in [Ranked candidates](#ranked-candidates)):
1. Accessible names on named drawings (M-L). 2. Vector, shape and intersection values in `/geometry` (S). 3. Modifiers, button, click count and pointer type on pointer messages (S). 4. A hit pad or hit shape on named drawings (S-M). 5. A multiplying `tint` on `v.place` (S). 6. Styled runs that wrap, from `tagStyles` (M). 7. SVG path data and arc path commands (S-M). 8. `pivot` in `v.at` (S). 9. Font files declared beside the sketch (M-L). 10. A wheel message (S-M). 11. A seeded particle emitter (S; M with a batched node). 12. Opacity and width ramped along a stroke (S-M). 13. A picture as a repeating fill (M). 14. Stroke details: `dashOffset`, per-corner radii, `miterLimit` (S); stroke alignment (M). 15. An `outline` effect (M).

Docs gaps (the feature exists; the docs do not say so):
- Holes: fills use nonzero winding, so an inner subpath drawn the other way round cuts a hole. Confirmed by a headless render.
- Placements of one picture batch into one instanced GPU draw. `draw-pictures.md` says "each drawing call is a draw of its own", which reads as the opposite.

Verification corrected three statuses: holes (missing to partial), the particle primitive (missing to partial) and per-axis blur (the renderer already blurs each axis separately). All other suspects were confirmed missing or partial as the docs said.

## What the PixiJS builds used

The agents used a small part of PixiJS. Four of five builds used only `Application`, `Graphics`, `Container`, `Text` and the ticker. All of the more advanced features appear in the dusk build.

| Build | PixiJS features used | Where |
|---|---|---|
| Dusk | `renderer.generateTexture` to bake each layer of washes into a `Sprite` once | `dusk/pixi/src/main.ts:116-122` |
| Dusk | `BlurFilter` applied before baking, for soft wash edges | `:117`, `:130` |
| Dusk | One soft-dot texture, reused as a `Sprite` for 7 lights, smoke and the fire pool, recoloured with `tint` and `blendMode = "add"` | `:123-133`, `:185-196`, `:396-404` |
| Dusk | `blendMode = "multiply"` for a shadow wash that deepens at sunset | `:289` |
| Dusk | The hills' texture reused, flipped and faded, as the lake reflection | `:278-282` |
| Dusk | Baked sky, hills and clouds recoloured every frame through `tint` (day → warm → cool) | `:514-546` |
| Dusk | A custom GLSL `Filter` over the whole stage: displaced reads up to about 7 px, neighbour edge darkening, granulation, paper tooth, vignette | `:438-496` |
| Fourier | `Graphics` cleared and rebuilt each tick; the trail drawn in alpha buckets, because `Graphics` has no per-vertex alpha | `fourier/pixi/src/main.ts:187-200` |
| Character | `stage.eventMode = "static"`, `stage.hitArea = app.screen`, one stage `pointerdown` with a hand-written distance test | `character/pixi/src/main.ts:433-435` |
| Character | A 200-strip sky (the judge: "a `FillGradient` could replace the 200 sky strips") | `:57` |
| Worksheet | `Text` with a fixed high `resolution`; HTML for prose and controls; `ResizeObserver` to scale the stage | `worksheet/pixi/src/main.ts:65-67`, `:358` |
| Worksheet, physics | Sparks and dust as one `Graphics` each, moved and destroyed by hand | `worksheet/.../main.ts:276-348`, `physics/.../main.ts:199-268` |
| Physics | `preserveDrawingBuffer: true` so the harness could read the WebGL canvas | `physics/pixi/src/main.ts:28` |

No build used masks, `cacheAsTexture`, render groups, `GraphicsContext`, `ParticleContainer`, meshes, `Assets`, the accessibility plugin, pixi-filters or `@pixi/layout`. The judges suggested three that the agents missed: `GraphicsContext` sharing (physics), a creature-local `hitArea` (character), and `FillGradient` (character, dusk).

**What made dusk look good**, from its report and the code: washes baked once at 2× with a light blur, then recoloured by multiplying tints rather than repainted; additive glow sprites for lights; and a full-stage paper filter whose displaced and neighbour reads give wandering, darkened edges. canvas-loop has the first three in another form (pictures, `blend: "add"`, wash `edges` and `bleed`). It lacks a multiplying tint and neighbour reads in an author's shader. The boxholder rated canvas-loop's dusk level with or above PixiJS's, viewed live.

## Area tables

Merged from the three mining passes. Status key: has / partial / missing / n/a. Cost: S / M / L. A bare doc name (`draw-shapes.md`) is under `canvas-loop/docs/`; a `src/` path is under `canvas-loop/`. "Verified" or "corrected" in a status cell marks a check against the source. Unmarked rows carry the pass's docs-only judgement.

### Drawing and text

Short URLs: G = `https://pixijs.com/8.x/guides/components/scene-objects`; A = `https://pixijs.download/release/docs`; S = `https://github.com/pixijs/pixijs/blob/dev/src/scene`.

| # | Feature | PixiJS URL | What it does | canvas-loop status | Adoption note |
|---|---|---|---|---|---|
| 1 | `moveTo` / `lineTo` path | A/scene.GraphicsContext.html | Build open or closed paths segment by segment | has: draw-shapes.md `["move"]`, `["line"]` | none |
| 2 | `quadraticCurveTo` | A/scene.GraphicsContext.html | Quadratic Bezier segment | has: draw-shapes.md `["quad", ...]` | none |
| 3 | `bezierCurveTo` (+ `smoothness`) | A/scene.GraphicsContext.html | Cubic Bezier segment; smoothness tunes tessellation | partial: `["bezier", ...]` has no smoothness (tessellation is internal) | Low value; skip |
| 4 | `closePath` | A/scene.GraphicsContext.html | Close current sub-path | has: draw-shapes.md `["close"]` | none |
| 5 | `beginPath` | A/scene.GraphicsContext.html | Start a fresh path inside one context | has: each `v.path` is its own path; `move` starts a piece (draw-shapes.md) | none |
| 6 | `arc(x,y,r,start,end,ccw)` | A/scene.GraphicsContext.html | Circular arc segment of a path | partial: `v.arc` is a standalone mark (draw-shapes.md); no `["arc"]` path command, no counterclockwise flag documented | Arc inside a path (pie slices, rounded corners, gauges) would save hand-computed beziers. Small |
| 7 | `arcTo(x1,y1,x2,y2,r)` | A/scene.GraphicsContext.html | Rounded corner between two lines (tangent arc) | missing | Rounded polylines without math; value medium. Small (path command) |
| 8 | `arcToSvg(rx,ry,rot,large,sweep,x,y)` | A/scene.GraphicsContext.html | SVG elliptical arc segment | missing | Agents know SVG arc syntax well; pairs with `svg()` import. Small |
| 9 | `rect` | A/scene.GraphicsContext.html | Rectangle | has: draw-shapes.md `v.rect` | none |
| 10 | `roundRect` (per-corner radius) | A/scene.GraphicsContext.html | Rounded rectangle | partial (verified): `View.roundRect` takes one `radius` (`src/core/tea.ts`) | Tabs, speech bubbles, cards with two rounded corners: let `radius` be a number or four numbers. Small |
| 11 | `circle`, `ellipse` | A/scene.GraphicsContext.html | Circle, ellipse by centre and radii | has: draw-shapes.md `v.circle`, `v.ellipse` | none |
| 12 | `poly(points, close)` | A/scene.GraphicsContext.html | Polygon or open polyline from points | has: draw-shapes.md `v.polygon`, `v.curve` | `polygon` open/closed option not documented; check |
| 13 | `regularPoly(x,y,r,sides,rotation)` | A/scene.GraphicsContext.html | Regular n-gon | missing (`v.ring` in helpers.md gives points; one-liner `v.polygon(ring(...))`) | Triangle/hex/octagon is common in figures. Small (a geometry helper `regularPoly`) |
| 14 | `roundPoly(x,y,r,sides,corner,rotation)` | A/scene.GraphicsContext.html | Regular polygon with rounded corners | missing | Soft hexagons, badges. Small |
| 15 | `roundShape(points, radius, useQuadratic, smoothness)` | A/scene.GraphicsContext.html | Any polygon with per-corner rounding radius | missing | High: rounded arbitrary outlines are hard to hand-write; agents often fall back to `v.curve` blobs which lose corners. Medium (geometry helper returning path commands) |
| 16 | `star(x,y,points,r,innerR,rotation)` | A/scene.GraphicsContext.html | Star polygon | missing (`ring` with alternating radii) | Sparkles, ratings, burst shapes. Small |
| 17 | `chamferRect` | A/scene.GraphicsContext.html | Rectangle with cut corners | missing | Tech/pixel panels, labels. Small |
| 18 | `filletRect` (negative radii) | A/scene.GraphicsContext.html | Rect with concave scooped corners (ticket shapes) | missing | Tickets, speech tails, inverse corners. Small |
| 19 | `cut()` holes | G/graphics | Subtract the next shape from the previous to make a hole | partial (corrected from missing): fills and hits use nonzero winding (`src/gpu/shader-draw.ts`, `src/scene/hit.ts`). A `v.path` whose inner subpath runs the other way round cuts a hole; a headless render confirmed it. Not documented. No even-odd rule, no `cut` | Docs gap first: say in draw-shapes.md how to cut a hole. A `fillRule: "evenodd"` would let agents ignore direction. Small |
| 20 | `svg(markup)` import | G/graphics | Parse SVG paths, shapes, groups, gradients into drawing | missing | High: agents write SVG path data fluently and can copy icons; a `v.svgPath("M...")` that parses `d` into path commands is the cheap 80%. Medium (parser for d strings: small; full SVG: large) |
| 21 | `texture(tex, tint, dx, dy, dw, dh)` | A/scene.GraphicsContext.html | Draw a texture inside Graphics | has: draw-images.md `v.place(v.image(name), x, y, { tint })` | none |
| 22 | context `save/restore` | A/scene.GraphicsContext.html | Push/pop transform and styles | n/a: scopes (`v.at`, `v.group`) own transforms; start.md "Nothing on View sets state" | Deliberate; do not adopt |
| 23 | context `translate/rotate/scale/transform/setTransform/getTransform/resetTransform` | A/scene.GraphicsContext.html | Matrix applied to later shapes | has: draw-layout.md `v.at({ translate, rotate, scale, skew, matrix })` | none |
| 24 | `containsPoint`, `bounds` | A/scene.GraphicsContext.html | Hit test and bounds of geometry | partial: `v.bounds(drawing)` (draw-layout.md); hits by `name` (start.md "Names and hits"); no arbitrary point-in-shape query in `update` | A pure `pointInPolygon` in `/geometry` for hit math in update. Small |
| 25 | `clone`, shared context (many Graphics, one geometry) | G/graphics | Reuse geometry cheaply | has: pictures (start.md "Pictures", draw-pictures.md) | none |
| 26 | `cacheAsTexture()` / `generateTexture()` | G/graphics | Flatten into a texture so it blends as one unit | has: `v.group` layer + `v.picture` (draw-layout.md, draw-pictures.md) | none |
| 27 | `batchMode`, `customShader`, `autoGarbageCollect`, `destroy`, `unload`, `clear` | A/scene.GraphicsContext.html | Renderer/resource management | n/a: retained-mode lifecycle; canvas-loop frames are rebuilt, effects have `shader` (effect-shader.md) | none |
| 28 | `SmoothGraphics` | G/graphics | Shader anti-aliased graphics without MSAA | n/a: renderer detail | none |
| 29 | Fill with colour/alpha | A/scene.StrokeStyle.html (FillStyle) | Flat colour and `alpha` | has: draw-styles.md `fill`, CSS `rgb()`/`oklch()` with alpha | none |
| 30 | Stroke `width` | A/scene.StrokeStyle.html | Line width | has: draw-styles.md `weight` | none |
| 31 | Stroke `alignment` (inside / centre / outside) | A/scene.StrokeStyle.html | Where the stroke sits relative to the outline (0..1) | missing: strokes are centred (draw-styles.md; layout box adds half weight in draw-layout.md) | Medium-high: an inside stroke keeps shapes at their exact size and makes outlined badges/bars line up. Emulate with clip + doubled weight today. Medium (renderer change) |
| 32 | Stroke `cap` | A/scene.StrokeStyle.html | butt / round / square | has: draw-styles.md `cap` | none |
| 33 | Stroke `join` | A/scene.StrokeStyle.html | miter / round / bevel | has: draw-styles.md `join` | none |
| 34 | Stroke `miterLimit` | A/scene.StrokeStyle.html | Limit miter spike length (default 10) | missing (not in the draw-styles.md key table) | Prevents spikes on sharp polygons; Canvas2D has it. Small |
| 35 | Stroke `pixelLine` | A/scene.StrokeStyle.html | Crisp 1px line aligned to pixels at any scale | missing | Value for diagrams/graphs and grids at scale; hairlines in canvas-loop go through weight 1 and blur at fractional positions. Small-medium |
| 36 | Dashed strokes | (not in Pixi v8 core; community) | Dash pattern | partial (verified): `dash` exists; `dashPolys(poly, dash)` in `src/scene/geometry/dash.ts` takes no phase, so no `dashOffset` | Add `dashOffset` (marching ants, lines drawn in over time). Small |
| 37 | Stroke with gradient/pattern fill | A/scene.StrokeStyle.html (`fill`) | Stroke painted by gradient or pattern | has: draw-styles.md "`stroke`: CSS color or gradient handle" | none |
| 38 | `FillGradient` linear (start/end, colorStops) | A/scene.FillGradient.html | Linear gradient | has: draw-shapes.md `v.linearGradient` | none |
| 39 | `FillGradient` radial with two circles (`center`, `innerRadius`, `outerCenter`, `outerRadius`) | A/scene.FillGradient.html | Two-circle radial (offset focus, rings, spotlight cones) | partial (verified): the `RadialGradient` data has two circles, but the recorder rejects an off-centre one (`src/scene/recorder/style.ts:50`) and the renderer passes one centre (`src/gpu/paint.ts:42`) | Offset highlight on spheres. Small-medium: a `focus` argument and a shader change |
| 40 | `FillGradient` `rotation`, `scale`, `transform` on radial | A/scene.FillGradient.html | Oriented/scaled radial | partial: `ellipseGradient` covers axis-aligned only; `v.at` transforms apply | Rotated ellipse glow via `v.at` already works; low |
| 41 | Gradient `textureSpace` local vs global | A/scene.FillGradient.html | Gradient coordinates normalised to each shape (0..1) vs world space | partial: canvas-loop gradient coordinates are absolute in the `at` scope (draw-shapes.md); no shape-relative mode | Medium value: one reusable style `{fill: grad}` that fits any shape size. Emulate with `at` today. Small |
| 42 | `addColorStop(offset, color)` | A/scene.FillGradient.html | Build stops incrementally | has: stops list `[offset, color]` (draw-shapes.md) | none |
| 43 | Conic / sweep gradient | (Canvas2D `createConicGradient`; not in Pixi) | Angular colour sweep | missing | Colour wheels, pie fades, dials; not in Pixi but a gap to note. Small-medium |
| 44 | `FillPattern(texture, repetition)` | A/scene.FillPattern.html | Texture as repeating fill, `setTransform`, `textureSpace` default global | missing (images via `v.place`; paper grain is separate, brush-gestures.md `v.paper`) | High-medium: hatch/dot/plaid fills for charts and clothing from a `v.picture` tile: `fill: v.pattern(picture, {repeat})`. Medium |
| 45 | `FillStyle.texture` + `matrix` | A/scene.StrokeStyle.html | Image-filled shape with transform | missing (clip + `v.place` image gives the same) | Covered by 44; image-in-shape via clip is acceptable |
| 46 | Fill + stroke order/`fill()` `stroke()` explicit calls | G/graphics | Style applied per shape after building path | has: one `Style` per call (draw-styles.md) | none |
| 47 | `Graphics` as mask | G/graphics | Shape or gradient masks other objects | has: `v.mask(art, children)` and `v.clip` (draw-layout.md) | none |
| 48 | `TextStyle.fontFamily` (list), `fontSize`, `fontWeight`, `fontStyle`, `fontVariant` | S/text/TextStyle.ts | Font selection | partial: `font`, `size`, `style` normal/italic/bold (draw-text.md); no numeric weights (300, 600), no small-caps variant | Medium: weights beyond bold matter for typographic figures. Small (extend `style` or add `weight`) |
| 49 | `fill` colour, gradient or pattern text | S/text/TextStyle.ts | Text painted by a gradient/pattern | partial: `fill` is a colour (draw-text.md default `#000000`); gradient on text not documented. A group `mask` of text by gradient works (draw-layout.md) | Gradient titles, metallic labels. Small (accept gradient handle) |
| 50 | `stroke` on text (width, join, colour) | S/text/TextStyle.ts | Outlined letters | partial: `halo` is a band under letters (draw-text.md); no stroke over fill, no stroke-only (outline) text | Outline text for large display lettering. Small |
| 51 | `dropShadow` (alpha, angle, blur, color, distance) | S/text/TextStyle.ts | Shadow behind text | partial: effects `shadow` on a group (effects.md); `halo`; no per-text option | Text shadow is common; small if wrapped in a group, documented as a recipe. Small |
| 52 | `letterSpacing` | S/text/TextStyle.ts | Extra px between letters | missing: no option (draw-text.md; "each character is drawn on its own") | Tracking for headings/labels. Small |
| 53 | `lineHeight` | S/text/TextStyle.ts | Line height | has: draw-text.md `lineHeight` (multiple of size; Pixi uses px) | none |
| 54 | `leading` | S/text/TextStyle.ts | Extra space between lines | n/a: covered by `lineHeight` | none |
| 55 | `wordWrap`, `wordWrapWidth` | S/text/TextStyle.ts | Wrap at width | has: draw-text.md `wrap`, `w` | none |
| 56 | `breakWords` | S/text/TextStyle.ts | Break inside words when wrapping | missing: draw-text.md says lines wrap "at word breaks" | A long token overflows (`overflow` flag only). Small (`breakWords`/hyphenate) |
| 57 | `whiteSpace` normal / pre / pre-line | S/text/TextStyle.ts | Collapse or keep spaces and newlines | missing: whitespace behaviour not documented | Small; document or add |
| 58 | `align` left / center / right / justify | S/text/TextStyle.ts | Multi-line alignment | partial: left/center/right (draw-text.md); no `justify` | Justified paragraphs in worksheets. Small-medium |
| 59 | `textBaseline` alphabetic / top / hanging / middle / ideographic / bottom | S/text/TextStyle.ts | Vertical baseline for placement | partial: `valign` top/middle/bottom/baseline (draw-text.md); no hanging or ideographic | Low value |
| 60 | `padding` | S/text/TextStyle.ts | Extra texture margin to avoid cropping | n/a: no text textures; halo is in the bounds (draw-text.md) | none |
| 61 | `trim` | S/text/TextStyle.ts | Trim transparent edges | n/a: retained texture detail | none |
| 62 | `filters` on text | S/text/TextStyle.ts | Filters applied to the text object | has: `v.group({ effects })` (effects.md) | none |
| 63 | Text measure (`CanvasTextMetrics`) | G/text/canvas | Measure width/height/lines/font metrics (ascent, descent) | partial: `textBounds`, `textWidth` (draw-text.md); no ascent/descent/x-height | Fine alignment of mixed sizes; `baseline` in layout box covers most. Small |
| 64 | `resolution`, `autoGenerateMipmaps`, `textureStyle` | G/text/canvas | Text texture sharpness | n/a: text drawn by the renderer at scale | none |
| 65 | Dynamic font loading (`Assets.load` with `family`, `weights`, `unicodeRange`, `featureSettings`) | G/text/canvas | Load woff/woff2/ttf/otf, FontFace options | missing: only "common families" (draw-text.md); images import (draw-images.md) but not fonts | High for agents wanting a handwriting or display font in a self-contained figure: `export const fonts = { name: bytes }` like `images`. Medium-large (headless parity) |
| 66 | OpenType `featureSettings` (tabular numbers, small caps) | G/text/canvas | FontFace features | missing | Low |
| 67 | `BitmapText` + `BitmapFont.install({name, style, chars, resolution, padding, skipKerning, textureStyle})` | G/text/bitmap; S/text-bitmap/BitmapFontManager.ts | Cached glyph atlas for cheap text updates | n/a: perf feature for retained mode with thousands of changing labels; canvas-loop text is drawn each frame and pictures cache static text (draw-pictures.md) | Counters, score tickers are fine already; skip |
| 68 | MSDF / SDF bitmap fonts | G/text/bitmap | Resolution-independent fonts | n/a | skip |
| 69 | `HTMLText` (HTML tags, CSS, emoji, RTL, links) | G/text/html | Rich text in SVG foreignObject | partial: runs with `sub`/`sup`/`style` (draw-text.md); no bold/colour mid-run; `embed-html.md` is about hosting, not rich text; no RTL/shaping ("scripts that join are not shaped") | Rich runs (colour and weight per run) is the real gap, see row 70. HTML itself: skip |
| 70 | `tagStyles` (`<red>text</red>` styled spans) | G/text/html; S/text/TextStyle.ts | Per-span styles by tag | partial: runs take only `style` (draw-text.md throws on any other key; "a run in another color is its own `v.text`") | High: coloured words in a sentence, bold terms, highlight. Allow `fill`, `size`? in runs, keeping one baseline. Medium |
| 71 | `HTMLText` `cssOverrides` (text-shadow, text-decoration) | G/text/html | Raw CSS injection | missing (underline, strikethrough, no text-decoration) | Underline/strike are common; add `underline`, `strike` run flags. Small |
| 72 | `SplitText` / `SplitBitmapText` (`chars`, `words`, `lines`, `charAnchor`, `wordAnchor`, `lineAnchor`, `autoSplit`) | S/text-split/SplitText.ts | Per-char/word/line objects for animation | missing as an API; partial equivalents: `v.textBounds` returns `lines` count; `v.textWidth` per char measures (draw-text.md) | High: kinetic type (letters popping in, waves) is a signature animation. Needs per-glyph positions from layout: `v.textGlyphs(s, box, opts)` returning `{ch, x, y, w, line, word}` data; draw each with `v.text`. Medium |
| 73 | `Sprite.anchor` | S/sprite/Sprite.ts | Pivot of the sprite (0..1) | partial: `v.place(pic,x,y)` puts (0,0) at x,y; pivot done by `at` translate (draw-pictures.md, start.md "Pictures"); pictures with `width/height` allow computing it | `anchor` option on `place` (and on `v.image`) removes arithmetic for centred sprites. Small |
| 74 | `Sprite.tint` | S/sprite/Sprite.ts | Multiply colour | has: `place` `tint` (draw-pictures.md: moves toward colour by alpha; not multiply) | Multiply tint differs; `blend: "multiply"` group may match. Document |
| 75 | `alpha` | S/container | Opacity | has: `place` `opacity`, group `opacity` (start.md, effects.md) | none |
| 76 | `roundPixels` | S/sprite/Sprite.ts | Snap sprite positions to whole pixels | missing | Pixel-art and crisp tiles: snapping avoids blur. Small |
| 77 | `NineSliceSprite` (`leftWidth`, `topHeight`, `rightWidth`, `bottomHeight`, `width`, `height`) | S/sprite-nine-slice/NineSliceSprite.ts | Scale a border image keeping corners | missing | Medium: resizable frames, speech bubbles from a single image; shape calls cover most vector needs. `v.nineSlice(picture, insets, box)`. Medium |
| 78 | `TilingSprite` (`tilePosition`, `tileScale`, `tileRotation`, `applyAnchorToTexture`) | S/sprite-tiling/TilingSprite.ts | Scrolling repeating texture | missing | High-medium: scrolling water, ground, parallax, stripes; today requires a loop of `place`. `v.tile(picture, box, {offset, scale})`. Small-medium |
| 79 | `MeshRope` (`points`, `textureScale`, `width`) | S/mesh-simple/MeshRope.ts | Texture strip bent along a polyline | missing (`v.tube` makes an outline for fills, draw-shapes.md; brushes follow paths, brush-strokes.md) | Textured ribbons, flags, tails with image texture. Medium-large (mesh renderer) |
| 80 | `MeshPlane` (`verticesX`, `verticesY`) | S/mesh-plane/MeshPlane.ts | Texture on a deformable grid | missing | Waving flags, jelly, page curls. Large |
| 81 | `PerspectiveMesh` (four corner points) | S/mesh-perspective/PerspectiveMesh.ts | 4-corner perspective warp of a texture | missing (`at({ matrix })` is affine only, draw-layout.md) | Floors, card flips, signs in perspective. Medium-large |
| 82 | `AnimatedSprite` | S/sprite-animated | Frame sequence | has: pictures per pose keyed by `deps` (start.md, draw-pictures.md) | none |
| 83 | `ParticleContainer` | S/particle-container | Many cheap sprites | partial: places of one picture go out as one instanced GPU draw (`src/gpu/draws.ts:143`); each place is still a node on the CPU | See effects row 100 |
| 84 | Container `skew`, `pivot`, `origin` | S/container | Transform origin | partial (verified): `AtOptions` has matrix, translate, rotate, scale, skew; no pivot (`src/core/paint.ts`) | `at({ rotate, pivot: [x, y] })` replaces the translate-rotate-translate pair. Small |
| 85 | Blend modes | S/container | `blendMode` | has: draw-styles.md `blend` | none |
| 86 | Filters (blur, colour matrix, noise, displacement) | G/filters | Post effects | has: effects.md (blur, glow, shadow, saturation, wash, hatching, paper, shader) | Outside this area; displacement filter belongs to the effects pass |

### Effects, compositing and rendering

The pw / nb column: pw = pointwise (the output depends only on the pixel's own colour and position); nb = reads other pixels. The classification is the mining agent's, from the filters' known designs; the fetched pages do not state it.

| # | Feature | URL | What it does | pw / nb | canvas-loop status | Adoption note |
|---|---|---|---|---|---|---|
| 1 | BlurFilter | https://pixijs.download/release/docs/filters.BlurFilter.html | Gaussian blur; `strength`, `strengthX/Y`, `quality` (passes, default 4), `kernelSize`, `repeatEdgePixels` | nb | partial: `effects.blur` is one radius (effects.md). The renderer's blur is already separable with its own σx and σy (`blur2` in `src/gpu/fx.ts`) | Per-axis blur is an option over existing code. Value M (motion smear), cost S |
| 2 | BlurFilter `repeatEdgePixels` | https://pixijs.com/8.x/guides/concepts/performance-tips | Clamp edge to avoid dark rim on full-screen blur | nb | missing (effects.md does not say how a blur treats the canvas edge) | Value S, cost S; check behavior first |
| 3 | ColorMatrixFilter (raw `matrix`, `alpha`) | https://pixijs.download/release/docs/filters.ColorMatrixFilter.html | 5x4 colour matrix, blend amount `alpha` | pw | partial: separate adjustments (effects.md table); no raw matrix | Reproducible with `shader` + 4 vec4 inputs (inputs max 16). Value M, cost S as a documented recipe |
| 4 | ColorMatrix `brightness` | same | Scale RGB | pw | has: `brightness` (effects.md) | none |
| 5 | ColorMatrix `contrast` | same | Widen/narrow tonal gap | pw | has: `contrast` | none |
| 6 | ColorMatrix `saturate` / `desaturate` | same | Colour intensity; -1 grey | pw | has: `saturation` (0 = grey) | none |
| 7 | ColorMatrix `greyscale` / `blackAndWhite` | same | Luma grey | pw | has: `grayscale` 0..1 | `blackAndWhite` hard threshold is not covered; shader one-liner |
| 8 | ColorMatrix `hue` | same | Rotate hue, degrees | pw | has: `hue` | none |
| 9 | ColorMatrix `negative` | same | Invert RGB | pw | has: `invert` | none |
| 10 | ColorMatrix `sepia` | same | Brown tone | pw | has: `sepia` | none |
| 11 | ColorMatrix `technicolor` | same | Early-film saturated look | pw | missing | Shader matrix recipe; value S |
| 12 | ColorMatrix `polaroid` | same | Warm low-contrast print | pw | missing | Shader matrix recipe; value S-M (agents like "photo" looks) |
| 13 | ColorMatrix `kodachrome` | same | Rich reds/blues, deep blacks | pw | missing | Shader matrix recipe; value S |
| 14 | ColorMatrix `browni` | same | Warm brown + contrast | pw | missing | Shader matrix recipe; value S |
| 15 | ColorMatrix `vintage` | same | Muted aged | pw | missing | Shader matrix recipe; value S |
| 16 | ColorMatrix `colorTone` | same | Map light/dark to two colours (duotone) | pw | missing | Shader recipe; duotone is useful for figures: value M, cost S |
| 17 | ColorMatrix `night` | same | Green night vision | pw | missing | Shader recipe; value S |
| 18 | ColorMatrix `predator` | same | Thermal look | pw | missing | Value S |
| 19 | ColorMatrix `lsd` | same | Channel-mixing psychedelia | pw | missing | Value S |
| 20 | ColorMatrix `toBGR` | same | Swap R and B | pw | missing | Value S |
| 21 | ColorMatrix `reset`, `multiply` flag | same | Identity / compose matrices | pw | n/a: effects apply in a fixed order (effects.md) | Nesting groups gives other orders |
| 22 | DisplacementFilter | https://pixijs.com/8.x/guides/components/filters | Warp by a displacement map sprite, `scale` | nb (gather) | missing; shader cannot read textures or other pixels | Heat shimmer, water, hand-wobble of whole scenes. Needs a texture input and sample in the shader API. Value M-H, cost L |
| 23 | NoiseFilter | https://pixijs.com/8.x/guides/components/filters | Grain, `noise` amount, `seed` | pw | partial: `paper` (effects.md) gives tooth; shader `hash` example (effect-shader.md) | Film grain reproducible in shader. Value S, cost S |
| 24 | AlphaFilter | https://pixijs.com/8.x/guides/components/filters | Uniform transparency | pw | has: group `opacity` (effects.md) | none |
| 25 | Filter option `blendMode` | https://pixijs.download/release/docs/filters.Filter.html | Blend of filter output | n/a | has: group `blend` | none |
| 26 | Filter `resolution` (number or "inherit") | same | Render resolution of filter pass | n/a | partial: automatic half/quarter resolution for big blurs (effects.md); no knob | A `resolution` knob would let cheap effects run low-res. Value S, cost S |
| 27 | Filter `padding` | same | Extra pixels around filter area | n/a | has: layer grows to hold blur, glow, shadow (effects.md) | Shader that spreads outside the group is impossible; no need |
| 28 | Filter `antialias` ("off"/"on"/"inherit") | same | MSAA on filter target | n/a | n/a: WebGPU renderer manages edges (brush-gestures.md) | none |
| 29 | Filter `blendRequired` | same | Give filter the backdrop as a texture | n/a | missing (no backdrop access) | Enables backdrop effects (see row 40). Value M, cost L |
| 30 | Filter `clipToViewport`, `filterArea` | https://pixijs.download/release/docs/scene.EffectsMixin.html | Limit filter work to a rectangle | n/a | n/a: the layer is sized by content, picture size (draw-pictures.md) | none |
| 31 | Custom `Filter` with `GlProgram`/`GpuProgram` | https://pixijs.com/8.x/guides/components/filters | Own GLSL/WGSL filter, uniforms in `resources` | pw or nb | partial: `effects.shader` WGSL, pointwise only (effect-shader.md) | Missing: texture inputs, neighbour reads, multi-pass, more than 16 inputs. The biggest limit (see ranking). Value H, cost L |
| 32 | `Filter.from` (fragment only, default vertex) | same | Shortcut for fragment-only filters | n/a | has: `shade()` is already fragment-only | none |
| 33 | pixi-filters AdjustmentFilter | https://github.com/pixijs/filters/tree/main/src/adjustment | gamma, saturation, contrast, brightness, per-channel gain, alpha | pw | partial: saturation, brightness, contrast | Gamma and per-channel gain via shader. Value S |
| 34 | AdvancedBloomFilter | https://github.com/pixijs/filters/tree/main/src/advanced-bloom | Threshold, blur, add back | nb | partial: `glow` and `blur` + blend `add` | Recipe: scene, plus copy through a threshold shader, `blur`, `blend: "add"`. Scene is drawn twice. Value M-H (bright lamps/suns), cost S as doc or M as an effect |
| 35 | AsciiFilter | https://github.com/pixijs/filters/tree/main/src/ascii | Cell-average colour to glyph | nb (cell average) | missing | Text-as-pixels look. Pointwise approximation only. Value S, cost M |
| 36 | BackdropBlurFilter | https://github.com/pixijs/filters/tree/main/src/backdrop-blur | Blurs what is behind the object (frosted glass) | nb | missing as an effect | Recipe: place the background picture again inside `v.clip(panel, group({blur}))`. Value M, cost S for a doc recipe |
| 37 | BevelFilter | https://github.com/pixijs/filters/tree/main/src/bevel | Edge highlight/shadow from alpha offset | nb | partial: `material.bevel` in a lit group (light.md) | Needs a lit group. A plain bevel effect missing. Value S-M, cost M |
| 38 | BloomFilter | https://github.com/pixijs/filters/tree/main/src/bloom | Blur added over source | nb | partial: same as row 34 | Same recipe |
| 39 | BulgePinchFilter | https://github.com/pixijs/filters/tree/main/src/bulge-pinch | Lens bulge/pinch around a point | nb (warp) | missing | Needs texture/gather. Value S, cost L |
| 40 | ColorGradientFilter | https://github.com/pixijs/filters/tree/main/src/color-gradient | Gradient overlay (linear/radial/conic, stops, angle, alpha) | pw | partial: `v.linearGradient`/`v.radialGradient` + group `blend` | Conic missing (draw-shapes.md has linear and radial only). Value M (conic), cost M |
| 41 | ColorMapFilter | https://github.com/pixijs/filters/tree/main/src/color-map | Remap colours by a lookup-texture | pw (with texture) | partial: no textures in shader | A small palette map fits in inputs as a few vec3f stops. Value M (gradient map, posterise), cost S |
| 42 | ColorOverlayFilter | https://github.com/pixijs/filters/tree/main/src/color-overlay | Tint with a colour, alpha | pw | has: `tint` on `v.place` (draw-pictures.md); blend `color` on groups (effects.md) | Group-level tint is only via blend rect/shader. Value S |
| 43 | ColorReplaceFilter | https://github.com/pixijs/filters/tree/main/src/color-replace | Swap one colour within tolerance | pw | missing | Shader recipe works (colour distance). Value S (recolour reused picture), cost S |
| 44 | ConvolutionFilter | https://github.com/pixijs/filters/tree/main/src/convolution | 3x3 kernel (sharpen, edge) | nb | missing | Needs neighbour read. Value M (sharpen/edge detect on photos), cost M |
| 45 | CrossHatchFilter | https://github.com/pixijs/filters/tree/main/src/cross-hatch | Luma-driven hatch lines | pw | has: `hatching` (effects.md) | `hatching` is richer (angle, spacing) |
| 46 | CRTFilter | https://github.com/pixijs/filters/tree/main/src/crt | Curvature, scanlines, vignette, noise, flicker | pw except curvature (nb) | partial: shader can do scanlines, vignette, noise | Curvature needs warp. Value S-M, cost S for scanline/vignette recipe |
| 47 | DotFilter | https://github.com/pixijs/filters/tree/main/src/dot | Halftone dots from pixel tone | pw | missing (hatching is lines) | Shader recipe works: dot radius from own luma at `px.pos`. Value M (print look), cost S |
| 48 | DropShadowFilter | https://github.com/pixijs/filters/tree/main/src/drop-shadow | Offset blurred shadow, `shadowOnly` | nb | has: `shadow` (effects.md) | `shadowOnly` missing; value S |
| 49 | EmbossFilter | https://github.com/pixijs/filters/tree/main/src/emboss | Edge relief by 3x3 kernel | nb | partial: `material.relief` in lit group (light.md) | Value S, cost M |
| 50 | GlitchFilter | https://github.com/pixijs/filters/tree/main/src/glitch | Slice offsets, channel shift, noise | nb | missing | Needs sampling. Value S-M, cost L |
| 51 | GlowFilter | https://github.com/pixijs/filters/tree/main/src/glow | Outer/inner glow, `knockout`, quality | nb | has: `glow` (effect-glow.md) | Inner glow, knockout missing; value S |
| 52 | GodrayFilter | https://github.com/pixijs/filters/tree/main/src/godray | Procedural light shafts, angle, gain, time | pw | missing | Shader recipe: noise in WGSL; limited by alpha-kept rule, so needs a full-size group. Value M-H (atmospheric scenes), cost S-M |
| 53 | GrayscaleFilter | https://github.com/pixijs/filters/tree/main/src/grayscale | Grey in 3 modes | pw | has: `grayscale` | Other modes (average, max) via shader |
| 54 | HslAdjustmentFilter | https://github.com/pixijs/filters/tree/main/src/hsl-adjustment | Hue, saturation, lightness, colorize | pw | partial: hue, saturation | `lightness` (brightness is multiply) and `colorize` missing; shader. Value S |
| 55 | KawaseBlurFilter | https://github.com/pixijs/filters/tree/main/src/kawase-blur | Cheap multi-tap blur | nb | has: `blur` (implementation detail) | n/a |
| 56 | MotionBlurFilter | https://github.com/pixijs/filters/tree/main/src/motion-blur | Directional blur | nb | missing | Needs directional kernel (row 1 axis blur is the first step). Value M (speed streaks), cost M |
| 57 | MultiColorReplaceFilter | https://github.com/pixijs/filters/tree/main/src/multi-color-replace | Replace several colours | pw | missing | Shader recipe for 2-4 pairs (16 inputs). Value S |
| 58 | OldFilmFilter | https://github.com/pixijs/filters/tree/main/src/old-film | Sepia, noise, scratches, vignette, time seed | pw | missing | Shader recipe: time via input. Value S-M, cost S |
| 59 | OutlineFilter | https://github.com/pixijs/filters/tree/main/src/outline | Outline around alpha silhouette | nb | partial: shape `stroke`; `glow` with big strength; `shadow` | No outline for a picture or group. Value M (stickers, selection), cost M |
| 60 | PixelateFilter | https://github.com/pixijs/filters/tree/main/src/pixelate | Block cells of size n | nb (cell gather) | missing | Pixel-art look. `v.pixels` makes fixed-res pictures, which gives a manual route. Value M, cost M |
| 61 | RadialBlurFilter | https://github.com/pixijs/filters/tree/main/src/radial-blur | Spin blur around a centre | nb | missing | Value S, cost M |
| 62 | ReflectionFilter | https://github.com/pixijs/filters/tree/main/src/reflection | Mirror with wave and fade | nb | partial | Recipe: place picture again with `at({scale:[1,-1]})` under `v.mask` gradient; waves missing. Value M (water), cost S as doc |
| 63 | RGBSplitFilter | https://github.com/pixijs/filters/tree/main/src/rgb-split | Offset R, G, B | nb | partial | Recipe: three copies, each through a shader that keeps one channel, offset with `at`, `blend: "add"`. Value S-M, cost S as doc |
| 64 | ShockwaveFilter | https://github.com/pixijs/filters/tree/main/src/shockwave | Expanding ring distortion | nb (warp) | missing | Value S-M (impact), cost L |
| 65 | SimpleLightmapFilter | https://github.com/pixijs/filters/tree/main/src/simple-lightmap | Light from a lightmap texture | pw (with texture) | has: `lighting`, `v.light` (light.md) | canvas-loop's is richer (shadows, heights) |
| 66 | SimplexNoiseFilter | https://github.com/pixijs/filters/tree/main/src/simplex-noise | Animated noise over image | pw | partial: `v.noise` on draw side; shader needs own noise | A shared WGSL noise snippet in effect-shader.md. Value M, cost S |
| 67 | TiltShiftFilter | https://github.com/pixijs/filters/tree/main/src/tilt-shift | Blur growing away from a band | nb | partial | Recipe: sharp scene, blurred copy under a gradient `v.mask`. Value M (miniature look), cost S as doc |
| 68 | TwistFilter | https://github.com/pixijs/filters/tree/main/src/twist | Twirl around a centre | nb (warp) | missing | Value S, cost L |
| 69 | ZoomBlurFilter | https://github.com/pixijs/filters/tree/main/src/zoom-blur | Radial streaks from a centre | nb | missing | Value S-M, cost M |
| 70 | Blend `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `add`, `difference`, `exclusion`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `saturation`, `color`, `luminosity` | https://pixijs.download/release/docs/filters.BLEND_MODES.html | Standard blends | pw | has: effects.md list (all present) | none |
| 71 | Blend `hue` | n/a (not in pixi's list) | Hue from top, rest from below | pw | has (canvas-loop beyond pixi) | none |
| 72 | Blend `erase` | https://pixijs.download/release/docs/filters.BLEND_MODES.html | Remove pixels | pw | has: style `erase` (effects.md) | none |
| 73 | Blend `linear-burn` | same | a+b-1 | pw | missing | Advanced in pixi (`pixi.js/advanced-blend-modes`). Value S, cost M |
| 74 | Blend `linear-dodge` | same | = add | pw | has as `add` | none |
| 75 | Blend `linear-light` | same | Linear dodge/burn split at half | pw | missing | Value S, cost M |
| 76 | Blend `vivid-light` | same | Burn/dodge split | pw | missing | Value S |
| 77 | Blend `pin-light` | same | min/max clamp by half | pw | missing | Value S |
| 78 | Blend `hard-mix` | same | Posterising blend | pw | missing | Value S |
| 79 | Blend `subtract` | same | b - a | pw | missing | Value S-M (carving light) |
| 80 | Blend `divide` | same | b / a | pw | missing | Value S (flat-field/lightmap division) |
| 81 | Blend `negation` | same | 1 - abs(1 - a - b) | pw | missing | Value S |
| 82 | Blend `min`, `max` | same | Per-channel min/max | pw | missing | Value S; `min` gives order-independent overlap |
| 83 | Blend `none`, `inherit`, `normal-npm`, `add-npm`, `screen-npm` | same | Pixi plumbing; non-premultiplied variants | n/a | n/a: single path in canvas-loop | none |
| 84 | `pixi.js/advanced-blend-modes` import | https://github.com/pixijs/pixijs/tree/dev/src/advanced-blend-modes | 21 shader-based blends; modes without it are GPU fixed-function | n/a | n/a: canvas-loop lists all blends in one place | Pixi caveat: blend changes break batches (performance-tips). Not relevant here |
| 85 | Mask: Graphics mask | https://pixijs.download/release/docs/scene.EffectsMixin.html | Hard shape mask (stencil) | n/a | has: `v.clip` (draw-layout.md) | Perf: clip is costly (start.md "Clip only to a simple shape") whereas pixi's stencil is cheap; notable difference |
| 86 | Mask: Sprite/alpha mask | same | Soft mask from texture alpha | n/a | has: `v.mask` (alpha-proportional, draw-layout.md) | none |
| 87 | Mask `channel: 'red'` (pixi's default for sprites) | same | Luma-style mask | n/a | missing (verified): `v.mask(maskArt, children)` takes no options (`src/scene/recorder/view.ts`) | Mask from a greyscale image without alpha. Value S-M, cost S |
| 88 | Mask `inverse: true` | same | Cut a hole | n/a | partial (verified): no options on `v.mask` or `v.clip`; `erase` inside a group works | An `inverse` flag saves repeating the art. Value M, cost S |
| 89 | Mask: scissor (axis-aligned rect) | https://pixijs.com/8.x/guides/concepts/performance-tips | Fastest mask, no stencil | n/a | partial: `v.clip` with a rect (not stated as fast) | Perf doc could say a rect clip is cheap if true. Value S, cost S |
| 90 | Mask: color mask (`src/rendering/mask/color`) | https://github.com/pixijs/pixijs/tree/dev/src/rendering/mask | Colour-channel write mask | n/a | missing | Value S; rarely needed |
| 91 | `cacheAsTexture` (+ `updateCacheTexture`, `isCachedAsTexture`) | https://pixijs.com/8.x/guides/components/scene-objects/container/cache-as-texture | Snapshot container to one texture | n/a | has: `v.picture` (start.md Pictures) | canvas-loop's is keyed and automatic; richer |
| 92 | `CacheAsTextureOptions` `resolution`, `antialias`, `scaleMode` | https://pixijs.download/release/docs/rendering.CacheAsTextureOptions.html | Tune cached texture | n/a | partial: pictures redraw per scale step (draw-pictures.md); no `scaleMode` | A "pixelated placement" (nearest) option for pictures: value M for pixel-art figures, cost S |
| 93 | Render groups (`isRenderGroup`) | https://pixijs.com/8.x/guides/concepts/render-groups | GPU-side transforms for stable subtrees | n/a | has: picture version reuse (draw-pictures.md "A move reuses them") | none |
| 94 | `RenderTexture` + `renderer.render` | https://pixijs.download/release/docs/rendering.RenderTexture.html | Draw into a texture, `dynamic` resize | n/a | partial: `v.picture`; no feedback, draw-into-previous-frame | Feedback/trails (fade previous frame) missing. Model is a pure fold, so it conflicts. Value M, cost L |
| 95 | `renderer.generateTexture` (`GenerateTextureOptions`: frame, resolution, clearColor, antialias) | https://pixijs.download/release/docs/rendering.GenerateTextureOptions.html | Bake container to a reusable texture | n/a | has: `v.picture` | none |
| 96 | `renderer.extract.pixels` | https://pixijs.download/release/docs/rendering.ExtractSystem.html | Read RGBA | n/a | partial: CLI writes frames; sketch cannot read pixels back | Pure-fold rules forbid a read in `draw`. n/a for sketch. |
| 97 | `extract.base64` / `canvas` / `image` / `download` / `texture` | same | Export formats | n/a | partial: CLI run PNG capture (perf.md `--zoom`, frame files) | A figure "download PNG" button in the page host (embed-html.md) would be small. Value M, cost S |
| 98 | `extract` of 16/32-bit float | https://pixijs.com/8.x/guides/components/renderers | Only via Sprite/Mesh | n/a | n/a | none |
| 99 | Culling (`cullable`, `cullArea`, Culler) | https://pixijs.download/release/docs/scene.Container.html | Skip off-screen objects | n/a | partial: off-screen figures sleep (start.md); per-node culling not documented | Check whether the renderer drops off-canvas shapes. Value S-M for large scrolling scenes, cost S |
| 100 | `ParticleContainer` (dynamicProperties: position, vertex, rotation, color) | https://pixijs.com/8.x/guides/components/scene-objects/particle-container | 100k light sprites with per-particle flags | n/a | partial (corrected from missing): consecutive places of one picture go out as one instanced GPU draw (`src/gpu/draws.ts:143`). Measured headless: 3000 `v.place` calls of one 6 px picture made 2 GPU draws a frame, GPU 0.13 ms, CPU lowering 4.2 ms and encoding 3.7 ms (p50). No emitter helper | GPU side covered; CPU is about 2.6 µs a placement. A helper would add a seeded emitter (state from `t`) and could add one node for N placements. Value M-H, cost S (emitter), M (node) |
| 101 | Particle fields (`x,y,scaleX/Y,rotation,tint,alpha`) | same | Per-particle transform and colour | n/a | partial: `v.place` options `opacity`, `tint`, `at` | Fine as per-instance args to a particle primitive |
| 102 | Resolution / `autoDensity` | https://pixijs.download/release/docs/app.ApplicationOptions.html | Device pixel ratio and CSS sizing | n/a | has: device-pixel snapping, `--ratio` (perf.md) | none |
| 103 | `antialias` option | same | MSAA on main view | n/a | n/a: renderer-owned (brush-gestures.md) | none |
| 104 | `premultipliedAlpha` | same | Compositor alpha assumption | n/a | n/a: straight alpha at the pixel boundary (draw-images.md, effect-shader.md) | none |
| 105 | `roundPixels` | same | Snap to whole pixels | n/a | has: placements snap to whole device pixels (draw-pictures.md) | none |
| 106 | `preference` WebGPU/WebGL/Canvas | https://pixijs.com/8.x/guides/components/renderers | Renderer choice | n/a | n/a: WebGPU only; a missing GPU reports `NoWebGpuError` (embed-html.md) | A WebGL/Canvas fallback is large; not worth it. cost L |
| 107 | `powerPreference`, `preserveDrawingBuffer`, `backgroundAlpha` | https://pixijs.download/release/docs/app.ApplicationOptions.html | Context options | n/a | n/a | none |
| 108 | WebGPU bundles (`beginBundle`/`executeBundle`) | https://pixijs.com/8.x/guides/concepts/performance-tips | Replay recorded draws | n/a | n/a: renderer internal | none |
| 109 | TextureSource types (Image, Canvas, Video, BufferImage, Compressed) | https://pixijs.com/8.x/guides/components/textures | Wrap sources | n/a | partial: `v.image` (PNG/WebP/AVIF/JPEG), `v.pixels` (BufferImage-like) | Canvas and compressed n/a |
| 110 | TextureStyle `scaleMode` / `magFilter` / `minFilter` | https://pixijs.download/release/docs/rendering.TextureStyleOptions.html | Nearest vs linear | n/a | missing (verified): no nearest sampling anywhere in `src/gpu` | Nearest option on `place` for pixel art and `v.pixels`. Value M, cost S |
| 111 | TextureStyle `addressMode` (wrap/repeat/mirror) | same | Tiling outside 0..1 | n/a | missing: no pattern fill (draw-styles.md has none) | Tiled textures (brick, grass). Value M-H, cost M. Check: `v.row`/loops do it by copies |
| 112 | TextureStyle mipmaps, `maxAnisotropy`, `autoGenerateMipmaps` | https://pixijs.com/8.x/guides/components/textures | Smooth minification | n/a | partial: pictures scaled in 2^1/4 steps (draw-pictures.md) | none |
| 113 | Spritesheets | https://pixijs.com/8.x/guides/components/textures | Atlas, frame names, `@0.5x` | n/a | partial: per-pose pictures; start docs say do not pack poses into one sheet | n/a by design |
| 114 | VideoSource | same | Video as texture | n/a | missing | Deterministic headless contract makes video unlikely. n/a by design |
| 115 | SVG textures (`ImageSource` takes SVG, resolution) | same | Rasterised vector images | n/a | missing: images are raster only (draw-images.md) | Vector icons: could be pre-parsed to `v.path`. Value M, cost M-L |
| 116 | Texture garbage collection (`unload`) | https://pixijs.com/8.x/guides/concepts/performance-tips | Free GPU textures | n/a | has: picture budget evicts (start.md Pictures) | none |
| 117 | `transient: true` render targets | https://pixijs.com/8.x/guides/components/renderers | Drop MSAA buffers | n/a | n/a | none |

Pixi-filters an agent can already reproduce with the pointwise `shader` (the alpha-kept rule applies, so overlay filters need a full-size group with a background): grayscale variants, HSL adjustment, adjustment (gamma, per-channel gain), all ColorMatrix presets through matrix inputs, colour overlay, colour replace, multi-colour replace, colour map (up to about 5 stops), colour gradient (not conic), old film, godray, simplex noise, grain, halftone dots, CRT without curvature, cross hatch (`hatching`), simple lightmap (`lighting`). Group composition plus a pointwise shader gives bloom, RGB split, tilt shift, reflection and backdrop blur. Not possible today: displacement, bulge-pinch, twist, shockwave, glitch, pixelate, motion, radial and zoom blur, convolution, emboss, ascii, CRT curvature.

### Interaction, structure and application

Short URLs: D = `https://pixijs.download/v8.23.0/docs/` (API reference, `.md` form); G = `https://pixijs.com/8.x/guides/`.

| # | Feature | URL | What it does | canvas-loop status | Adoption note (value for agent figures / cost) |
|---|---|---|---|---|---|
| 1 | `eventMode` none/passive/auto/static/dynamic | G components/events | Per-object switch for whether it is hit-tested and emits events | partial: only named drawings take hits (`start.md` "Only named drawings take a hit") | Named = static already. A way to mark a named drawing non-blocking (`none`) is missing. Low value. S |
| 2 | `dynamic` mode (re-hit every frame while pointer still) | G components/events | Re-tests a pointer that has not moved when a target moves under it | missing: hits come from last drawn frame, only on a message (`input-hits.md`) | Hover over a moving thing updates with no mouse move. Matters for orbit/physics figures. M |
| 3 | `hitArea` (Rectangle/Circle/Polygon/`contains`) | G components/events; D scene.Container.html.md | Hit shape independent of painted shape | partial: workaround is a larger `fill: "transparent"` shape under same name (`start.md`) | High: agents forget the 40px finger target. A `hit` style key (pad or shape) removes the idiom. S-M |
| 4 | `interactiveChildren` | G components/events | Skip a subtree during hit testing | missing | Little value; `targets` is a path. A `name`-level "opaque/blocking" flag would be the analogue. S |
| 5 | `cursor` property + `cursorStyles` registry | G components/events; D events.EventSystem.html.md | Per-object cursor, named styles, url cursors | partial: `v.cursor(kind)` per frame (`draw-basics.md`) | Per-name cursor (`name` -> `pointer`) would save agents a hit lookup in `draw`. S |
| 6 | `pointerdown/up/move/tap/cancel/over/out/enter/leave` | G components/events | Pointer-unified events | partial: `mousedown/up/move/leave` only (`start.md` Msg) | No `cancel`, no per-target enter/leave. Derivable from `target` change. S |
| 7 | `pointerupoutside`, `mouseupoutside`, `touchendoutside` | G components/events | Release away from the pressed object | has: "a press always ends with mouseup" (`input-messages.md`) | Covered; `update` compares `target` to press target. n/a |
| 8 | `pointertap`/`click`/`tap` | G components/events | Press and release on same object | missing: agents derive click from down+up targets | A `click` msg with the target removes boilerplate and double-count bugs. S |
| 9 | `rightdown`, `rightup`, `rightclick`, `contextmenu` | G components/events | Right button events | missing: mouse msgs have no button | Low for teaching figures (phone first). S |
| 10 | `wheel` event / `FederatedWheelEvent` | G components/events; D events.FederatedWheelEvent.html.md | Wheel delta over an object | missing (verified): no wheel in `Msg` (`src/core/tea.ts`); `src/browser/canvas-dom.ts` binds no wheel listener | Zoom and scroll figures; take the wheel only while the figure is engaged, so the page still scrolls. S-M |
| 11 | `globalpointermove` / `globalmousemove` / `globaltouchmove` | G components/events | Move events regardless of target | partial: `mousemove` fires over canvas; none from outside (`input-messages.md`) | Drag-off-canvas continues already. Hover trail outside canvas not needed. n/a |
| 12 | `touchstart/move/end/cancel` multi-touch | G components/events | Touch lifecycle, several fingers | missing: touch collapsed to mouse | Pinch/rotate figures. Needs `pointerId` on msgs. M |
| 13 | Capture phase (`pointerdowncapture`), `stopPropagation` | G components/events | Parent intercepts before child | n/a: `targets` gives the full path; `update` decides | Fine as is. n/a |
| 14 | `on/once/off/addEventListener`, `onclick` props | G components/events | Listener APIs | n/a: TEA fold replaces listeners | By design. n/a |
| 15 | Event object: `global`, `getLocalPosition(container)` | D events.FederatedPointerEvent.html.md | Pointer in a container's local space | partial: `x,y` canvas only; `v.toCanvas` goes local->canvas (`draw-basics.md`) | A `local` coordinate per hit name (position in the named `v.at`) removes inverse-transform math. M |
| 16 | `button`/`buttons`, `altKey/ctrlKey/metaKey/shiftKey` | D events.FederatedPointerEvent.html.md | Buttons held, modifiers | missing (verified): mouse messages carry `x, y, target, targets` only (`src/core/tea.ts`); the browser already listens to pointer events (`src/browser/canvas-dom.ts:64`) | Shift-drag, alt-click variants. The data is in hand; the cost is message fields, events files and transcript. S |
| 17 | `detail` (click count) | D events.FederatedPointerEvent.html.md | Click count in ~200 ms | missing (verified, as row 16) | Double-click needs wall time; a frame-based count is deterministic. S |
| 18 | `pointerType`, `pointerId`, `isPrimary` | D events.FederatedPointerEvent.html.md | Mouse/pen/touch and which finger | missing (verified, as row 16) | Hover hints only for a mouse; `pointerId` is the base for multi-touch. S-M |
| 19 | `pressure`, `tiltX/tiltY`, `twist`, `azimuthAngle`, `altitudeAngle`, `width/height` | D events.FederatedPointerEvent.html.md | Pen and touch pressure/tilt/contact size | missing (verified, as row 16); brush `gesture.pressure` is a scripted curve (`brush-gestures.md`) | Live pen pressure drives brush width. Needs pressure samples in events files for headless replay. M |
| 20 | `movementX/Y`, `offset`, `client`, `page`, `screen` coordinate spaces | D events.FederatedPointerEvent.html.md | Alternate coordinate spaces | n/a: canvas logical px only (`input-messages.md`) | `movement` delta is trivial to derive. n/a |
| 21 | `getCoalescedEvents` / predicted events | D events.FederatedPointerEvent.html.md | (not documented in the reference page) | n/a | Fast strokes lose samples between frames; not documented by Pixi, skip. n/a |
| 22 | `eventFeatures` (`move`, `globalMove`, `click`, `wheel`) | G components/events | Turn event families off | n/a | Runtime concern. n/a |
| 23 | `EventSystem`: `autoPreventDefault`, `domElement`, `resolution`, `setTargetElement`, `mapPositionToPoint` | D events.EventSystem.html.md | Bind events to an element, map DOM to world px | has: "drag does not scroll the page"; aspect-correct input (`embed-html.md` Log and layout) | n/a |
| 24 | `EventBoundary.hitTest(x, y)` | D events.EventBoundary.html.md | Return the container at a point | partial: the hit scene is internal; `--scene` prints names (`input-hits.md`) | A pure `u.hit(x, y)` (names at a point of the last frame) lets keyboard/pointer-free logic query. M |
| 25 | `EventBoundary.propagationPath`, `composedPath` | D events.EventBoundary.html.md | Ancestors from root to target | has: `msg.targets` | n/a |
| 26 | `moveOnAll`, `enableGlobalMoveEvents`, `addEventMapping` | D events.EventBoundary.html.md | Custom boundaries, custom event mapping | n/a | Multiple boundaries for nested UIs: not needed. n/a |
| 27 | Drag patterns | G components/events | Page documents no drag recipe (listed "not documented") | has: mode union drag example (`input-messages.md`, `bounce` example) | n/a |
| 28 | `isInteractive()` | D scene.Container.html.md | Query interactivity | n/a | n/a |
| 29 | Accessibility plugin: `accessible` | G components/accessibility; D accessibility.html.md | Invisible DOM overlay per object so keyboard/screen readers reach it | missing (grep "aria/accessib/alt": none for a11y) | Highest value: figures are inaccessible canvases. Derive overlay from named drawings. M-L |
| 30 | `accessibleTitle`, `accessibleHint` (aria-label), `accessibleText` | G components/accessibility | Name/description a screen reader announces | missing | A `label` on named drawings plus a figure-level `describe(model)` export (like `activity`) fits TEA. M |
| 31 | `accessibleType` (button/div), `accessiblePointerEvents`, `accessibleChildren` | G components/accessibility | Role of overlay, pointer-events, hide subtree | missing | Role per name (`button`, `slider`). S once #29 exists. S |
| 32 | `tabIndex` and Tab focus order | G components/accessibility | Keyboard focus order across objects | partial: canvas itself is in tab order, takes focus on press (`embed-html.md` Keys) | Per-name focus and Enter/Space -> synthesized click msg. M |
| 33 | `AccessibilityOptions` (`enabledByDefault`, `activateOnTab`, `debug`, `deactivateOnMouseMove`) | G components/accessibility | When overlay activates, debug view | missing | Activate on first Tab keeps cost off mouse users. Part of #29. S |
| 34 | `setAccessibilityEnabled`, `isActive`, `isMobileAccessibility` | G components/accessibility | Runtime toggle | missing | Part of #29. S |
| 35 | Accessibility not in Web Worker | G components/accessibility | Needs main-thread DOM | n/a | canvas-loop headless has no DOM either; headless skips overlay. n/a |
| 36 | `pivot` | D scene.Container.html.md | Rotation/scale center | missing (verified, as drawing row 84) | `pivot: [x, y]` in `v.at` removes the translate-rotate-translate idiom. S |
| 37 | `origin` (experimental pivot without move) | D scene.Container.html.md | Rotate/scale around a point, position unchanged | missing | Same as #36. S |
| 38 | `skew` | D scene.Container.html.md | Parallelogram deform | has: `v.at({ skew })` (`draw-layout.md`) | n/a |
| 39 | `position/scale/rotation/angle`, `localTransform`/`worldTransform`/`getGlobalTransform` | D scene.Container.html.md | Transform stack and queries | partial: `v.at` options; no transform query, `v.toCanvas` for points | `v.matrixOf(scope)` unlikely needed. S |
| 40 | `zIndex` + `sortableChildren` + `sortChildren` | G components/scene-objects/container; D scene.Container.html.md | Draw order independent of list order | missing (verified): no `z` on any options type (`src/core/paint.ts`); list order is draw order | Selected item on top without reordering the model. Sorting in `draw` works today. S-M |
| 41 | `RenderLayer` (`attach/detach`, `sortFunction`, `sortableChildren`) | D core-concepts-4.html.md; D scene.RenderLayer.html.md | Draw an object at the layer's place while keeping parent transforms | missing | Draw a label in a top layer while its transform follows a parent. Real need: tooltips on moving things. M |
| 42 | `getBounds()` / `getLocalBounds()` / `Bounds` (`addFrame`, `applyMatrix`, `containsPoint`, `fit`, `pad`, `rectangle`) | D scene.Container.html.md; D rendering.Bounds.html.md | Bounds in world/local space | partial: `v.bounds(drawing)` layout box, `textBounds` (`draw-layout.md`) | Missing: bounds of a named drawing from `update`, and world-space bounds under transforms. M |
| 43 | `boundsArea` | D scene.Container.html.md | Fixed bounds instead of measuring | n/a: `v.bounds` is only for layout; pictures take `width/height` (`start.md`) | n/a |
| 44 | `toLocal` / `toGlobal` / `getGlobalPosition` | D scene.Container.html.md (listed as links, no detail on page) | Convert points between spaces | partial: `v.toCanvas` goes one way. `src/scene/mat.ts` has `invert` and `apply`, not exported | `v.fromCanvas` for a pointer in a transformed frame. S |
| 45 | `label`, `getChildByLabel`, `getChildrenByLabel` (regex, deep) | G components/scene-objects/container | Find nodes by label | partial: `name` + `msg.targets` + `--scene` (`input-hits.md`); no lookup | Finding by name matters only for tools; agents keep ids in the model. n/a-S |
| 46 | `addChild/removeChild/reparentChild`, `swapChildren` | G components/scene-objects/container | Mutable tree edits | n/a: drawing is a pure return value | By design. n/a |
| 47 | Container events (`added`, `removed`, `childAdded`, `visibleChanged`, `destroyed`) | G components/scene-objects/container | Tree lifecycle events | n/a | n/a |
| 48 | `visible`, `renderable`, `alpha`, `tint`, `blendMode` on every container | D scene.Container.html.md | Common appearance props | has: group `opacity`, `blend`, `tint` on `place` (`start.md` Pictures) | `visible` is `cond && node`. n/a |
| 49 | `filters` / `filterArea` / `mask` / `setMask` | D scene.Container.html.md | Filters and masks on any container | has: `effects`, `v.mask`, `v.clip` (`draw-layout.md`) | Covered by another mining area. n/a |
| 50 | `cacheAsTexture`, `updateCacheTexture`, `isCachedAsTexture` | D scene-2.html.md | Cache a subtree as a texture | has: `v.picture` with `deps` (`start.md` Pictures) | Pictures are stronger. n/a |
| 51 | `isRenderGroup`, `enableRenderGroup` | D scene.Container.html.md | Separate GPU transform group | n/a: retained-mode optimisation | n/a |
| 52 | `onRender` callback | D core-concepts-2.html.md | Per-object per-frame hook | n/a: breaks purity | n/a |
| 53 | `destroy({ children, texture, textureSource })` | D scene.Container.html.md; D core-concepts-6.html.md | Free GPU resources | n/a: pictures kept within a memory budget (`start.md`) | n/a |
| 54 | `Culler`, `CullerPlugin`, `cullable`, `cullArea`, `cullableChildren` | D app-3.html.md; G concepts/performance-tips | Skip off-screen objects | partial: a scrolled-off figure sleeps (`start.md`); no per-node culling | A "camera" scene bigger than canvas: auto-skip off-canvas nodes in `draw`. Probably done in renderer already. S |
| 55 | `Application.init` options: `resizeTo`, `autoDensity`, `resolution`, `antialias`, `background`, `backgroundAlpha`, `width`/`height`, `preference`, `powerPreference`, `canvas`, `format` | D app.html.md; G components/application | Canvas setup | partial: `canvas = { width, height }`; WebGPU only; shrinks to fit narrow column (`embed-html.md`); resize debounce 150 ms (`README.md`) | `resolution` and `backgroundAlpha` (transparent figure over a page) are the candidates. S |
| 56 | `backgroundAlpha` / transparent canvas | D app.html.md | Canvas transparent over the page | missing: `v.background` explicit | Figures that sit on page color (dark mode). S-M |
| 57 | `ResizePlugin` (`resizeTo`, `resize`, `queueResize`, `cancelResize`) | D app-2.html.md | Auto size to window/element | partial: CSS shrink, fixed logical size (`embed-html.md`) | A figure that redraws at the container's aspect (`canvas.fit`) would help phones. M-L |
| 58 | `TickerPlugin`: `autoStart`, `sharedTicker`, `start/stop`, manual `update()`+`render()` | D app-1.html.md | Start/stop and manual frame stepping | has: transport play/pause/restart; headless frames (`embed-html.md`, `contract.md`) | n/a |
| 59 | Ticker `speed` | D ticker.html.md | Scale time for all listeners | missing: time is frame count, `t = frame/60` (`start.md`) | A `speed` param on the runtime (slow motion for explanation) with ticks-per-frame; stays deterministic. M |
| 60 | Ticker `minFPS`/`maxFPS`, `deltaTime`, `elapsedMS`, `deltaMS`, `FPS` | D ticker.html.md | Frame-rate caps and delta | n/a: no wall clock by design; `--fps` headless (`README.md`) | `maxFPS` 30 for battery: runtime-level, no sketch API. n/a |
| 61 | Ticker priorities (`UPDATE_PRIORITY` HIGH/NORMAL/LOW), `add/addOnce/remove` | D ticker.html.md | Order of listeners | n/a: one `update` fold per message | n/a |
| 62 | `hello`, `preserveDrawingBuffer`, `multiView`, `clearBeforeRender`, `premultipliedAlpha`, `useBackBuffer`, `transient`, `skipExtensionImports` | D app.html.md | Renderer internals | n/a | n/a |
| 63 | GC options `gcActive`, `gcMaxUnusedTime`, `gcFrequency` | D core-concepts-6.html.md | Texture GC | n/a: picture memory budget (`start.md`) | n/a |
| 64 | Custom Application plugins (`ExtensionType.Application`) | G components/application | Extend app via plugin class | n/a | Hosts use `mountSketch` opts. n/a |
| 65 | `DOMAdapter` (`BrowserAdapter`, `WebWorkerAdapter`, custom Node adapter) | G concepts/environments | Run in worker or headless | has: headless `cli` renders without a browser (`contract.md`) | Worker mount (figure off main thread) for heavy sketches: M-L, low need. n/a |
| 66 | Testing story | none found (searched environments guide, CONTRIBUTING 404) | Docs have no test/headless guidance | has: events file as test, engagement verdicts, double-run diff (`input-messages.md`, `contract.md`) | canvas-loop is ahead. n/a |
| 67 | `Assets.load`, `get`, `unload`, cache, aliases | G components/assets; D assets.Assets.html.md | Async load and cache | has (static): `export const images` (`draw-images.md`); no async by design | n/a |
| 68 | Bundles, manifests, `loadBundle`, `backgroundLoad`, `backgroundLoadBundle` | D assets-2.html.md; D assets-3.html.md | Group and preload | n/a: assets are import-time, decoded before `init` | n/a |
| 69 | Resolver: `{png,webp}` globs, `@{1,2}x` suffix, `basePath`, `data` | D assets-1.html.md | Pick format/resolution | partial: formats listed in `draw-images.md`; no resolution variants | Hi-DPI images picked by scale; costs authoring. S-M |
| 70 | Load strategies (`throw`/`skip`/`retry`, `retryCount`, `onProgress`, `onError`) | G components/assets | Failure handling and progress | n/a | n/a |
| 71 | Web fonts `loadWebFont` (`.ttf/.otf/.woff/.woff2`, `data.family`) | D assets.loadWebFont.html.md | Load a font file, use as `fontFamily` | missing: "Which fonts exist depends on the machine" (`draw-text.md`) | Real: headless and browser measure fonts differently. A `fonts` export (like `images`) loaded before `init` makes text identical. M |
| 72 | Bitmap fonts: `.fnt`/`.xml` load, `BitmapFont.install` (`chars`, `padding`, `resolution`, `textureStyle`), SDF/MSDF `distanceField` | D text.BitmapFont.html.md | Glyph-atlas text, cheap to change | missing | Not needed: pictures cache text. n/a-M |
| 73 | `Matrix` (`append/prepend/apply/applyInverse/invert/decompose/setTransform`, `IDENTITY`) | D maths.Matrix.html.md | 2D affine algebra | partial: `v.at({ matrix })` takes a 6-array; no Matrix helper (`draw-layout.md`) | A pure `/geometry` `matrix` set (compose, invert, apply) for hand-built transforms. S-M |
| 74 | `Point` + `math-extras` (`add`, `subtract`, `multiply`, `dot`, `cross`, `normalize`, `magnitude`, `project`, `reflect`, `rotate`) | D maths.Point.html.md | Vector math on points | partial (verified): `/geometry` exports only `angle, box, dist, lerpPoint, polar, ring, twoBone, wobble` (`src/exports/geometry.ts`) | High: agents hand-write `Math.hypot` and rotations. `add, sub, scale, dot, cross, norm, rot, reflect, project`. S |
| 75 | `ObservablePoint` | D maths.ObservablePoint.html.md | Point that calls back on change | n/a: models are frozen values | n/a |
| 76 | `Rectangle` (`contains`, `containsRect`, `intersects`, `intersection`, `union`, `fit`, `pad`, `enlarge`, `ceil`, `strokeContains`) | D maths.Rectangle.html.md | Rect ops and hit tests | partial: `box(x,y,w,h)` corners only (`helpers.md`); `Bounds` type exists | `/geometry` rect helpers (overlap, union, pad, fit) for collision and layout. S |
| 77 | `Circle`, `Ellipse`, `RoundedRectangle`, `Triangle` `contains` / `strokeContains(x,y,width,alignment)` | D maths.Circle.html.md; maths.RoundedRectangle.html.md; maths.Triangle.html.md | Point-in-shape and point-on-stroke | missing as values (verified). The hit walk (`src/scene/hit.ts`) tests points against shapes internally, on the recorded scene | Model-space collision without drawing: ball in zone, click inside triangle. S |
| 78 | `Polygon` (`contains` raycast, `containsPolygon`, `isClockwise`, `strokeContains`, `closePath`, `getBounds`) | D maths.Polygon.html.md | Polygon tests | missing as values | Same as #77; `isClockwise` for winding. S |
| 79 | `groupD8`, `floatEqual`, `lineIntersection`, `segmentIntersection`, `isPow2`/`nextPow2`, `DEG_TO_RAD`/`RAD_TO_DEG`/`PI_2` | D llms.txt "Optional" section (maths.*) | Small math utilities | missing: no `lineIntersection`, `segmentIntersection` | Segment/line intersection is a recurring need in geometry figures. S |
| 80 | `Color` input: names, hex 3/4/6/8, `rgb()/rgba()` strings, `{r,g,b[,a]}`, arrays, `Float32Array`, `hsl()`, `{h,s,l}`, `{h,s,v}` | G components/color; D color.Color.html.md | Parse many forms | partial: CSS strings incl. `hsl`, `oklch`, `color-mix` (`draw-styles.md`); `/color` works on OKLCH triples (`helpers.md`) | No parser from a CSS string to a triple. S |
| 81 | `Color` methods: `toHex`, `toHexa`, `toRgba`, `toNumber`, `toArray`, `setAlpha`, `multiply`, `premultiply`, `isColorLike` | D color.Color.html.md | Convert and combine | partial: `/color` has `oklch`, `mix`, `shift` (`helpers.md`) | `alpha(c, a)`, `toHex` for params/labels. S |
| 82 | `isMobile`, `isSafari`, `isWebGLSupported`, `isWebGPUSupported` | D utils.html.md | Environment checks | partial: `NoWebGpuError`/`NoGpuAdapterError` via `onError` (`embed-html.md`) | n/a |
| 83 | `path`, `uid`, `clean`, `removeItems` | D utils.html.md | Small utils | n/a | n/a |
| 84 | `@pixi/layout` flexbox (Yoga): `justifyContent`, `alignItems`, `gap`, `flexWrap`, `alignContent`, % sizes, `objectFit`, `objectPosition`, `overflow`, `backgroundColor`, `borderRadius`, `layout: true` | https://github.com/pixijs/layout | Flexbox for any object | partial (verified): `FlowOptions` is `x, y, gap, align, valign, name` (`src/core/paint.ts`) | Missing: wrap, grow/shrink, space-between, padding. Wrap and space-between first: label grids, legends. M |
| 85 | `@pixi/ui` Slider, DoubleSlider, CheckBox, RadioGroup, Select, Input, Button/FancyButton, ProgressBar, CircularProgressBar, ScrollBox, List, Dialog, Drawer, Switcher, TapCounter | https://pixijs.io/ui/ | Prebuilt widgets | partial: `v.control` places native slider/field/checkbox/select/text/button (`input-params.md`) | Missing: ScrollBox, RadioGroup, DoubleSlider, ProgressBar (drawn), Dialog. Agents can draw these from names; helper components cheaper than primitives. M |
| 86 | `@pixi/sound`: pause/resume, independent volume, layered instances, filters (Reverb, Distortion, Equalizer, Stereo, Telephone) | https://github.com/pixijs/sound | Audio manager | partial: voices with `gain`, `rate`, `duration`; no filters, pause (`sound-voices.md`) | Reverb on a voice (`pad` in a room). README lists nothing more. M |
| 87 | `@pixi/devtools` | https://github.com/pixijs/devtools | Chrome extension to inspect the scene | partial: `--scene` outline, `--outline`, `--timing` (`perf.md`) | Agents cannot use an extension; n/a |
| 88 | `@pixi/react` (`extend`, `<Application>`, `useApplication`, `pixi*` JSX) | https://react.pixijs.io/getting-started/ | React reconciler over Pixi | partial: `<SketchFigure>` React figure exists (`embed-html.md`) | n/a |
| 89 | `@pixi/particle-emitter` behaviors (`alpha`, `scale`, `color`, `moveSpeed`, `rotationStatic`, `spawnShape`, `textureSingle`), `lifetime`, `frequency`, `particlesPerWave`, `maxParticles`, `emitterLifetime` | https://github.com/pixijs/particle-emitter | Particle effects from config | missing (verified): nothing in `/motion` or `/random` emits particles | A pure `emit(config, t, seed)` giving particle states from time. Sparks, rain, confetti. S-M |
| 90 | `ParticleContainer` / `Particle` | D scene-17.html.md | Fast many-sprite rendering | partial: places of one picture batch into one instanced draw (effects row 100) | n/a |
| 91 | `pixi-tilemap` `CompositeTilemap`, `tile()` | https://github.com/pixijs/pixi-tilemap | Tile grids | n/a: picture + loop | n/a |
| 92 | Spine (`state`, `timeScale`, skins; v7 repo read) | https://github.com/pixijs/spine | Skeletal animation | n/a: `/creature` gait and `twoBone` cover simple rigs (`helpers.md`) | n/a |
| 93 | `@pixi/gif` (play, stop, loop, speed, goto frame) | https://github.com/pixijs/gif | Animated GIF sprite | partial: animated images draw only default/first frame (`draw-images.md`) | Frame-clocked playback of an animated image from `t`. Cheap and deterministic. S-M |
| 94 | Performance tips: `interactiveChildren=false`, rectangle hitArea, group by blend, prefer rect masks, avoid per-frame Text, `container.filters=null` | G concepts/performance-tips | Tuning advice | has: `perf.md` warnings, "Clip only to a simple shape" (`start.md`) | n/a |

## Ranked candidates

Value is for figures that agents write. Fit is how the feature maps onto a pure `draw` that renders the same headless (Dawn) and in a browser.

1. **Accessible names on named drawings.** From the accessibility plugin (interaction rows 29-34). A named drawing takes an optional label and role; a browser figure keeps a hidden, focusable DOM layer over named drawings; Enter or Space sends the same press a pointer would. Value high: Bee Box cards are canvases that screen readers cannot read. Cost M-L. Fit good: the overlay is a browser side effect of the returned drawing; headless lists the names in the transcript. Evidence: worksheet judges marked canvas text unreadable to assistive tech; issue `canvas-loop-canvas-text-dom-mirror`; `canvas-loop-control-tab-order` for the tab order.
2. **Values in `/geometry`.** From `Point` math-extras, `Rectangle`, `Circle`, `Polygon` and `segmentIntersection` (interaction rows 74, 76-79). Vector ops, point-in-shape, rect overlap and union, segment intersection. Value high: collision and hit math in `update` is hand-written today. Cost S. Fit exact: pure functions. Evidence: `src/exports/geometry.ts` exports eight helpers, none of these; `src/scene/hit.ts` already does point-in-shape tests internally.
3. **Pointer details on messages.** From `FederatedPointerEvent` (interaction rows 8, 16-18). Modifier keys, button, a click with count, and `pointerType`. Value medium: shift-drag, alt-click, double-click, mouse-only hover. Cost S: the browser already receives pointer events (`src/browser/canvas-dom.ts:64`); the work is message fields, events files and the transcript. Fit good: a frame-counted click count stays deterministic.
4. **A hit pad or hit shape.** From `hitArea` (interaction row 3). A `hit` key beside `name` that grows or replaces the hit area. Value medium-high: it removes the transparent-shape idiom that agents forget, and the small-finger miss. Cost S-M. Fit good. Evidence: the character judge suggested a creature-local `hitArea`.
5. **A multiplying `tint` on `v.place`.** From `sprite.tint`. Today `tint` moves colours toward a colour by its alpha, which flattens contrast. Value high for time of day and state colouring on one kept picture. Cost S. Fit good: per pixel at placement. Evidence: the dusk build recoloured baked sky, hills and clouds every frame through `tint` (`dusk/pixi/src/main.ts:514-546`).
6. **Styled runs that wrap.** From `tagStyles` (drawing row 70). Runs that carry `fill` and weight and wrap, and possibly a tagged-string input. Value high for worksheets and annotated diagrams. Cost M. Fit good: pure layout. Evidence: issue `canvas-loop-styled-text-wrap`; the canvas-loop worksheet hand-wrapped its runs.
7. **SVG path data and arc commands.** From `svg()` and `arcTo`/`arcToSvg` (drawing rows 6-8, 20). A parser from a `d` string to `PathCommand`s, and `arc` commands inside a path. Value high: agents write SVG path data fluently and can reuse icons. Cost S-M for the `d` parser; full SVG import is L and not proposed. Fit good: data in, data out. Evidence: the worksheet PixiJS build had a `moveTo`-before-`arc` bug.
8. **`pivot` in `v.at`.** From `Container.pivot` (drawing row 84, interaction rows 36-37). Value medium: rotating about a point needs a translate-rotate-translate pair, a common slip. Cost S. Fit exact.
9. **Font files declared beside the sketch.** From `Assets` web fonts (drawing row 65, interaction row 71). `export const fonts`, decoded before `init` like images. Value high for determinism: headless and browser measure machine fonts differently, so hits near text edges can differ. Cost M-L: headless rasterisation must load bytes; licensing and size limits. Fit improves determinism.
10. **A wheel message.** From `FederatedWheelEvent` (interaction row 10). Value medium: zoom and scroll figures. Cost S-M: the rule for when the figure takes the wheel from the page is the real work. Fit good.
11. **A seeded particle emitter.** From `@pixi/particle-emitter` and `ParticleContainer` (effects row 100, interaction row 89). See [Particles](#particles-what-exists). Value medium-high for sparks, rain and confetti. Cost S for the pure emitter; M for a batched node. Fit exact for the emitter. Evidence: the worksheet and physics builds moved sparks by hand in both libraries.
12. **Opacity and width ramped along a stroke.** From `MeshRope`. Value medium: trails, comet tails, ribbons. Cost S-M. Fit good. Evidence: both Fourier builds banded the trail by hand (`fourier/pixi/src/main.ts:187-200`); issue `canvas-loop-fading-trail`.
13. **A picture as a repeating fill.** From `FillPattern`, `TilingSprite` and texture `addressMode` (drawing rows 44, 78; effects row 111). `fill: v.pattern(picture, { scale, rotate, offset })`. Value medium: brick, fabric, hatched regions, scrolling ground. Cost M. Fit good: the tile is a kept picture.
14. **Stroke details.** From `StrokeStyle` and `roundRect` (drawing rows 10, 31, 34, 36). `dashOffset`, per-corner radii and `miterLimit` are S each; stroke alignment (inside, outside) is M. Value medium: marching ants, tabs, exact-size outlined badges. Fit exact. Evidence: source confirms none exist (`src/scene/recorder/style.ts`, `src/scene/geometry/dash.ts`).
15. **An `outline` effect.** From pixi-filters `OutlineFilter` (effects row 59). A hard edge around a group, as `glow` is a soft one. Value medium: stickers, selections, labels over images. Cost M: a dilation with a known reach. Fit good. Try `glow` with a high `strength` first.

Later, with reasons:
- Pen pressure and tilt (interaction row 19): live pressure would drive brush width, but headless replay needs pressure in events files (M).
- Per-axis blur, then motion and zoom blur (effects rows 1, 56, 69): per-axis is S, since the renderer already blurs each axis separately.
- Nearest-neighbour placement and `v.mask` modes (inverse, luma) (effects rows 87, 88, 110): S each; low demand.
- A `z` key (interaction row 40): sorting in `draw` works today.
- Wrapping `v.row` (interaction row 84): with issue `canvas-loop-reflow-at-narrow-width`.
- Glyph positions as data for per-character motion (drawing row 72): M.
- A two-circle radial gradient with an offset focus (drawing row 39): S-M.
- A doc page of tested pointwise shader recipes and group compositions (effects top-10 items 3 and 4): S, docs only.
- Neighbour reads in the `shader` effect (effects rows 22, 31): L; the deferral in `beebox/docs/implemented-plans/canvas-loop-shader-effect.md` ("Open design questions") stands.

### Particles: what exists

The effects pass ranked a particle primitive first; the earlier survey said placements already go out as one instanced draw. Both are partly right. `src/gpu/draws.ts:143` sends consecutive draws with the same pipeline and textures as one instanced draw. A headless run of 3000 `v.place` calls of one 6 px picture, each with its own opacity, made 2 GPU draws a frame: GPU 0.13 ms, CPU lowering 4.2 ms and encoding 3.7 ms (p50 over 60 frames, `--timing`). The GPU cost is covered. The CPU cost is about 2.6 µs a placement, so a 60 fps frame holds a few thousand. A different blend or texture between placements breaks the batch. A particle helper would still add two things: a seeded, pure emitter (`emit(config, t, seed)` giving positions, ages and colours from time), which removes the hand-written spark code the worksheet and physics builds had; and, only if a figure needs tens of thousands, one node holding N placements, to cut the CPU cost per item. The first is cheap and fits `/motion` or `/random`; the second can wait.

## Docs gaps

| Feature | Where it is in code | Evidence | Doc to change |
|---|---|---|---|
| Holes by winding: an inner subpath drawn the other way round cuts a hole in a fill, and hits follow the same rule | `src/gpu/shader-draw.ts` (nonzero coverage); `src/scene/hit.ts` ("a fill by nonzero winding") | Headless render: a square with a reversed inner square showed a hole; the same with both squares clockwise did not | `draw-shapes.md` (`path`), and `draw-styles.md` where it says a stroked ring misses inside |
| Placements of one picture batch into one instanced GPU draw | `src/gpu/draws.ts:143` | 3000 placements, 2 GPU draws a frame, GPU 0.13 ms (see [Particles](#particles-what-exists)) | `draw-pictures.md` "Each drawing call is a draw of its own": say it holds for shapes, and that repeated placements of one picture are cheap on the GPU and cost about 2-3 µs each on the CPU |

## Fetch failures and unverified items

Fetch failures, by pass:
- Drawing and text: `scene.TextStyle.html` returned 403; the split-text and text-styling guide pages returned 404; the `FillGradient` page omits `GradientOptions`, `PatternRepetition` and `TextureSpace`; the sprite guide omits tint and `roundPixels`. These rows cite the `pixijs/pixijs` source (`dev` branch) instead.
- Effects and rendering: the `pixijs.com/8.x/guides` index is rendered by script and came back empty; guessed guide URLs for blend modes, masking and culling returned 404; `culling.Culler.html` and `rendering.MaskOptionsAndMask.html` returned 403; the pixi-filters demo page was empty, so the filter list comes from the README. The advanced blend list comes from the `advanced-blend-modes` directory listing.
- Interaction and application: the guides index was empty (the page list came from `pixijs.com/llms.txt`); render-layers, culler, third-party and ecosystem guides returned 404, as did the `@pixi/layout` docs, so layout facts come from its README; the devtools, sound, react and spine READMEs were thin (the spine README describes the v7 build); no ecosystem index or testing page was found.

Unverified:
- The fetch tool summarises pages with a small model, so defaults and option lists are as it reported them.
- The pointwise / neighbourhood labels in the effects table are the mining agent's judgement.
- Rows not on a ranked list keep the docs-only status. Two were seen in passing and are worth a check: whether the `blur` effect darkens at the canvas edge (effects row 2; the `blur2` edge hold is used by painterly effects, not by `blur`), and whether the renderer skips off-canvas nodes (effects row 99, interaction row 54).
- How `tagStyles` combines with `wordWrap` (the 8.16 notes do not say).
- Whether `glow` with a high `strength` already gives an acceptable outline.
- `ColorMask` behaviour (only a directory name was found).
- Versions: the interaction pass read the v8.23.0 reference; the other two read the `release` docs and the `dev` branch source on 2026-11-22.

## Dispositions

| Idea | Disposition | Traced to | Next step |
|---|---|---|---|
| Accessible names and a DOM overlay for named drawings | Adapt | `issues/features/2026-11-22-canvas-loop-canvas-text-dom-mirror.md`; `canvas-loop/docs/input-hits.md` | Add PixiJS's model (label, role, activate on Tab, Enter as a press) to that issue |
| Vector, shape and intersection values in `/geometry` | Adopt | `canvas-loop/src/exports/geometry.ts`; `canvas-loop/docs/helpers.md` | File a feature issue |
| Modifiers, button, click count, pointer type | Adopt | `canvas-loop/src/core/tea.ts` (`Msg`); `canvas-loop/src/browser/canvas-dom.ts` | File a feature issue; include the events-file format |
| Hit pad or hit shape | Adapt | `canvas-loop/docs/input-hits.md` (transparent shape idiom); character judge note | File a feature issue |
| Multiply `tint` on `place` | Adopt | `canvas-loop/docs/draw-pictures.md` (`tint`); `dusk/pixi/src/main.ts:514-546` | File a feature issue |
| Styled runs that wrap; tagged strings | Adapt | `issues/features/2026-11-22-canvas-loop-styled-text-wrap.md` | Add `tagStyles` as an input shape to weigh |
| SVG path data parser and arc path commands | Adopt | `canvas-loop/src/core/paint.ts` (`PathCommand` has no arc) | File a feature issue |
| `pivot` in `v.at` | Adopt | `canvas-loop/src/core/paint.ts` (`AtOptions`) | File a feature issue |
| Declared font files | Adapt | `canvas-loop/docs/draw-text.md`; `canvas-loop/docs/input-hits.md` (known gaps); `canvas-loop/src/gpu/glyphs.ts` | File an exploration issue: can headless rasterise from bytes |
| Wheel message | Adopt | `canvas-loop/src/core/tea.ts` (`Msg`) | File with the pointer-details issue; decide the page-scroll rule |
| Seeded particle emitter | Adapt | `canvas-loop/src/gpu/draws.ts:143`; `canvas-loop/src/exports/motion.ts` | File a feature issue for the emitter only |
| Ramp along a stroke | Adapt | `issues/features/2026-11-22-canvas-loop-fading-trail.md` | Add the envelope form to that issue |
| Pattern fill | Later | `canvas-loop/src/core/paint.ts` (`Paint` is a colour or a gradient) | File when a figure needs it |
| `dashOffset`, per-corner radii, `miterLimit`, stroke alignment | Adopt (the first three); Later (alignment) | `canvas-loop/src/scene/recorder/style.ts`; `canvas-loop/src/scene/geometry/dash.ts` | File one feature issue |
| `outline` effect | Investigate | `canvas-loop/docs/effects.md` (`glow`) | Test `glow` with high strength first |
| Docs gaps: holes by winding; batched placements | Adopt | [Docs gaps](#docs-gaps) | Fix the two docs; no code change |
| Pen pressure; per-axis blur; nearest placement; mask modes; `z`; wrapping row; glyph data; radial focus; shader recipes | Later | Rows cited in [Ranked candidates](#ranked-candidates) | None |
| Neighbour reads in `shader` | Later | `beebox/docs/implemented-plans/canvas-loop-shader-effect.md`, "Open design questions" | None; the deferral stands |
| Ticker with wall-clock deltas | Reject | `canvas-loop/docs/start.md` "Messages"; dusk judge note on background-tab jumps | — |
| Render groups, `RenderLayer` as a scene structure, culling flags | Reject | Immediate mode; figures sleep off screen (`start.md`) | — |
| `cacheAsTexture`, `GraphicsContext`, `AnimatedSprite`, `BitmapText` | Reject (covered) | `v.picture` (`draw-pictures.md`); glyph atlas (`canvas-loop/src/gpu/glyphs.ts`) | — |
| Extra advanced blend modes | Reject (low value) | 17 modes in `canvas-loop/src/core/compose.ts` | Add `subtract` if a figure asks |
| `HTMLText`, `DOMContainer`, `@pixi/ui` | Reject | Host HTML and `v.control` (`embed-html.md`, `input-params.md`) | — |
| `Assets` bundles, spritesheets, video, nine-slice | Reject | Images as bytes (`draw-images.md`) | — |
| WebGL or Canvas renderer fallback | Reject | WebGPU only (`embed-html.md`) | — |
| DevTools, `@pixi/react`, `@pixi/sound`, Spine, tilemap | Reject | `--scene`, `<SketchFigure>`, `sound-voices.md`, `/creature` (`helpers.md`) | — |

No issues were filed with this survey. The "Next step" column lists what to file or amend when the boxholder picks one up.
