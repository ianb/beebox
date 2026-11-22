---
title: "canvas-loop shader effect"
status: implemented
workstream: canvas-brushes
issues: []
---
# canvas-loop shader effect

Let a canvas-loop sketch author (usually an agent) write one WGSL fragment function that recolours a group's finished layer pixel by pixel, as a new effect: `effects: { shader }`. In the 2026-11-22 head-to-head the PixiJS agent wrote its own paper and bleed shader for the watercolour dusk scene; canvas-loop had no way to do that. The boxholder, asked "is there any reason we can't make the shader open?", answered "yes on the shaders".

**Issues addressed:** none. Searched `issues/` and `private-issues/` for `shader`, `wgsl`, `custom effect`, `own shader`: no hits.

## Design

No design section: this is an API for sketch authors (agents in this repo, and box agents that write figures), not a surface a box person meets. One consequence does reach people: box figures render canvas-loop sketches in a person's page (`beebox/src/frontend/src/components/FigureView/FigureMount.tsx`) and on the server (`bbx figure run`). A shader that fails to compile in one browser, or that stops the GPU, must not take the page down. Tracks 3 and 4 and *Failure modes* cover it.

## Smallest fix and budget

**Smallest fix, and the chosen design.** A new effect key `shader` beside `wash`, `hatching` and `paper` in `Effects` (`canvas-loop/src/core/compose.ts:86`). The author writes `fn shade(px: Pixel) -> vec3f`; it sees the layer's colour at its own pixel, the pixel's position in the group's coordinates, and declared numeric inputs, and returns the new colour. Alpha is kept as it was (`discard` is refused), and transparent pixels stay transparent. It runs as one more effect pass after the painterly effects and before glow and shadow are drawn beneath, through the existing `runStage` (`gpu/fx.ts:24`). Guards: a source check at the call; an iteration guard injected into the source; compile before the frame (and on every recorded frame headless), with errors mapped to the author's lines; and in the browser, "no shader" as the fallback for a compile failure or after a lost device.

Reading other pixels (`reach`, `colorAt`) was in the first draft and is cut from this version; see *NOT in scope* and *Open design questions*.

**Estimate** (additions plus deletions):

| Part | Lines |
|---|---|
| Source: type and recorder check (`compose.ts`, `style.ts`, `checks.ts`, new `scene/shader-source.ts`) | ~220 |
| Source: GPU side (new `gpu/shader-user.ts`, `effects.ts`, `fx.ts`, `material.ts`, `renderer.ts`), surfaces' prepare step, testing-mode flag slots, browser fallback and first-frame loss with `ready`, headless warnings | ~420 |
| Example sketch and events file | ~80 |
| Tests (lexer and guard unit tests, recorder checks, fallback policy, mount and loss tests, GPU tests) | ~450 |
| **Source and tests** | **~1,170** |
| Authored docs (`BRUSHES.md` section, `TEA.md` pointer, `RENDERER.md` R5 order, `CHANGELOG.md`, one knowledge-audit entry) | ~90 |
| Generated output | 0 |

Under the 2,000-line BIG CHANGE line.

**Seam spread.** The change widens `Effects`. Its readers outside tests: `scene/recorder/style.ts:86,107` (checks and copy), `scene/recorder/light.ts:39` (`checkPainterly`), `scene/recorder/checks.ts:131` (colours), `scene/bounds.ts:74` (`effectsReach`), `scene/outline.ts:105,124` (prints keys; no change), `gpu/effects.ts:54,71` (`fxPlanOf`), `gpu/painterly.ts:52`, `gpu/picture-reads.ts:12`, `gpu/lower.ts:115`. Found with `grep -rn "Effects\b" src --include=*.ts` in `canvas-loop/`. A pointwise shader needs no reach and reads no surroundings, so `bounds.ts` and `picture-reads.ts` do not change. The alternative seam, a new scene node `v.shader(code, inputs, children)`, adds a `SceneNode` variant: `grep -rln 'case "group"' src` lists 13 exhaustive switches outside tests (`picture-reads.ts`, `turns.ts`, `lower.ts`, `aim.ts`, `outlines.ts`, `hit.ts`, `bounds.ts`, `layout-box.ts`, `outline.ts`, `recorder/debug.ts`, `checks.ts`, `recorder/light.ts`, `resolve.ts`). The effect key is the narrower seam, and it gets layering, ordering, material handling, masks and shape effects (R2) from existing code.

## Stated preferences this plan trades against

- **Boxholder, 2026-11-22:** "yes on the shaders", in answer to the proposal of a group effect where the author writes one WGSL fragment function "receiving the group's finished colour at the pixel, coordinates, and declared inputs, returning a colour"; no vertex shaders, no full pipelines, no multiple render targets. This version is that proposal, pointwise.
- **Determinism** (`canvas-loop/README.md`, "What draws": "Runs are deterministic … Two runs give byte-identical frames within one runtime on one machine"). The shader gets no clock; time comes in as an input from the model. WGSL has no clock or random builtin, so this needs no check.
- **Engineering principle 3** (validate at boundaries): the source check runs at the call, where the recorder already checks every effect (`style.ts:107` `copyEffects`).
- **Principle 4** (resilient and never silent): the browser fallback draws the group without its shader and says so in the console; headless stops with the error.
- **Principle 6** (right-sized defensiveness): an iteration guard injected into the source, not a static analysis of loop bounds.
- **Principle 8** (one way to do each thing) and the memory "minimize invented concepts; prefer primitives": the shader is one more `effects` key, ordered and nested like the others, not a new node kind.
- **"Bias toward strict"**: the check refuses derivative builtins, bindings, textures and directives at the call rather than letting them reach the GPU compiler; the shader cannot change alpha.
- **Coordinator input (PixiJS performance guide):** settings baked into shader source compile a new pipeline when they change, and the compile can stall that frame. So pipelines are cached by source text, changing values go only through `inputs`, a run that keeps producing new source warns, compiles happen before the frame starts drawing, and the wrapper around the author's function stays small.
- **Precedent:** the painterly effects (`gpu/painterly.ts`), the most recent effect added the same way, and the image-assets plan (`beebox/docs/plans/canvas-loop-images.md`) for plan shape.

## What already exists

- **The effect pass.** `gpu/fx.ts:24-45` `runStage`: acquires an `rgba8unorm` texture of the layer's size from the pool, binds the effect record (`f0` binding 0, a storage buffer of `vec4f` rows: v[0] the region, v[1..8] fields, v[9] the texture size, `shader-fx.ts:13`) and a second storage buffer (`f0` binding 1, `kern: array<f32>`, `shader-fx.ts:15`), up to three input layers (`f1`), draws one quad and charges the work counters (`effectPass(f, { w, h, taps: s.taps })`). The shader reuses it with two changes (Track 2): `Stage.pipe` (`fx.ts:15`) accepts a pipeline that is not one of the fixed `FxPipe` names, and an optional third bind group for testing mode's flag slots. The author's inputs go in binding 1, declared in the generated module as `@group(0) @binding(1) var<storage, read> inputs: Inputs;`, which the existing `f0` layout (`pipelines.ts:44`, two read-only storage entries) accepts. So the browser's shader pipelines use the existing `fxLayout` (`pipelines.ts:47`); only testing mode's variant adds a layout with group 2.
- **Effect order.** `gpu/fx.ts:114-147` `encodeFx`: adjustments (`:121`), blur (`:125`), painterly (`:129-135`), then glow and shadow combined beneath (`:137-143`). The shader stage goes after `:135` and before `:136` (`let result = effected;`). RENDERER.md R5 step 2 states the order and must be updated.
- **Colour-only effects skip transparent pixels.** `shader-fx.ts:74-80` `fxMatrix`: `if (s.a <= 0) { return vec4f(0); } var c = s.rgb / s.a; … return vec4f(c * s.a, s.a);`; `shader-painterly.ts:143-148` `paperFx` the same. The shader's entry point follows this exactly, so its output alpha is its input alpha. This is what keeps kept tiles and fresh ones equal (a tile culls shapes outside it, `lower.ts:118-123`, and a shader that painted transparent space would fill a different rectangle per tile) and what keeps nested lit groups consistent (below).
- **Lighting before effects.** `gpu/draws.ts:203-206`: `// R5: lighting first, then the group's effects.` … `job.tex = job.fx === undefined ? out : encodeFx(job, { tex: out, f });`. A shader in a lit group's `effects` runs on the lit result.
- **Material layers drop colour-only effects.** `gpu/material.ts:85-98` `materialPlan`: "colour adjustments, blur and the painterly effects change colour only, so they go". The returned object is built field by field (`:92-98`), so a new `FxPlan.shader` field must be set to `undefined` there. A nested lit group, replayed into an outer group's material layer, is lowered without its own lighting but with its effects (`lower.ts:181-183`, `nested` → `{ ...here, lights: undefined, mat: undefined, top: false }`), so a shader there sees unlit colour. Because the shader keeps alpha, the outer group's emissive coverage is the same in both passes.
- **Local coordinates for patterns.** `gpu/painterly.ts:37` `toLocal: Mat` ("Device pixel → the coordinates where the group is called"), computed in `effects.ts:73` (`const toLocal = invert(a.matrix);`) and packed at `painterly.ts:105-117`. The paper effect reads it in WGSL (`shader-painterly.ts:58` `fn toLocal(x: vec2f) -> vec2f`). Reused so `px.pos` follows the group's coordinates, the pixel ratio and placements.
- **Picture versions.** A version is key, size, paper and `deps` (TEA.md "Pictures"). `v.picture` looks up a version by those before the body runs, and returns a kept version without running it (`scene/recorder/pictures.ts:145`, `picture-calls.ts:65-69`). So a value the body passes to `inputs`, or builds into `code`, takes effect only when it is in `deps`, exactly as for a colour or a pose. Headless re-records a kept version on its audit schedule and compares by deep equality (`pictures.ts:45-57` `sameData`; `picture-calls.ts:75-76`), warning "the body reads a value … that is not in deps" (`picture-calls.ts:52`). `copyEffects` stores effects by `structuredClone` (`style.ts:112`), so source and inputs are plain data in the comparison. The audit runs in the frame that made a version, the next two, and then every 30 frames (TEA.md:488-492); a change that comes and goes between audits is not seen. That is the existing contract for every value in a picture body.
- **Effect checks at the call.** `style.ts:86-104` `checkEffects` (unknown keys, ranges) and `style.ts:107-113` `copyEffects`; errors are `SketchUsageError` with the call's location. `recorder/light.ts:39` `checkPainterly` is the sub-object checker precedent (`onlyKeys`, `optNum`).
- **Error scopes.** `gpu/error-scopes.ts:1-5`: "a frame pushes its scopes and pops all of them in one synchronous step and only then awaits the results: awaiting between pops would let another figure's frame push or pop in between". The compile step follows this rule: push, `createShaderModule`, pop, synchronously; then await the pop's result, `getCompilationInfo()` and `createRenderPipelineAsync`. (The plan's probe held a scope across awaits; the implementation does not.)
- **When the canvas texture is taken.** Browser: `browser/scene/surface.ts:242` `await renderer.present(scene, { …, target: this.#context.getCurrentTexture(), … })`: the current texture is taken before `present` starts. An await inside `present` for a compile would let that texture expire. So the compile step is a separate `prepare(scene)` the surface awaits before it takes the texture.
- **Headless renders only captured frames.** `headless/tea-runtime/runner.ts:207-211`: "Only captured frames are rendered; `--timing` renders the others too". Any error thrown in render is recorded with its frame and step (`runner.ts:160-161` `this.#recorder.recordError({ frame: this.#step.frame, step: this.#step.name, error })`; the step is `"render"`, `:209`). So a compile error on a captured frame reaches the transcript today, but a shader that appears only between captures would not be compiled at all. Hence `prepare` runs on every recorded frame headless.
- **Device loss.** Browser: `browser/scene/shared-gpu.ts:44-56` warns once and calls each figure's listener; `figure/start.ts:183-186` shows a notice and marks the figure lost; the surface drops its renderer (`surface.ts:147-148`), and a wake opens a new device and renderer from the kept scene (`surface.ts:320-328`, `:143`). But a loss during the first frame is terminal: `start.ts:205-210` reports "the GPU device was lost before the figure's first frame was drawn", runs teardown and returns `undefined`, so there is no figure left to wake. Headless: `headless/scene/surface.ts:39-42` drops the process device; `renderer.ts:313-314` names an abandoned readback.
- **Fragment-stage atomic writes for diagnostics.** Testing mode's faint-mark readback writes `atomicMax` from the draw fragment shader into a storage buffer (`shader-draw.ts:64-65`) and reads it back each frame (`gpu/peaks.ts:1-12`). Reused for the iteration-limit flag, in testing mode only.
- **Work counters and budgets.** `gpu/work.ts:88-93` `pass({ w, h, taps })` charges `effectPasses` 1 and `effectReads` w·h·taps to the drawing being encoded; `budget.ts:55-58` holds the limits; `budget.ts:105` `MAX_PICTURE_KEYS` is the precedent for a "too many distinct things in a run" warning, and `CostWatch` exempts the first frame because it fills caches (`budget.ts:163-165`). `--timing` measures GPU time per pass kind (`gpu/timing.ts`).
- **Server runs.** `bbx figure run` renders in a child process killed after a timeout (`beebox/src/cli/commands/figure/run.ts:226-246`: "stopped after … s: an endless loop in init, update or draw, or rendering too slow here"). The server's GPU is Mesa lavapipe, a CPU driver (`canvas-loop-box-figures.subplan.md:250-256`); a slow shader there is a slow child, which the timeout kills.
- **Figure code is already unsandboxed in the page** (`canvas-loop-box-figures.subplan.md:655-663`: "Figure code still runs in the page; the isolation issue … owns that"). A figure can already call `navigator.gpu` itself, so an author-written shader adds no capability for a hostile author; the guards here are against accidents.

## Prior art (external)

- **PixiJS `Filter`** (evaluated-only). The head-to-head's PixiJS build wrote a GLSL filter over the whole stage (`~/src/workstream-exhibits/canvas-brushes/head-to-head/builds/dusk/pixi/src/main.ts:438-496`). Its pointwise parts (granulation, uneven pigment load, paper tooth, warm paper tint, vignette: `:461-472`) fit this version. Its displaced reads (`:452-455`, up to about 7 px) and neighbour edge darkening (`:456-460`) need reads of other pixels, which this version leaves out. It uses loops (`fbm`, `:447`) and its own hash noise, and it bakes the canvas size into the source (`:473`), which here would be an input.
- **PixiJS performance guide** (https://pixijs.com/3d/guides/concepts/performance, via the coordinator; evaluated-only): changing a setting baked into a shader compiles a new pipeline and "can stall that frame"; unused option code stays in the shader. Adopted as rules: cache by source, values as inputs, warn on new source, compile before the frame, small wrapper.
- **Loop bounding in Dawn and naga** (evaluated-only). Both inject a loop counter so downstream compilers cannot assume termination: wgpu PR #6929 (https://github.com/gfx-rs/wgpu/pull/6929, "breaking from the loop after 2^64 iterations"), PR #7080 for SPIR-V; Dawn's loop-hardening transform (https://dawn.googlesource.com/dawn/+/d9e2d1f718678ebee0728b999830576c410cce0a). Their bound is 2^64, so they prevent undefined behaviour, not hangs. canvas-loop needs its own small bound; the injection technique carries over, with a change found by the probe (below): the guard returns instead of breaking.
- **WGSL behaviour analysis** (https://www.w3.org/TR/WGSL/#behavior-analysis, evaluated-only): a function with a return type must not be able to reach its end. A `loop` whose only exit is a `return` satisfies this; an injected `break` breaks it. Confirmed by the probe.
- **WebGPU canvas texture lifetime** (https://www.w3.org/TR/webgpu/#dom-gpucanvascontext-getcurrenttexture, evaluated-only): the current texture is valid only until the task that took it returns. Drives the `prepare` step's placement.
- **Chrome WebGPU device loss** (https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips, evaluated-only): repeated GPU process crashes are a listed failure, with "reload the page or restart Chrome" as the remedy. I found no confirmation that Chrome blocks WebGPU per domain after repeated losses; UNVERIFIED, and the design does not depend on it (Track 4 stops re-running custom shaders either way).
- **Dawn probe, run 2026-11-22** (`scratch/shader-plan/probe.ts`, not committed; `bin/with-gpu`, Dawn `webgpu@0.6.2` on this Mac's Metal adapter; output in `scratch/shader-plan/probe.out` and `probe2.out`):
  - First compiles with `createRenderPipelineAsync`: 145 ms, 12.6 ms and 236 ms for three new sources across two runs. The same source again: about 1 ms. A first use can stall a frame; a repeated source is cheap.
  - A compile error (`let x = px.colour;`): `getCompilationInfo()` gave `error line 2 (combined 5): struct member colour not found`, mapped to the author's line by subtracting the prelude's line count. `createRenderPipelineAsync` rejected ("Invalid ShaderModule").
  - A terminal returning loop (`fn find(x: f32) -> f32 { … loop { …; if (i > x) { return i; } } }`) with an injected `break` failed: `missing return at end of function`. The same with `if (cl_n > 256u) { return f32(); }` compiled.
  - A `loop {}` guarded at 1024 over 512×512 ran in 4.4-6.7 ms, and a fragment-stage `atomicOr` into a storage flag read back `[1, 1025]` (limit hit, most iterations). This is one simple loop body on one adapter; it is no general time bound.

## Ontology

- **Shader effect** (`effects.shader`, new): `{ code: string, inputs?: Record<string, number | readonly number[]> }` in a group's or style's `effects`. Identified by its place in the drawing, like every effect. Not a node and not a picture.
- **Shader code** (new): the author's WGSL text. It must define `fn shade(px: Pixel) -> vec3f`, and may define helper functions, constants and structs. Not a whole module: no entry points, bindings, textures or directives.
- **Alpha is kept** (new rule): the output alpha is the input alpha; `discard` is refused.
- **`Pixel`** (new, WGSL struct the prelude declares): `color: vec4f` (the layer's straight, not premultiplied, colour at this pixel; alpha above 0, since transparent pixels are skipped), `pos: vec2f` (the pixel centre in the coordinates where the group is called; what `toLocal` gives the paper effect), `size: f32` (local units per device pixel, for anti-aliased patterns). `shade` returns a straight `vec3f`; the entry point clamps it to 0..1 and multiplies it by the pixel's alpha.
- **Shader input** (new): one named value from the sketch: a finite number (`f32`) or an array of 2–4 finite numbers (`vec2f`–`vec4f`). Read in WGSL as `inputs.<name>`. Names and types are part of the generated source; values are not.
- **Prelude** (new, internal): the generated WGSL around the author's code: the `Pixel` and `Inputs` structs, the bindings, the iteration counter, and the entry point that calls `shade`. Internal names start with `cl_`.
- **Iteration guard** (new, internal): `if (cl_step()) { return T(); }` inserted at the start of every loop body in the author's code, on the same line, where `T` is the enclosing function's return type (`return;` for a function without one); `break` instead for a loop inside a `continuing` block. `cl_step()` counts one iteration and reports whether the pixel passed `ITERATION_LIMIT`; the count is per pixel across all loops. Once past it, every loop returns at its next iteration.
- **Shader pipeline cache** (new, internal): per renderer (so per device), keyed by the generated source text; holds a compiled pipeline or the compile error. Sources a frame uses are held in a frame-local map until the frame is submitted; between frames, sources idle for two frames are dropped, least recently used first, beyond 32.
- **Shaders off for the page** (new, browser only): a page-level flag set when the shared device is lost after any custom shader ran on it. While set, every shader effect is planned as absent. Cleared only by reload.
- Existing nouns used as they are: **effect pass** (`fx.ts` `runStage`), **layer** and **job** (`jobs.ts`), **picture version** (`nodes.ts:164`), **work counter** (`work.ts:15`), **testing mode** (RENDERER.md).

## Tracks / scope

### Track 1. The type and the check at the call

- **What:** add `shader` to `Effects`; check and copy it in the recorder.
- **Why this needs to change:** without a check at the call, a bad shader reaches the GPU compiler and the author sees a GPU message with no sketch line.
- **Direction:**
  - `core/compose.ts`: `readonly shader?: ShaderEffect;` with `export interface ShaderEffect { readonly code: string; readonly inputs?: Readonly<Record<string, number | readonly number[]>> }`, added to the type exports at `core/tea.ts:32`.
  - New `scene/shader-source.ts`, pure, no GPU: `checkShaderCode(code): void`, `guardLoops(code): string` and `inputLayout(inputs)`. A small lexer: strips nested `/* */` and `//` comments (keeping line breaks), tokenizes identifiers and punctuation. WGSL has no string literals, so nothing else needs escaping. The check refuses, with a message naming the line in the shader text:
    - more than 16,384 characters;
    - no `fn shade(`;
    - any `@` attribute (`@group`, `@binding`, `@fragment`, …), and the directives `enable`, `requires`, `diagnostic`, `override`;
    - `var<` with an address space other than `private` or `function`; any `texture_*` or `sampler` type;
    - derivative builtins `dpdx`, `dpdy`, `fwidth` and their `Coarse`/`Fine` forms (they depend on how 2×2 pixel quads line up with the layer's origin, which moves with the layer, so a moving group would shimmer);
    - `discard` (a discarded fragment leaves the pixel transparent, so the shader would change alpha after all; in a nested lit group the colour pass and the unlit material replay would then disagree on coverage, `lower.ts:181-183`);
    - identifiers starting with `cl_`.
  - `guardLoops` finds each `for`, `while` and `loop` keyword, the first `{` after it, and the enclosing `fn`'s return type (the tokens between `->` and the function's `{`), and inserts the guard right after that `{` on the same line, so line numbers do not move. Every WGSL loop body is a brace block, and no WGSL expression contains `{` (constructors use parentheses), so the first `{` is the body. Every constructible WGSL type has a zero-value constructor `T()`, and WGSL functions cannot return pointers, so `return T();` is valid wherever a `return` is. WGSL forbids `return` anywhere inside a `continuing` block, so a loop nested inside one gets `if (cl_step()) { break; }` instead; the enclosing loop's own guard returns at its next iteration.
  - `inputLayout(inputs)`: names in key order, `f32`/`vec2f`/`vec3f`/`vec4f` by length, storage-buffer alignment (4, 8, 16, 16) and the struct's size rounded up to its largest alignment, the WGSL `struct Inputs { … }` text, and a function that packs values into a `Float32Array`. A shader with no inputs gets `struct Inputs { cl_pad: f32 }`.
  - `style.ts`: `"shader"` joins `EFFECT_KEYS` (`:67`); a `checkShader` beside `checkPainterly` checks keys (`code`, `inputs`), runs `checkShaderCode`, and checks at most 16 inputs, each name a WGSL identifier not starting with `cl_` and not a WGSL keyword, each value a finite number or an array of 2–4 finite numbers.
- **Vocabulary lock-ins:** `effects.shader`, `code`, `inputs`, WGSL `shade`, `Pixel` (`color`, `pos`, `size`), `inputs.<name>`. The `cl_` prefix is reserved.
- **Depends on:**
  - `style.ts:67` `const EFFECT_KEYS = new Set([...RANGES.map(([k]) => k), "glow", "shadow", "wash", "hatching", "paper"]);` and `:87` refuses unknown keys: read.
  - `copyEffects` clones the whole object (`style.ts:112` `return structuredClone(effects);`): read. A new key travels to the scene without other copying code.
  - Every consumer of `Effects`: the grep in *Smallest fix and budget*, each hit listed.
  - The guard's validity for a terminal returning loop: the probe (`probe2.out`). For `for` and `while`: covered by this track's unit tests plus a Dawn compile case in Track 2's tests. The grammar facts (no string literals; brace-block loop bodies) are from the WGSL spec, from memory; the unit tests and the compile case check them on real code.
- **First implementation chunk:** `scene/shader-source.ts` and `test/scene/shader-source.test.ts`: nested comments; each refusal with its line; guard insertion in `for`, `while`, and `loop` with `continuing`; a `for` inside a `continuing` block (gets `break`); nested loops; `discard` refused with its line; a `for` header containing `(`; a helper whose return type is `array<f32, 4>`; a function without a return type; `inputLayout` offsets for `[f32, vec3f, f32, vec2f]` (0, 16, 28, 32) and its total size, 48 bytes (the struct rounds up to its 16-byte alignment; `storage()` pads only to 16, `frame.ts:92-93`). No GPU, no open question.

### Track 2. The effect pass

- **What:** plan and encode the shader stage.
- **Why:** this is the feature.
- **Direction:**
  - `effects.ts`: `FxPlan` gains `readonly shader: { readonly source: string; readonly values: Float32Array; readonly toLocal: Mat; readonly where: string } | undefined`. `uncappedPlan` (`:71`) builds it: `source` is the generated module text (prelude + guarded code + entry point), `values` the packed inputs, `where` the node path for messages. The empty-plan test (`:99`) counts the shader.
  - `material.ts:92-98`: the returned plan sets `shader: undefined`.
  - New `gpu/shader-user.ts`: `ShaderPasses` (per device, like `PainterlyPasses`, `painterly.ts:72`) holds the pipeline cache and `prepare`/`encode`. `encode` calls `runStage` (`fx.ts:24`) with the shader's pipeline, `fields` = the device-to-local transform with the layer's origin folded in (the same arithmetic as `painterly.ts:105-111`, from `job.rect.x0, y0`) and the pixel ratio, `kernel` = the packed inputs, `inputs` = `[effected]`, `taps: 1`.
  - `fx.ts`: after the painterly stage (`:135`), `if (plan.shader !== undefined) { effected = f.shaders.encode(plan.shader, { f, src: effected, rect: job.rect }); temps.push(effected); }`. `Frame` (`frame.ts:60`) gains `shaders`; `Stage.pipe` (`fx.ts:15`) becomes `FxPipe | GPURenderPipeline`, and `Stage` gains an optional extra bind group that `runStage` sets at group 2 before drawing (`fx.ts:38-41`).
  - The prelude's entry point loads the texel; if its alpha is 0 returns `vec4f(0)`; else unpremultiplies, builds `Pixel` (`pos` = `toLocal(pixel centre)`), calls `shade`, clamps to 0..1, replaces NaN with 0 (`select`), and returns `vec4f(rgb * a, a)`. Testing mode compiles a variant whose entry point also does `atomicOr` on a flag slot when the pixel's count passed the limit (as peaks, `shader-draw.ts:64-65`). Its pipeline layout adds group 2: one storage buffer per frame with one slot per shader stage, the slot index in the stage's fields, and each slot's node path kept on the CPU side, so the warning names the group that hit the limit. It does not share the peaks binding, which is absent on frames without brushed marks (`renderer.ts:178`). The browser variant has no storage write, so a device without fragment-stage storage buffers runs it.
  - **Work counter:** one pass, one read per pixel (`taps: 1`). ALU cost is not counted; `--timing` measures it, and BRUSHES.md says so.
- **Vocabulary lock-ins:** `FxPlan.shader`; `ShaderPasses`; `ITERATION_LIMIT` (lean 256, *Open design questions*).
- **Depends on:**
  - `runStage`'s pass shape and bindings (`fx.ts:24-45`; `shader-fx.ts:13-18`; `pipelines.ts:44-47`): read.
  - `toLocal` math (`painterly.ts:105-117`): read; reused unchanged.
  - Fragment-stage storage writes work where canvas-loop's testing mode runs: the peaks pipeline does it (`shader-draw.ts:64`), and the probe did it on Dawn.
- **Tests** (`test/gpu/shader-effect.gpu.test.ts`, one case per claim the code could get wrong):
  - (a) an identity `shade` (`return px.color.rgb;`) gives the same bytes as no shader (catches premultiply errors);
  - (b) `return vec3f(fract(px.pos.x / 10.0), 0.0, 0.0);` over an opaque white group whose layer starts at x = 103: at ratio 1, device column 105 (centre 105.5) reads red 0.55; at ratio 2, columns 210 and 211 (centres 105.25 and 105.75 in local units) read 0.525 and 0.575 (catches a missing `toLocal` or a lost layer origin);
  - (c) a picture with the shader from (b) wider than one 2048-px tile, drawn with caches on and off and placed twice so the second placement reuses the raster: same bytes, and the device columns either side of the tile boundary read the expected values from `px.pos` (cache equivalence, RENDERER.md "What a renderer may keep", and no restart of the pattern at the tile edge);
  - (d) two unbrushed groups, only the second with a `loop {}` shader: the warning names the second; a terminal returning loop and a `for` inside `continuing` compile;
  - (e) a nested lit group with a shader inside an outer lit group: the pixel of the matte artwork beneath it is the same as with the shader removed (catches the shader leaking into material coverage);
  - (f) a picture with `deps: [dusk]` and `inputs: { dusk }`: changing `dusk` changes the placed pixels.

### Track 3. Prepare before the frame, and errors

- **What:** compile each new generated source before the frame starts drawing; on failure, stop (headless) or drop the shader (browser); warn on source churn.
- **Why:** inside the frame's error scope (`renderer.ts:299-305`), a compile error fails the whole frame with line numbers into the generated text, and a first compile stalls the frame (12-236 ms in the probe) while holding the canvas texture.
- **Direction:**
  - The scene's shader sources come from a walk over its nodes that also descends into `place` nodes' `picture.children` (as `picture-reads.ts:25-26` does), memoised per picture version (`WeakMap`, as `picture-reads.ts:10,36-41`). This reaches versions recorded in earlier frames, whose bodies did not run this frame. The walk returns each source with the node path of its group or shape.
  - `Renderer.prepare(scene): Promise<void>`: for each source not in the cache, push a validation scope, `createShaderModule`, pop, all synchronously; then await the pop, `getCompilationInfo()` and `createRenderPipelineAsync`. The sources the frame needs go into a frame-local map, kept until the frame is submitted. After submission, compiled sources not used in the last two frames are dropped, least recently used first, while more than 32 such idle sources are kept; a source in use is never dropped (the raster cache's idle rule, `rasters.ts:125-140`).
  - Callers: the browser surface awaits `prepare(scene)` in `#present` before `this.#context.getCurrentTexture()` (`surface.ts:242`). Headless, `FrameSurface` (`headless/frame-surface.ts:18`) gains an awaited `prepare()`; the runner sets the step to `render` and calls it on every recorded frame after `draw` (`runner.ts:192-197`) and before the capture decision (`runner.ts:200-202`), captured or not; rendering is unchanged (captured frames, and every frame under `--timing`). The frame-local map is released on every exit: after submission, after a failure, and on the uncaptured return.
  - A failure becomes a `ShaderCompileError` (a `SketchUsageError`, `core/errors.ts:6`) naming the node path and each message at the author's line (`lineNum − prelude lines`): ``shader in group "sky": line 2: struct member colour not found``. Headless: `prepare` throws; the runner records it with the frame and step (`runner.ts:160-161`), as it does any error. Browser (a renderer option `shaderFailures: "drop"`, passed like `peaks` and `fullBlur`, `renderer.ts:126`): the source is cached as failed, lowering plans that effect as absent, and the page logs one `console.warn` per source naming the error.
  - **Source churn warning:** counted on source texts, not on cache misses. A frame "brings new shader text" when it uses a source the run has never seen. A run (headless) or a development figure (browser, the existing `costWarnings` gate) warns once when 3 consecutive frames each bring new text (as the picture-churn warning looks for a run of changing frames, `pictures.ts:157`), naming the group of the latest: ``frame 3: shader text keeps changing (new text in 3 frames in a row, the latest in group "sky"). Each new text compiles a pipeline, which stalls a frame: pass changing values as `inputs`, not in `code`.`` A scene change that brings a batch of fixed shaders in one frame, or several such changes far apart, does not warn.
- **Depends on:**
  - `getCompilationInfo` line numbers and the pipeline rejection: probe output.
  - `#present` takes the texture at the call (`surface.ts:242`): read.
  - Headless render errors reach the transcript with frame and step (`runner.ts:160-161`, `:209`): read. Only captured frames render (`runner.ts:207-211`): read.
  - The error-scope rule (`error-scopes.ts:1-5`): read.
- **Tests:** a bad source on a frame that is not captured, timing off, appears in the transcript with that frame and step `render`; a fake device whose compile resolves late and two interleaved `prepare` calls each get their own error (unit, no GPU); 33 sources in one frame all draw, and the same 33 over 10 frames compile once each; one later frame bringing five fixed shaders, and four such frames 20 frames apart, do not warn; a source that changes every frame warns at frame 3.

### Track 4. Lost devices in the browser

- **What:** after a lost device on a page where custom shaders ran, turn them off for the page; and keep a figure whose first frame lost the device alive so it can wake.
- **Why:** the iteration guard bounds loop iterations, not the cost of each iteration, and a slow GPU can still pass the driver's watchdog. Today a lost device is recreated on the next wake or click (RENDERER.md "Sleep"); a shader that caused the loss would cause it again each time its figure comes into view. A loss carries no attribution (`shared-gpu.ts:44-56` passes only `GPUDeviceLostInfo`), and several figures can submit before the callback runs, so there is no reliable way to name the shader responsible.
- **Direction:**
  - `ShaderPasses` sets a "a custom shader ran" mark on the shared-device entry (`shared-gpu.ts:21-28` `Shared`) when it encodes one, so the mark ends with that device. The loss listener sets "shaders off for the page" when that entry's mark is set and the loss was not the page's own `destroy`. Both `prepare` and lowering check the flag first: with it set, no shader module is created on the replacement device and every shader effect is planned as absent. When the flag is set, the lost-device notice (`start.ts:183-186`) adds "Shader effects are turned off on this page until it is reloaded."; a loss that does not set it shows today's notice.
  - `start.ts:205-210`: a figure whose device was lost during its first frame stays mounted on the lost-surface path (notice shown, retry on wake or click) instead of tearing down, the same path a later loss takes. `AttachedSketch.ready` promises "the device opened and frame 0 is on screen" (`mount.ts:90`), and `mount.ts:148-163` resolves it once `startFigure` returns; so in this case `startFigure` returns with a flag that frame 0 is not drawn yet, the retry handle is wired as for a later loss, and `AttachedSketch.runtime` stays undefined and `ready` stays pending until the first successful present (`mount.ts:87-90`). Teardown while waiting works as today.
  - Headless needs nothing new: a lost device ends the run (`renderer.ts:313-314`) and the next run opens a new one (`surface.ts:39-42`).
- **Depends on:** the listener runs once per loss and is not called for the page's own destruction (`shared-gpu.ts:46-49`: `const ours = entry.gone; entry.gone = true; if (ours) return;`): read. The surface drops its renderer on a loss (`surface.ts:147-148`: `this.#state = "lost"; this.#renderer = undefined;`) and a reopen attaches a new one (`surface.ts:327-328` → `#attach`, `:143` `new GpuRenderer(gpu)`), with a new raster cache, so no raster drawn with a shader survives into the "off" state: read. Whether a real GPU timeout reaches `device.lost` in Chrome on macOS: UNVERIFIED and not probed (a deliberate hang risks the GPU driver, `canvas-loop/AGENTS.md` "GPU"); if it does not, the browser behaves as today.
- **Tests:** a simulated loss with three figures, one using a shader: afterwards none of them plans a shader and the replacement device sees zero shader-module creations; a loss on a device where no shader ran leaves shaders on; a loss during the first `present` leaves `ready` pending, the notice's click retries, and the first drawn frame (without the shader) resolves `ready`; tested through `mountSketch`.

### Track 5. Docs, example, audit

- **What:** a short `BRUSHES.md` section "Your own shader" after "Effects" (effects are documented there, `BRUSHES.md:238`, not in `TEA.md`), one line in `TEA.md` "Styles" pointing to it, `RENDERER.md` R5 step 2 order, `CHANGELOG.md`, and an example `src/examples/shader-tea.ts` with its events file, registered in `src/browser/app/registry.ts`.
- **Why:** agents learn the API from these docs; the head-to-head showed canvas-loop agents already pay a doc-reading cost, so the section stays near 35 lines: one complete example, the `Pixel` fields, `inputs`, and the rules (no clock: pass time as an input; changing values go in `inputs` and, inside a picture, in `deps`; alpha is kept; loops stop after the limit; derivatives are refused; cost shows in `--timing`, not in the counters).
- **Example:** a paper-and-pigment shader over a small washed scene (granulation, uneven pigment, paper tint, vignette) with the dusk level as an input driven by the model and the canvas size as inputs: the pointwise part of what the PixiJS build did. Per `canvas-loop/AGENTS.md` "Examples": its header names its one point and the doc section; `examples:check` passes.
- **Depends on:** `canvas-loop/AGENTS.md` "Examples" rules: read.

## Could this be simpler?

- **This version is the simple one.** The first draft let the shader read other pixels (`reach`, `colorAt`). Review showed what that costs: a reach that adds to earlier effects' reach in sequence, clamping in the author's coordinates under non-uniform scale, whole-layer pictures, a work charge that a static count cannot get right, and a rule for painting transparent space under tiling. The boxholder's wording ("the group's finished colour at the pixel") is pointwise, so neighbour reads are deferred to a decision (*Open design questions*).
- **Cruder still:** no inputs, no iteration guard, headless only. Without inputs every change of a value is a new source and a 12-236 ms compile (probe), against the coordinator's rule. Without the guard an agent's `while` mistake can hang the GPU, which on this machine has crashed the driver (`canvas-loop/AGENTS.md` "GPU"). Headless only fails the boxholder's requirement for browser recovery.
- **Ban loops instead of guarding them.** No injection, no flag. It fails fbm noise, which agents write as loops (the PixiJS shader's `fbm`); unrolling by hand is a doc burden and an error on every first try. The guard is one lexer pass and one line per loop.
- **Static bound check instead of the guard.** Needs a WGSL parser and a call graph; the guard covers `while`, `loop` and calls with no analysis (principle 6).
- **Drop the testing-mode flag** and let a loop that hits the limit return silently. The picture would be wrong with no word (principle 4). The flag reuses the peaks pattern.
- **Drop Track 4.** Without it, a figure whose shader stops the GPU does so every time it is seen, and a figure whose first frame loses the device disappears. Each part is small (a flag, and keeping one existing path).
- **Drop the browser compile fallback.** Dawn headless and Chrome share Tint, but Safari and Firefox compile WGSL with other compilers, so a shader verified headless can fail there; a box figure would show an error where it could show the drawing without one effect.

## Subplans

None. No sub-question needs its own design step.

## Failure modes

> **Critical gap (closed by Track 3):** without the browser fallback, a shader that compiles in Dawn but not in Safari's or Firefox's WGSL compiler would make the figure fail to draw there. Track 3 draws the group without the shader and warns in the console.
>
> **Critical gap (closed by Track 3):** without `prepare` on every recorded frame, a shader with a compile error that appears only between captured frames passes a headless run silently and fails in the browser.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Author's code has a syntax or type error | Track 3 (uncaptured frame) | `prepare` | Clear: headless names group and line |
| Code uses a refused construct (`@binding`, `dpdx`, `cl_` name, over 16 KB, no `fn shade(`) | Track 1 unit tests | Check at the call | Clear: `SketchUsageError` at the sketch line |
| A loop passes `ITERATION_LIMIT` | Track 2 (d) | Guard returns `T()`; testing-mode flag | Clear headless (transcript warning naming the group); a published browser figure shows what headless showed |
| A terminal returning loop breaks after injection | Track 1 unit test, Track 2 (d) | Guard returns instead of breaking | Clear (it compiles) |
| A guarded but heavy shader passes the GPU watchdog; device lost | Track 4 (simulated) | Shaders off for the page; existing notice and recreate | Clear: notice and console warning |
| Device lost during a figure's first frame | Track 4 | First-frame loss kept on the lost path | Clear: notice; wakes without shaders |
| A very slow frame on the server's lavapipe | none | Existing child timeout (`run.ts:226-246`) | Clear: "stopped after … s" |
| Shader compiles in Dawn, fails in Safari/Firefox | Track 3 policy test with a fake compile result | Browser fallback | Clear in the console; the figure draws without the effect |
| Two figures compile at once; errors cross | Track 3 interleaving test | Push, create, pop synchronously | Clear |
| A compile awaited while holding the canvas texture | none needed: ordering | `prepare` before `getCurrentTexture` | n/a |
| More sources in use than the cache keeps idle | Track 3 (33 sources) | Frame-local map; only idle sources trimmed | Clear (all draw, compiled once) |
| Source built from a changing value (time in `code`) | Track 3 (churn) | Warning; idle-source trimming | Clear headless and in development figures; a published figure stalls, as a slow picture does today |
| Inputs read from the model inside a picture body, not in `deps` | Track 2 (f) for the declared case | Existing stale audit (`picture-calls.ts:52`) | Clear when an audit sees it; a change that comes and goes between audits is unseen, as for any value in a picture body |
| Shader output NaN or outside 0..1 | Track 2 (a) variant | Clamp and `select` | Clear in frames |

## Agent-flow / user-flow edge cases

**Walk 1: an agent adds a shader and runs headless.**
1. `draw` returns `v.group({ effects: { shader: { code, inputs: { dusk: model.dusk, size: [900, 600] } } } }, scene)`.
2. `resolveGroup` → `copyEffects` (`style.ts:165-171`, `:107-113`) checks keys and code (Track 1), clones.
3. The resolve walk builds the `GroupNode` (`nodes.ts:96-110`, its `effects` field).
4. The runner calls `prepare` after `draw` (Track 3); the new source compiles once and is cached.
5. On a captured frame, `#frame` (`renderer.ts:291`) → `#encode` → lowering `#group` → `#job` (`lower.ts:177-184`, `:115`) → `fxPlanOf` (`effects.ts:54`) plans the shader. No reach: the layer's rectangle is unchanged (`lower.ts:123`).
6. `draws.ts:203-206`: lighting, then `encodeFx` (`fx.ts:114`): adjustments, blur, painterly, **shader**, glow and shadow.
7. Work counters charged via `effectPass`; `CostWatch` judges (`budget.ts:160`).
8. The transcript shows the frame. The way out: the agent removes the effect; the cached pipeline stays until it is idle and more than 32 idle sources are kept or the renderer is released (`renderer.ts:281`).

**Walk 2: compile error.** Steps 1-3 as above. Step 4 throws `ShaderCompileError` (``shader in group "sky": line 2: …``); the runner records it with that frame and the step it was in (`runner.ts:160-161`). The agent fixes line 2 and re-runs.

**Walk 3: a box figure with a shader in a person's page.** `FigureMount.tsx` mounts the sketch; the shared device opens (`shared-gpu.ts:38-62`). First frame: `#present` awaits `prepare` (one late frame), then takes the canvas texture and draws. In Safari, compile fails → the group draws without the shader; one console warning. If the device is lost: the listener (`shared-gpu.ts:46`) turns shaders off for the page; the notice shows (`start.ts:183-186`); on the next wake every figure redraws without shaders. The way out: a reload clears the flag (module state).

**Walk 4: a shader inside a picture.** `v.picture({ key: "sky", deps: [dusk] }, () => [v.group({ effects: { shader: { code, inputs: { dusk } } } }, …)])`. A new `dusk` makes a new version and a new raster (`rasters.ts:62`); same source, so no compile. `prepare` finds the source through the placement's version even on frames whose body did not run. If the author leaves `dusk` out of `deps`, the kept version keeps its old input, and the stale audit warns when it next runs (`picture-calls.ts:52`).

Edge cases:
- **Wrong field.** A value baked into `code` instead of `inputs`: ADDRESSED (churn warning, Track 3; docs). A value in `inputs` but not in a picture's `deps`: ADDRESSED by the existing audit, with its known gap (Failure modes). Shader on a style instead of a group: works the same (R2); ADDRESSED.
- **Stale ref.** Shaders hold no references; no texture inputs in this version. ADDRESSED.
- **Two agents touching the same card.** Sketches are files an agent edits; the only shared state added is the page-level "shaders off" flag, which only turns on. ADDRESSED.
- **Hand-edit drift.** A person editing the WGSL by hand meets the same checks and compile errors. ADDRESSED.
- **Fabricated free-form value.** `code` is free-form by design; the check and the compile reject anything that is not a `shade` function in WGSL. Input names are checked as identifiers. ADDRESSED.
- **Validation error UX.** Errors name the effect, the line inside the shader, and the group path or sketch line, e.g. ``effects.shader.code line 4: `@binding` is not allowed; read values through `inputs` ``. ADDRESSED (Tracks 1 and 3).
- **Partial migration.** No data migrates; sketches without `shader` are unchanged. ADDRESSED.
- **Stored state that never clears.** The pipeline cache: frame-local map released at submit, failure or an uncaptured return; idle sources trimmed between frames; all of it with the renderer. "Shaders off for the page": cleared only by reload, on purpose; nothing inside the page clears it. The testing-mode flag: per frame. ADDRESSED.

## NOT in scope

- **Reading other pixels (`reach`, `colorAt`).** Needed for the PixiJS shader's displaced bleed and edge darkening. Not now: it needs its own contracts, found in review: reach that adds to earlier effects' reach in order (blur, then a displaced read), clamping reads in the author's coordinates (under scale `[4, 1]` a device-pixel clamp lets a 2-unit reach read 8 units vertically), pictures drawn as one layer (`picture-reads.ts`), and a work charge for an unknown number of reads per pixel. Wash `bleed` already gives a bleeding edge. See *Open design questions*.
- **Painting transparent pixels, or changing alpha.** A shader that creates coverage would fill different rectangles in different picture tiles (`lower.ts:118-123` culls per tile), and a shader whose alpha depends on colour would differ between a nested lit group's colour pass and its material replay (`lower.ts:181-183`).
- **Texture inputs** (another picture, an image, the paper texture). A picture as an input makes one raster depend on another, which the raster cache (`rasters.ts`) and turned layers (`turns.ts`) do not model. The paper tooth combines today: put `paper` in the same `effects` (it runs before the shader).
- **A `paper(pos)` helper or a noise helper.** `PAPER_WGSL`'s names (`shader-paper.ts:15,37`: `rnd`, `paperAt`) would take names authors use; a renamed copy is a later, additive change. Authors write their own hash, as the PixiJS build did.
- **CSS colour strings as inputs.** Numbers only; a sketch passes `[r, g, b]`.
- **Vertex shaders, compute shaders, full pipelines, multiple render targets, blend state.** Excluded by the boxholder's framing.
- **Counting ALU cost in the work counters.** A new counter needs a budget calibrated on real sketches.
- **Box-agent figure guidance.** The figure instructions are not changed. Revisit once dev agents have used it.

## Decisions

Settled 2026-11-22 by the boxholder: "I don't have opinions on those really, but go ahead and implement". Each open question below takes its lean:

1. No neighbour reads in this plan; a later subplan if a sketch needs more than wash `bleed`.
2. Picture versions key shader inputs through `deps`, with the existing stale-picture check as backstop.
3. A device loss on a page where any shader ran turns shaders off for every figure on the page until reload.
4. `ITERATION_LIMIT` starts at 256 per pixel, confirmed or adjusted with `cli run --timing --ratio 2` during implementation. **Settled at 256.** On this Mac (Dawn, Metal), a 480×320 canvas at ratio 2 (960×640 device px) under one full-canvas shader: every pixel's loop at the limit, each iteration one value-noise sample, took 2.4 ms of GPU `effect` time per frame (and warned); a bounded 15-iteration loop of the same body 0.39 ms; no shader 0 ms. Not measured on the server's lavapipe, which is not available here; a slow shader there is a slow child process, which `bbx figure run`'s timeout already stops.

## Open design questions (settled above)

- **For the boxholder: neighbour reads.** Should a later version let the shader read other pixels of its layer (the PixiJS bleed)? Lean: not until a sketch needs more than wash `bleed` gives; then a subplan with the contracts listed in *NOT in scope*.
- **For the boxholder: picture keying.** The proposal said picture versions "must key on shader source and inputs". In this plan they key through `deps`, as every value in a picture body does, with the existing stale audit as the check. Automatic keying would need the effect's values before the version lookup, which runs before the body. Lean: `deps`.
- **For the boxholder: one loss turns off every shader on the page.** A lost device cannot be traced to one figure, so after a loss of a device on which any custom shader ran, all shaders on the page stop until reload, healthy ones too. Lean: accept; losses are rare and the notice says what happened.
- **`ITERATION_LIMIT`.** Lean: 256 iterations per pixel, all loops together. The PixiJS shader's pointwise part needs about 15 (three fbm calls of five octaves). Settle with Track 2's `--timing` on this Mac and on lavapipe before the docs name the number.

## Knowledge audits

New agent-facing concept: writing a shader effect. Add `dev-cl-shader` to `beebox/src/dev/knowledge-audits.yaml` beside `dev-cl-contract` (`:9855`): "In a canvas-loop sketch, how do you animate a custom shader effect over a group with the dusk level from the model?", expecting `effects.shader`, `fn shade`, and the value passed through `inputs` (not in `code`), reading `BRUSHES.md`. Run `pnpm knowledge-audit run --dev --filter dev-cl-shader` before landing and record the status comment.

## What will hold this after it ships

- The decisions with branches are pure functions in `scene/shader-source.ts` (`checkShaderCode`, `guardLoops`, `inputLayout`), reached by fast unit tests.
- The browser policy (compiled, failed, shaders off → plan with or without the shader) is a pure decision, tested without a browser; the interleaved-compile and first-frame-loss tests use fakes, as `test/gpu/error-scopes.test.ts` does.
- GPU behaviour is held by `test/gpu/shader-effect.gpu.test.ts` (Track 2's six cases) in the existing `*.gpu.test.ts` tier, run one at a time under `bin/with-gpu`. No new tier.
- The example's events file runs in `examples:check`, which fails on any warning.

## Implementation order

1. Track 1 first chunk: `scene/shader-source.ts` and its unit tests.
2. Track 1 rest: `Effects.shader` type, `checkShader` in `style.ts`; recorder tests in `test/scene/recorder.checks.test.ts`.
3. Track 2: `ShaderPasses.encode`, prelude, `FxPlan.shader`, `encodeFx` stage, `materialPlan`; GPU tests (a)-(c), (e), (f). (Track 2 needs a compiled pipeline; until step 4, tests compile through `prepare`'s core directly.)
4. Track 3: source walk, `prepare`, callers in the browser surface and the headless runner, `ShaderCompileError`, churn warning, testing-mode flag; GPU test (d) and Track 3's tests.
5. Track 4: "shaders off" flag, first-frame loss path, notice wording.
6. Track 5: docs, example, registry, `examples:check`, knowledge-audit entry.

Before step 1, run `pnpm --dir beebox layout-check --explain canvas-loop/src/scene` and `--explain canvas-loop/src/gpu` with stubs at `scene/shader-source.ts` (imported from `scene/recorder/style.ts` and `gpu/effects.ts`) and `gpu/shader-user.ts` (imported from `gpu/fx.ts`, `gpu/renderer.ts`, and the browser surface), to see whether either becomes an entry. `pnpm doc-check` on the docs commit.

## Rollout shape

Tests first, per track, as listed. No data changes shape, so no migration. The feature is additive: a sketch without `effects.shader` lowers and renders exactly as before, which Track 2 test (a) and the existing GPU suites confirm. Done when the six GPU cases, the unit tests, the Track 3 and 4 tests, `examples:check` and the knowledge audit pass.
