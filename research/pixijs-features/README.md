# PixiJS features for canvas-loop

Dated snapshot, 2026-11-22. A survey of PixiJS v8 (8.23.0, the version in the head-to-head and the current docs) for features canvas-loop should adopt or adapt. Sources: the v8.23.0 guides and API pages (`pixijs.download/v8.23.0/docs/`, indexed from `pixijs.com/llms.txt`), the release posts for 8.16 and 8.17, and the `pixijs/filters`, `pixijs/layout`, `pixijs/ui` and `pixijs/devtools` repositories. Evidence of use comes from the five PixiJS builds of the [head-to-head](../canvas-loop-head-to-head/README.md), in `~/src/workstream-exhibits/canvas-brushes/head-to-head/builds/<piece>/pixi/src/main.ts`, and the judge notes in `results/judge-*.md` beside them. The PixiJS performance guides were reviewed earlier and are not repeated here.

## Summary

canvas-loop already covers most of what made the PixiJS builds look good: baked layers (pictures), blur, blend modes, masks, a custom shader, and named hits. The candidates below are the gaps, best first.

1. **Accessible names on named drawings** (from the accessibility plugin): focusable DOM overlays for named drawings. Feeds the open DOM-mirror issue.
2. **A multiplying `tint` on `v.place`** (from `sprite.tint`): recolour a kept picture over time, keeping its texture. The dusk build's day-to-night change is built on this.
3. **Font files declared beside the sketch** (from `Assets` web fonts): the same font in headless and browser runs.
4. **Opacity and width ramped along a stroke** (from `MeshRope`): the fading trail. Feeds the open fading-trail issue.
5. **Wrapping tagged text** (from `tagStyles`, 8.16): evidence for the styled-text-wrap issue, and a string-with-tags syntax agents already know.
6. **A picture as a repeating fill** (from `FillPattern` and `TilingSprite`).
7. **An `outline` effect** (from pixi-filters `OutlineFilter`).
8. **Neighbour reads in the shader effect** (from `Filter` and `DisplacementFilter`): keep it deferred; the open decision stands.

Most of the rest (ticker, render groups, `cacheAsTexture`, `GraphicsContext`, culling, `ParticleContainer`, nine-slice, layout, sound, Spine, UI) is either covered by canvas-loop already or does not fit its immediate-mode model.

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

## Feature table

"Has" cites the canvas-loop doc. "Fit" is how the feature maps onto a pure `draw` that returns a drawing each frame and renders the same headless (Dawn) and in a browser.

| PixiJS feature | What it is | canvas-loop equivalent | What adopting would mean | Value for agent figures |
|---|---|---|---|---|
| Built-in filters | `BlurFilter`, `ColorMatrixFilter`, `DisplacementFilter`, `NoiseFilter`, `AlphaFilter` | `effects`: `blur`, colour adjustments, `paper`; group `opacity` ([effects.md](../../canvas-loop/docs/effects.md)) | Only displacement is missing; it needs neighbour reads | Displacement: medium (ripples, heat shimmer). Others covered |
| pixi-filters v6 (37 filters) | Pointwise: Adjustment, HslAdjustment, Grayscale, ColorGradient, ColorMap, ColorOverlay, ColorReplace, MultiColorReplace, CrossHatch, Dot, OldFilm, SimpleLightmap, SimplexNoise. Non-pointwise: AdvancedBloom, Bloom, Glow, Outline, BackdropBlur, KawaseBlur, MotionBlur, RadialBlur, ZoomBlur, TiltShift, Bevel, DropShadow, Emboss, Convolution, Reflection, RGBSplit, Glitch, Shockwave, Twist, BulgePinch, Godray, Pixelate, Ascii, CRT | Have: glow, shadow, blur, hatching, bevel (lit groups, [light.md](../../canvas-loop/docs/light.md)), colour adjustments. Pointwise ones are a few lines of `shader` ([effect-shader.md](../../canvas-loop/docs/effect-shader.md)). Missing: outline, motion/zoom/radial blur, warps | A built-in effect has a known reach, so it can be added like `glow` without opening neighbour reads to authors | Outline: medium (stickers, labels over images, cut-outs). Motion blur: low-medium. Warps, CRT, glitch: low for explanatory figures |
| Custom `Filter` (GLSL/WGSL, textures, uniforms) | Any fragment program over a container's texture, reading any pixel | `shader`, pointwise only: no textures, no other pixels ([effect-shader.md](../../canvas-loop/docs/effect-shader.md)) | Neighbour reads: reach, padding, picture bounds, work charge. Listed as deferred in `beebox/docs/implemented-plans/canvas-loop-shader-effect.md` ("Open design questions") | Dusk's filter used them (`:452-460`). Wash `bleed` and `edges` cover the same look |
| Blend modes | The basic modes plus about 20 in `pixi.js/advanced-blend-modes` (`vivid-light`, `linear-burn`, `subtract`, `divide`, …) | 17 modes on styles, groups and `place` ([effects.md](../../canvas-loop/docs/effects.md)) | Add `subtract` and a few others | Low: the modes agents reach for (`add`, `multiply`, `screen`) exist |
| Masks | `mask` = Graphics (stencil) or Sprite (alpha, red or alpha `channel` since 8.18); `setMask({ inverse })` | `v.clip`, `v.mask` (alpha, soft), `erase` ([draw-layout.md](../../canvas-loop/docs/draw-layout.md)) | An inverse mask is `erase` inside a group today; a doc recipe would do | Low |
| Render groups | `isRenderGroup`: GPU-side transforms and a reused instruction list for a stable subtree | None; not needed. `draw` returns the whole scene; pictures keep still parts | A retained-graph optimisation with no meaning in immediate mode | None |
| `cacheAsTexture`, `generateTexture` | Snapshot a container to a texture; refresh by hand with `updateCacheTexture()` | `v.picture` with `deps`, kept across frames and redrawn per scale step ([draw-pictures.md](../../canvas-loop/docs/draw-pictures.md)) | Already adopted and stricter: versions are keyed by `deps` and checked headless | Covered. Pictures avoid Pixi's silent failure past 4096 px and its manual refresh |
| `GraphicsContext` reuse | Geometry and styles shared by many `Graphics`; swap `context` per frame for poses | Pictures with `deps: [pose]` ([draw-pictures.md](../../canvas-loop/docs/draw-pictures.md)) | Covered | Covered |
| Graphics API | Chained `rect().fill().stroke()`; `cut()` for holes; `svg()` import; `FillGradient`, `FillPattern`; `star`, `regularPoly`, chamfer/fillet rects | Style objects per call; gradients; `path` with subpaths; `curve`, `tube`, `offset` ([draw-shapes.md](../../canvas-loop/docs/draw-shapes.md)). No pattern fill, no SVG import, no `star` | Pattern fill: see candidate 6. SVG import: an author-time convert of paths into `path` commands | Pattern: medium. SVG paths: low-medium (icons). The worksheet build's `moveTo`-before-`arc` bug does not occur with data-encoded paths |
| `Text`, `TextStyle` | Canvas-rasterised text; `wordWrap`, `breakWords`, `whiteSpace`, `align` incl. `justify`, `letterSpacing`, `dropShadow`, stroke; `tagStyles` for inline tags (8.16) | `v.text` with `wrap`, `fit`, `halo`, `keepInside`, runs with `sub`/`sup` ([draw-text.md](../../canvas-loop/docs/draw-text.md)); runs do not wrap | Wrapping tagged runs: candidate 5 | High for worksheets and labelled diagrams |
| `HTMLText` | HTML rendered through SVG `foreignObject` into a texture; one frame late | Host HTML around `mountSketch` ([embed-html.md](../../canvas-loop/docs/embed-html.md)) | Not deterministic across runtimes; reject | Low |
| `BitmapText` | Glyphs from a pre-rendered atlas, fast to change | canvas-loop already draws text from a glyph atlas (`canvas-loop/src/gpu/glyphs.ts`) | Covered internally | None |
| `SplitText`, `SplitBitmapText` | A text split into line, word and character objects, for per-character animation | None | `v.textLayout` returning glyph positions as data, for the author to draw each glyph | Medium-low: typewriter and wave titles |
| `Sprite`, textures, spritesheets | Textured quads; atlases from JSON | `v.image`, `v.place`, `v.pixels` ([draw-images.md](../../canvas-loop/docs/draw-images.md)); poses as picture versions | Spritesheets: agents draw poses; images are rare in figures | Low |
| `tint` | Multiplies a sprite's colour; animatable each frame for free | `tint` on `place` moves colours toward a colour by its alpha ([draw-pictures.md](../../canvas-loop/docs/draw-pictures.md)) | Add a multiply mode: candidate 2 | High for time-of-day and state colouring |
| `ParticleContainer`, `Particle` | Many textured quads with chosen dynamic properties, one blend mode | Placing one picture many times; consecutive draws with the same pipeline and textures go out as one instanced draw (`canvas-loop/src/gpu/draws.ts:143`) | Covered at the GPU; a few thousand nodes still cost CPU per frame | Low: confetti and dust in the builds were tens of items |
| `MeshRope` | A texture bent along points | `tube` outlines, brushes | Opacity and width along a stroke: candidate 4 | Medium: trails, ribbons |
| `MeshPlane`, `PerspectiveMesh` | A texture on a subdivided grid or four corners | Affine `at` only | Place a picture on four corners | Low-medium: a card on a table, a sign in perspective |
| `NineSliceSprite`, `TilingSprite` | Stretch a texture by its borders; repeat a texture | `roundRect`, `v.row`/`v.column` | Tiling: candidate 6. Nine-slice: none, since panels are drawn as shapes | Low (nine-slice) |
| Events and hit areas | `eventMode` (`none`, `passive`, `auto`, `static`, `dynamic`), `hitArea` shapes, bubbling, `cursor`, `globalpointermove` | Named drawings, `msg.target` and `msg.targets`, hits on painted area, a transparent shape for a larger area, `v.cursor` ([input-hits.md](../../canvas-loop/docs/input-hits.md)) | Covered. `dynamic` re-tests a still pointer as objects move; canvas-loop sends hits only with mouse messages (open question below) | Covered |
| Accessibility plugin | Opt-in `accessible`, `accessibleTitle`, `accessibleHint`, `accessibleType`, `tabIndex`; DOM overlays over the object's bounds; turns on with Tab; overlay clicks become pointer events | Canvas is focusable; no screen-reader text (issue `canvas-loop-canvas-text-dom-mirror`) | Candidate 1 | High for Bee Box cards |
| Culling | `CullerPlugin`, `cullable`, `cullArea` | A figure scrolled off screen sleeps; off-canvas drawings warn ([start.md](../../canvas-loop/docs/start.md#sketches), [draw-styles.md](../../canvas-loop/docs/draw-styles.md)) | Covered | None |
| `RenderLayer` | Draw order separate from the scene hierarchy | Draw order is list order in the returned drawing | Covered by immediate mode | None |
| `Assets` | Promise loader with aliases, bundles, background loading; textures, video, spritesheets, web fonts, bitmap fonts, compressed textures | Images imported as bytes, decoded before `init` ([draw-images.md](../../canvas-loop/docs/draw-images.md)). Fonts are whatever the machine has ([draw-text.md](../../canvas-loop/docs/draw-text.md)) | Fonts: candidate 3. The rest are async and network-bound; reject | Fonts: high for determinism |
| Ticker | rAF loop; `deltaMS` wall clock, `deltaTime`, `speed`, `minFPS`, `maxFPS` | `tick` messages with `frame` and `t = frame / fps` ([start.md](../../canvas-loop/docs/start.md#messages)) | Reject. The judge found dusk's wall clock jumps after a background tab | None |
| Environments | `DOMAdapter`, `WebWorkerAdapter`; Node needs a custom adapter; an experimental Canvas2D renderer (8.16) | Headless Dawn renderer, events files, `cli diff` | Nothing to take; PixiJS has no official headless test path | None |
| DevTools | Chrome extension; scene inspector | `--scene`, `--outline`, `--zoom`, `inspect` on `mountSketch` ([perf.md](../../canvas-loop/docs/perf.md)) | A browser scene panel would serve humans; agents use the CLI | Low |
| `DOMContainer` (experimental) | A DOM element placed by scene transforms | `v.control` ([input-params.md](../../canvas-loop/docs/input-params.md)) | Covered for inputs | Low |
| `@pixi/layout` | Yoga flexbox on containers: `flexWrap`, `gap`, percent sizes, `objectFit` | `v.row`, `v.column`, `v.bounds` ([draw-layout.md](../../canvas-loop/docs/draw-layout.md)) | A wrapping row; tied to the reflow issue | Low-medium |
| `@pixi/sound` | Web Audio playback of files with sprites and filters | `sound` export with synth voices and samples ([sound-voices.md](../../canvas-loop/docs/sound-voices.md)) | Covered and deterministic (headless `sound.wav`) | None |
| Spine (`@esotericsoftware/spine-pixi-v8`) | Skeletal animation from the Spine editor | `/creature` gait, IK, blink, breath ([helpers.md](../../canvas-loop/docs/helpers.md)) | Needs authored assets and a licence; agents do not author Spine files | None |
| `@pixi/ui` v2 | Button, FancyButton, Slider, CheckBox, Input, ScrollBox, List, Select, ProgressBar, RadioGroup, Switcher, MaskedFrame | `params` and `v.control`; HTML around the figure | Reject; params already give inputs with a panel and host setters | Low |

## Ranked candidates

### 1. Accessible names on named drawings

- **From:** the accessibility plugin. An object opts in with `accessible`, a label and a role. PixiJS keeps a focusable DOM element over the object's bounds. A click or Enter on that element is sent as a pointer event.
- **In canvas-loop:** a named drawing gets an optional accessible label and role. In a browser, the figure keeps a visually hidden layer of buttons, in drawing order, over each named drawing's bounds. Activating one sends the same `mousedown`/`mouseup` the pointer would, with `target` set. The headless run lists the accessible names in the transcript, so a test can check them.
- **Value:** Bee Box cards are read by people with screen readers and keyboards. The worksheet judges marked canvas text as unreadable to assistive tech. Names already exist for hits, so most sketches would need only a label.
- **Cost:** medium.
- **Fit:** good. `draw` stays pure; the overlay is a browser side effect of the returned drawing, like the canvas. Headless output does not change.
- **Open questions:** keep the layer from re-announcing every frame (key it by name); whether text drawings get mirrored too (the existing issue); how this meets the `v.control` tab order (issue `canvas-loop-control-tab-order`).

### 2. A multiplying `tint` on `v.place`

- **From:** `sprite.tint`, which multiplies. The dusk build baked sky, hills and clouds once and changed only their tints each frame (`dusk/pixi/src/main.ts:514-546`).
- **In canvas-loop:** today `tint` moves colours toward a colour by its alpha, which flattens contrast as it grows. Add a multiply form, for example `tint: { multiply: color }`, applied as the kept image is laid down, as `tint` is now.
- **Value:** time of day, seasons, lit and unlit states, and selected or disabled states, on one kept picture, with no new version. A `shader` group gives the same result, but costs a layer pass every frame and more code.
- **Cost:** small.
- **Fit:** good. It is a per-pixel operation at placement, the same in both runtimes.
- **Open questions:** one `tint` key with two forms or a second key (`multiply`); whether `tint` should also accept a gradient.

### 3. Font files declared beside the sketch

- **From:** `Assets`, which loads TTF, OTF and WOFF fonts.
- **In canvas-loop:** `import serif from "./Lora.woff2"` and `export const fonts = { serif }`, decoded before `init` the way images are. `font` names a declared family. The glyph atlas rasterises from that file in both runtimes.
- **Value:** today "which fonts exist depends on the machine", and headless and browser runs can measure text differently, so a hit near a text edge can differ (input-hits.md, "Known gaps"). A declared font removes that difference and lets a figure have a typeface of its own.
- **Cost:** medium to large. Headless rasterisation must load the file; the browser needs a `FontFace` before the first draw; there are size limits and licensing.
- **Fit:** good. It improves determinism.
- **Open questions:** whether the headless rasteriser (`canvas-loop/src/gpu/glyphs.ts`, through the device's 2D canvas) can register a font from bytes; one bundled default font for all figures as a first step.

### 4. Opacity and width ramped along a stroke

- **From:** `MeshRope`, a texture bent along points. The Fourier agent wrote alpha buckets because PixiJS `Graphics` has no per-vertex alpha (`fourier/pixi/src/main.ts:187-200`). The canvas-loop agent wrote opacity bands.
- **In canvas-loop:** this is the existing issue `canvas-loop-fading-trail`. PixiJS adds one design point: a ramp given as an envelope along the length, as `tube`'s `profile` already is.
- **Value:** trails, comet tails, motion paths, rope and ribbons.
- **Cost:** small to medium.
- **Fit:** good. The points come from the model.
- **Open questions:** whether brushes take the ramp too.

### 5. Wrapping tagged text

- **From:** `tagStyles` (8.16): a string with tags such as `<b>` maps to style overrides, nests, and works with `Text`, `HTMLText` and `SplitText` (8.17).
- **In canvas-loop:** the existing issue `canvas-loop-styled-text-wrap` asks for runs that wrap. PixiJS shows the other input shape: one string with tags is shorter for an agent to write than a list of run objects. The 8.16 notes do not say how tags and `wordWrap` combine.
- **Value:** high for worksheets and annotated diagrams. The head-to-head's canvas-loop worksheet hand-wrapped its runs.
- **Cost:** medium (the wrap). The tag parser is small.
- **Fit:** good; pure layout.
- **Open questions:** tags, runs or both; keep one way if possible.

### 6. A picture as a repeating fill

- **From:** `FillPattern` in `Graphics` and `TextStyle`, and `TilingSprite`.
- **In canvas-loop:** `fill: v.pattern(picture, { scale?, rotate?, offset? })`, a handle used anywhere a colour goes, like a gradient.
- **Value:** brick, tile, fabric, wallpaper, hatched regions in diagrams and maps. Today an agent clips and repeats `place` by hand.
- **Cost:** medium.
- **Fit:** good. The tile is a kept picture; the fill samples it.
- **Open questions:** behaviour under brushes (fill only); scale steps for the tile.

### 7. An `outline` effect

- **From:** pixi-filters `OutlineFilter`.
- **In canvas-loop:** `effects: { outline: { width, color } }`, a hard edge around what a group drew, the way `glow` is a soft one.
- **Value:** stickers, cut-out characters, labels over images, selected items. Text has `halo`; groups have nothing hard.
- **Cost:** small to medium. It is a dilation with a known reach, like `glow`.
- **Fit:** good.
- **Open questions:** whether `glow` with a high `strength` and small `blur` already gives this; try before building.

### 8. Neighbour reads in the shader effect

- **From:** `Filter` and `DisplacementFilter`. The dusk filter read pixels up to about 7 px away and compared each pixel with its neighbours (`dusk/pixi/src/main.ts:452-460`).
- **In canvas-loop:** the shader-effect plan records the cost: reach that adds up across effects, clamping under non-uniform scale, whole-layer pictures, and the work charge. It defers the decision.
- **Value:** displacement, ripples, edge effects. Wash `bleed` and `edges` give the dusk look already, and the boxholder rated canvas-loop's dusk level with or above PixiJS's.
- **Cost:** large.
- **Fit:** fair. It is deterministic per device, but needs the reach rules above.
- **Open questions:** as in the plan. Wait for a sketch that needs more than `bleed`.

### Also worth a look later

- `SplitText`-style glyph layout as data, for per-character motion (medium-low).
- Four-corner placement of a picture (`PerspectiveMesh`).
- Motion and zoom blur as built-in effects.
- A wrapping `v.row` (from `@pixi/layout`'s `flexWrap`), with the reflow issue.
- Hover under a still pointer: PixiJS's `dynamic` mode re-tests the pointer as objects move. Check whether canvas-loop's `targets` go stale when a named drawing moves under a still pointer.

## Dispositions

| Idea | Disposition | Traced to | Next step |
|---|---|---|---|
| Accessible names and DOM overlay for named drawings | Adapt | `issues/features/2026-11-22-canvas-loop-canvas-text-dom-mirror.md`; `canvas-loop/docs/input-hits.md` | Add PixiJS's model to that issue |
| Multiply `tint` on `place` | Adopt | `canvas-loop/docs/draw-pictures.md` (`tint`); `dusk/pixi/src/main.ts:514-546` | File a feature issue |
| Declared font files | Adapt | `canvas-loop/docs/draw-text.md` (fonts depend on the machine); `canvas-loop/docs/input-hits.md` (known gaps); `canvas-loop/src/gpu/glyphs.ts` | File an exploration issue: can headless rasterise from bytes |
| Ramp along a stroke (rope) | Adapt | `issues/features/2026-11-22-canvas-loop-fading-trail.md` | Add the envelope form to that issue |
| Wrapping tagged text | Adapt | `issues/features/2026-11-22-canvas-loop-styled-text-wrap.md` | Add `tagStyles` as an input shape to weigh |
| Pattern fill | Later | `canvas-loop/docs/draw-shapes.md` (fill is flat or gradient) | File when a figure needs it |
| `outline` effect | Investigate | `canvas-loop/docs/effects.md` (`glow`) | Test `glow` with high strength first |
| Neighbour reads in `shader` | Later | `beebox/docs/implemented-plans/canvas-loop-shader-effect.md`, "Open design questions" | None; the deferral stands |
| `SplitText` glyph data, perspective placement, motion blur, wrapping row | Later | `canvas-loop/docs/draw-text.md`, `draw-layout.md`, `effects.md` | None |
| Still-pointer hover re-test | Investigate | `canvas-loop/docs/input-hits.md` | Check behaviour in a sketch |
| Ticker with wall-clock deltas | Reject | `canvas-loop/docs/start.md` "Messages"; dusk judge note on background-tab jumps | — |
| Render groups, `RenderLayer`, culling | Reject | Immediate mode; figures sleep off screen (`start.md`) | — |
| `cacheAsTexture`, `GraphicsContext` | Reject (covered) | `v.picture` (`draw-pictures.md`) | — |
| `ParticleContainer` | Reject (covered) | Instanced draws, `canvas-loop/src/gpu/draws.ts:143` | — |
| Masks, inverse masks, extra blend modes | Reject (covered) | `draw-layout.md`, `effects.md` | — |
| `HTMLText`, `DOMContainer`, `@pixi/ui` | Reject | Host HTML and `v.control` (`embed-html.md`, `input-params.md`) | — |
| `Assets` bundles, spritesheets, nine-slice | Reject | Images as bytes (`draw-images.md`) | — |
| DevTools scene inspector | Reject | `--scene`, `--outline`, `inspect` (`perf.md`, `embed-html.md`) | — |
| `@pixi/sound`, Spine | Reject | `sound-voices.md`, `/creature` (`helpers.md`) | — |

No issues were filed with this survey. The "Next step" column lists what to file or amend when the boxholder picks one up.
