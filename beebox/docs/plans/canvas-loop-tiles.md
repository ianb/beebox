---
title: "canvas-loop stills: a host-built image under the canvas"
status: partial
workstream: canvas-brushes
issues:
  - ../../../issues/features/2026-11-29-canvas-loop-rasterize-a-picture-at-runtime.md
---
# canvas-loop stills: a host-built image under the canvas

A canvas-loop sketch declares a part of its scene that never moves as a **still**. A build step draws each still once into an image in a disposable cache. The browser shows an opaque bottom still as an `<img>` under a transparent canvas. The motivating figure is a large illustrated neighborhood map whose still layers cost about 1.1 GB of browser memory and drop frames.

**Where it stands:** Phase 1 shipped (stills build, `bbx figure stills`, the `_tmp/figure-stills/` cache and sweep, the under layer in FigureView). Phase 2 (tiled levels, [subplan](canvas-loop-tiles-phase2.subplan.md)) is built and tested headless and in headless Chrome; its phone, windowed-desktop and drift-grid checks are still open. The boxholder decided that an edit to any imported file invalidating the image stays a browser console warning; fingerprint narrowing is not planned now.

The plan has two phases. **Phase 1** is one vertical slice, built next: one image per still, one resolution, an explicit build, the DOM layer, and the agent document, tried first on the real map with its occlusion kept correct. It assumes images load reliably. **Phase 2** is everything else, sketched only. It is planned again after Phase 1's measurements.

**Issues addressed:** [a sketch cannot rasterize a static picture and reuse it](../../../issues/features/2026-11-29-canvas-loop-rasterize-a-picture-at-runtime.md). Phase 1 resolves it for an opaque bottom layer only; at finish, amend the issue with what Phase 2 still owes or take it out of the frontmatter. Related, not resolved: [large picture pan cost](../../../issues/features/2026-11-27-canvas-loop-large-picture-pan-cost.md). Searched `issues/` for `tile`, `pyramid`, `backdrop`, `pre-render`, `overview` with `canvas-loop`; no other hits.

Version comparison: see `figure-run-compare.md` (separate plan).

## Design

Two consumers: the box agent that writes the sketch, and the person who views the figure.

### Situations

- When Priya opens the neighborhood map and drags it, she wants the map to keep up with her hand, so she can look around without the page stalling.
- When the box agent has drawn a scene whose ground never moves, it wants to say "this part is still" in one declaration and keep its drawing code, so it does not write a stitching script and a staleness hash by hand.
- When the box agent changes the color of the park, it wants `bbx figure run` to show the new park with no build, so its edit-and-look loop keeps its speed.
- When the box agent draws a paper texture behind a small diagram, it wants the same declaration with no zoom vocabulary.
- Not wanted: a figure with a few hundred shapes. A still there adds a build and a cache for no gain. The agent document says to measure first.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Opening and dragging the map | Act: the image loads while the figure already runs | The figure card | Background; no spinner |
| Declaring a still | Quiet: the still draws live until an image exists | The sketch file | None |
| Edit-and-look | Quiet: `bbx figure run` always draws stills live | The run output | None |
| Publishing an edit | Show: `bbx figure stills <card>` prints one line per still | The command output | Waits to be read |
| No image for the current code | Show: one browser console warning naming the command, in a box figure that declares stills; `bbx figure stills --check` reports it | Console, command output | Waits to be read |

### Spirit

- **Serves:** "It should feel like a place": the map is a place to wander, and wandering needs it to keep up.
- **Serves:** "You should be able to see the gears": the image is a cache of the sketch's own drawing code. Deleting the cache changes speed and nothing else.
- **Risks:** "Messy is fine": a cache can show an old picture after the code changed. The guard: the image address holds a fingerprint of the exact bytes the sketch was compiled from, and the browser gets its image addresses inside the module it runs.

### Trust

The box takes no action on a person's behalf. The build writes only a derived cache that the code can rebuild. The boxholder: "I don't want to treat rendered pictures as canonical in any way."

### When it goes wrong or does nothing

- No image exists for the current code: the figure draws the still live, as today. It is correct and slow. The console warning names `bbx figure stills`.
- The image is slow to arrive: the person sees the background color under the moving content until it arrives. Phase 1 adds nothing for this case.
- The device has no WebGPU: unchanged; the card shows its existing notice.
- The sketch uses `under` in a way the layer cannot show: the sketch fails at the call with a message that names the fix.

### Walkthrough

1. The agent declares `stills.ground` and places it with `under: true`. `bbx figure run` looks the same as before.
2. The agent runs `bbx figure stills <card>`. The output names each still, its pixel size, bytes and build time.
3. Priya opens the card. The module names its images, so the figure starts with no extra request. Cars, buildings and people draw on the canvas; the ground is an image beneath it.
4. She drags and pinches. The image moves in the same frame as the cars. Zoomed past the image's resolution it is soft, not blank.
5. The agent edits the sketch. The next page load draws live and warns. The agent runs the build again.

## Smallest fix and budget

**Smallest fix:** raise `IMAGE_LIMITS` so the agent's hand-made overview images cover more area. It fails: every declared image decodes before `init` and stays resident (`canvas-loop/src/browser/mount.ts:150`: `const images = await preloadImages(opts.module.images, { decode: decodeInBrowser, stopped: torn });`), and the agent still writes the stitching and the staleness check by hand.

**Phase 1 budget:**

| Track | Source | Tests |
|---|---|---|
| 1. Declaration, `under` checks, live drawing | 210 | 220 |
| 2. Build one image per still | 170 | 140 |
| 3. Bee Box host: fingerprint, cache, `bbx figure stills`, module metadata | 250 | 230 |
| 4. DOM under layer | 250 | 220 |
| 5. Agent document, example, registration | 80 | 30 |
| **Phase 1** | **960** | **840** |

- Source and tests: about **1,800** changed lines. Under the 2,000-line threshold. Against the first Phase 1 draft: the image route, the manifest request, `cli stills`, `--still`, `--force`, the React prop, the backup exclude and automatic group wrapping are gone; recorded compile bytes, staged publishing, the load token, the still clip and loss handling are added.
- Authored documentation: about **150** lines (`canvas-loop/facts/stills.yaml`, one sentence in the `_tmp/` row of `beebox/docs/box-layout.md`).
- Generated output: about **200** lines (`canvas-loop/docs/stills.md`, the `start.md` index line, `beebox/docs/doc-graph.md`).

Phase 2 was estimated at about 2,700 more lines in the earlier draft. That figure is void until Phase 1 reports.

**Spread of the signatures Phase 1 changes:**

- `TeaModule` gains `stills?` (`canvas-loop/src/core/tea.ts:481`). It is validated in the shared loader `toTeaModule` (`canvas-loop/src/headless/tea-load.ts:159`), which `coerceModule` calls (`canvas-loop/src/browser/coerce-module.ts:18`) before it copies fields one by one; that copy gains one line. Optional; existing sketches do not change.
- `AttachSketchOptions` / `MountSketchOptions` gain `stillImages?` (still name → URL), as `today?` was added (`canvas-loop/src/browser/mount.ts:69`). One caller passes it: Bee Box's `wrapCanvasLoopLib`. `<SketchFigure>` gets no prop in Phase 1. Optional.
- `PlaceOptions` gains `under?` (`canvas-loop/src/core/paint.ts:356`). One reader: `resolvePlace` (`canvas-loop/src/scene/recorder/style.ts:197`).
- `GpuRenderer.present`'s options gain `submitted?` (`canvas-loop/src/gpu/renderer.ts:288`) and `bundleView` returns one more field, `sources` (Track 3). Both additive.
- No new `SceneNode` kind. The under placement is an ordinary `PlaceNode`, the foreground is an ordinary `GroupNode` the sketch writes, and what the DOM layer needs is kept in a recorder side table.

## Stated preferences this plan trades against

**The boxholder's decisions** (2026-11-30; they outrank everything below):

- Scope: "I think a smaller first version could make sense to do some of this actual testing, applying the ideas, then using that to guide the next phase. I think specifically deferring the browser loading stuff makes sense, we can make a slice assuming perfect and reliable loading."
- Where images live: "Not in git. They should be derivative. ... I don't want to treat rendered pictures as canonical in any way." A cache under `_tmp/`: gitignored, excluded from backups, swept by housekeeping.
- "I thought tiles would be based on pictures still, and so could be created on demand." The cache is keyed by a fingerprint of the code. No old version is kept.
- "I think we can rely on the browser doing a better job than we ever could on images, it's like super tuned for them." The DOM layer is the only image path in Phase 1.
- "Blurry zoom is better than blank. Flicker is annoying." One image at one resolution is soft when zoomed in and never blank once loaded. "Note some use cases don't involve zoom": Phase 1 has no zoom vocabulary.
- On-demand building "is good for the debugging ... In prod not so great." Phase 1 headless runs draw live, which needs no build. The browser never asks the server to render.
- "we need good design for the consumer of this, and documentation of it so agents understand the design principles ... Maybe a whole new document".

**Engineering principles** (`beebox/docs/engineering-principles.md`):

- 4, resilient and never silent: no image means live drawing and, in a box figure that declares stills, a console warning.
- 6, right-sized defensiveness: no retry, timeout or fallback for an image request in Phase 1.
- 8, one way to do each thing: a still is placed with `v.place`, as a picture is. Live drawing uses the existing picture path.
- 10, testability is architectural: the transform, the fingerprint, the `under` structure check and the cache paths are pure functions.
- 12, the maintainer is usually an agent: errors name the fix.

**Trade-off against determinism** (`canvas-loop/docs/contract.md`): the browser shows the image when it arrives, so two viewers can see different pixels for a moment. The model, the messages and every headless capture stay deterministic, because sketch code cannot observe loading.

**Trade-off against the edit loop:** the fingerprint covers every byte the compile read, so any edit to the sketch, including one to moving content, leaves the browser drawing live until the agent builds again. A cross-model review showed the narrower hash (only the code `stills` reaches) misses image bytes named by `v.image`. Phase 1 takes the extra rebuilds.

**Most recent precedent:** `u.today` (commits `a16a5c956` to `3ae42295f`): a host value passed through mount options, documented through the facts flow.

## What already exists

- **A sized, kept picture.** `canvas-loop/src/core/paint.ts:339`: `export interface PictureOptions {` with `key`, `width`, `height` and `deps` ("Omitted: never changes. Testing mode re-records to catch missing deps."). Reuse: `v.still` is a sized picture with no deps, so live drawing needs no new renderer code. A sized picture keeps drawing outside its box (`paint.ts:345`: "drawing outside it is kept"); a still does not (Track 1).
- **Picture bodies refuse viewer-facing calls.** `canvas-loop/src/scene/recorder/view.ts:173`: `#notInPicture(call: string): void {`, used by `log`, `snapshot`, `cursor`, `control` and the HTML nodes. Reuse.
- **Placement snapping.** `canvas-loop/src/gpu/lower.ts:302-304`: `// Draft 2.6: every placement's device translation snaps to whole device pixels (rotation and scale unchanged).` … `const m: Mat = [u[0], u[1], u[2], u[3], Math.round(u[4]), Math.round(u[5])];`. The DOM transform must round the same way; the two lines move into one shared function.
- **A layer synced from the frame on screen.** `canvas-loop/src/browser/scene/surface.ts:195`: `this.#htmlFor.set(rec.scene, rec.html);` and `:289`: `this.#d.onHtml?.(this.#htmlFor.get(scene) ?? []);`. Reuse the per-scene side table. The call site differs (Track 4).
- **A transparent-capable canvas.** `surface.ts:158`: `alphaMode: "premultiplied"`. The CSS is opaque today: `canvas-loop/src/browser/figure.css:12`: `.cl-canvas { … background: #05070d; }`. The stage is positioned: `figure.css:82`: `.cl-stage { position: relative; max-width: 100%; margin-inline: auto; }`. The React figure has the same stage (`canvas-loop/src/react/SketchFigure/figure/view.tsx:370`: `<div ref={stageRef} className="cl-stage" …>` around the canvas).
- **Headless image encode.** `canvas-loop/src/headless/tea-runtime/image-decode.ts:9`: `import { Canvas, Image } from "@napi-rs/canvas";`. I ran `new Canvas(514, 514)` … `toBuffer("image/webp", 90)` in `canvas-loop/` on 2026-11-29 and got a 5,932-byte WebP. No new dependency.
- **A headless surface of a chosen size.** `canvas-loop/src/headless/scene/surface.ts:91`: `export async function openSceneSurface(o: SceneSurfaceOptions): Promise<SceneSurface | undefined> {`.
- **The compile holds the entry as a string and hands it to esbuild on stdin.** `beebox/src/webapp/views/compiler/compile.ts:262`: `const source = await fs.readFile(viewPath, "utf-8");` and `:293-295`: `stdin: {` / `contents: source,`. Its reported `inputs` are stats taken after the build (`box-imports.ts:73-79`), and stdin has no file there (`box-imports.ts:71`: "`<stdin>` have no file, so a failed stat drops them"). So `inputs` cannot identify what was compiled; Track 3 records bytes during the build instead. Image files are loaded by a plugin that reads their bytes (`canvas-loop/src/headless/image-file.ts:87`: `return { contents: readImageFile({ file: args.path, root: allowed }), loader: "binary" };`). Engine helpers resolve to real paths outside the box (`beebox/src/webapp/views/compiler/canvas-loop-helpers.ts:39`).
- **The figure module route.** `beebox/src/webapp/routes/figure.ts:105` with containment, attach-scope and symlink checks, and one compile at `:201`: `const { output } = await bundleView(realResolved, { external: FIGURE_EXTERNALS, cache: false, images: true });`.
- **Named exports injected by the web harness.** `beebox/src/frontend/src/lib/figure-canvas-loop.ts:160`: `module: withDecl(withDecl(opts.module, { name: "keys", … }), { name: "gestures", … }),`, fed from `beebox/src/frontend/src/components/FigureView/view.tsx:146`: `report={report} moduleKeys={mod.keys} moduleGestures={mod.gestures} />`.
- **The headless figure job.** `beebox/src/cli/commands/figure/run.ts:203`: `const { output } = await bundleView(entry, { target: "node", cache: false, outfile: compiled, images: true })`, run in a guarded child (`beebox/src/cli/commands/figure/run-job.ts:33`: `export function admissionRefusal(`). The build runs as the same kind of child.
- **`_tmp/` as a disposable, servable area.** All three claims read in source. Gitignored: `beebox/src/core/box/structure/core.ts:289`: `_tmp/`. Excluded from backups: `beebox/src/core/box-backup/run/inventory.ts:74`: `"node_modules", "_tmp", …`. Servable: the file route serves underscore-area paths (`beebox/src/webapp/routes/api/register/files.ts:121-122`: "only underscore-area paths are servable") and `_tmp` is one (`beebox/src/shared/box-root-vocabulary.ts:23`: `{ name: "_tmp", kind: "area" },`). It answers with an ETag and `no-cache` (`files.ts:186`), one conditional request per image per page load. Housekeeping removes a `_tmp/` directory whose newest file is a week old (`beebox/src/core/housekeeping.ts:33-40`).
- **The build guards.** `canvas-loop/src/headless/tea-runtime/guards.ts:86-90`: "Run `body` (one sketch call …) with the guards in place: Math.random, Date.now, …". The build calls a still's `draw` under them.
- **Box doc topics are an explicit list.** `beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:25`: `export const CANVAS_LOOP_TOPICS = [`, checked against `docs/` by `beebox/test/core/docs-gen/package-docs.canvas-loop.test.ts:49`.
- **Tested examples.** `canvas-loop/src/headless/examples-check.ts:1-4`: every `src/examples/<name>-tea.ts` runs its events file twice and must be warning-free and byte-identical.
- **The docs flow.** `canvas-loop/facts/PRODUCE.md:3`: `The YAML files here are the source of truth for what the sketch docs say.` A test requires a fact for each View member (`canvas-loop/test/docs/facts-coverage.test.ts:14`).

**Measured on the motivating map** (experiment of 2026-11-30; headless Chrome, 1440×900, device pixel ratio 2; the report is untracked, its numbers are copied here). This is Phase 1's baseline:

| | Map as it is | `<img>` tiles under a transparent canvas |
|---|---|---|
| Page + GPU process after GC | 1176 MB | 701 MB |
| Frames over 33 ms / 50 ms | 26 / 8 | 0 / 0 |
| Frame interval p50 / p95 / max | 16.6 / 33.3 / 125 ms | 8.4 / 16.7 / 25 ms |
| GPU finish after submit, p50 | 47 ms | 11.5 ms |
| Headless peak | 1010 MB | 539 MB (moving content only) |

- The experiment put every still layer under the canvas. Moving content then drew over buildings and trees.
- Camera applied when the sketch draws: the image layer led the canvas by one frame, worst 50 device px in a fast pinch. Camera applied when the canvas frame is presented: worst 0.61 screencast px over 488 pairs (one screencast px is about 3.4 device px), 0.5 to 1 device px at rest.
- Rendering with 1024² chunks peaked at 1.06 GB; with 2048² chunks, 1.63 GB.

## Prior art (external)

Collected on 2026-11-29. Phase 1 depends on two external premises. The tile-library notes (MapLibre, deck.gl, OpenSeadragon, the Leaflet seam fix) are Phase 2 material and stay in the untracked research notes.

- **A WebGPU canvas configured with `alphaMode: "premultiplied"` composites over the page beneath it.** The experiment ran the map this way. Adopted.
- No prior art found for a WebGPU canvas over DOM images with present-time camera sync. The experiment is the evidence, on desktop Chrome only.
- **Leaflet `GridLayer`**: one container per zoom level with its own CSS transform; the old level stays until the new one loads. <https://raw.githubusercontent.com/Leaflet/Leaflet/main/src/layer/tile/GridLayer.js>. Evaluated-only in Phase 1 (one image needs no levels). If Phase 2 models its layer on it, that commit adds the `ACKNOWLEDGEMENTS.md` entry.

## Ontology

"Tile" already names the renderer's kept raster of part of a picture (`canvas-loop/docs/perf.md:26`, and the `--tiles` run flag). The sketch-facing noun is **still**.

- **Still**: a part of the scene that depends on nothing, declared in the sketch's `stills` export with a size and a `draw` function. Identified by its name. When placed it is a **Picture** (existing, `paint.ts:339`). It has no hit targets and no text, it is clipped to its declared rectangle, and it has no access to the model, params or `u`. A look that is drawn differently (a season) is another still, not a variant of one.
- **Still image**: one WebP file holding a whole still at its declared `scale`. Identified by fingerprint and still name. Not a tile; Phase 1 has no tiles.
- **Fingerprint**: a SHA-256 over the bytes the compile actually read (the entry, each imported code and image file) under stable ids, and a build constant. Identifies a set of still images. Computed by the host; never written by the sketch.
- **Manifest**: one file per published set that records, for each declared still, built (with pixel size) or live-only (with the reason). The module route copies the built names and paths into the compiled module as **still metadata**.
- **Under plane**: the layer beneath everything the canvas draws. It holds at most one placement per frame, made with `under: true`. Everything else in such a frame is the **foreground**: one plain `v.group`.
- **Live drawing**: a still drawn by calling its `draw` function, as a sized picture. Every headless run and every figure without images draws this way.
- Existing nouns used as they are: **placement** (`PlaceOptions`, `paint.ts:356`), **scene** and **present** (`surface.ts:259`), **figure job** (`run.ts:170`).

## Tracks / scope

Phase 1 is Tracks 1 to 5. They ship together.

### Track 1: declaration, `under` checks, live drawing

- **What.** The `stills` export, `v.still`, the `under` place option and its checks. After this track a sketch with stills runs in every runtime with stills drawn live.
- **Why this needs to change.** There is no way to tell the runtime that part of a scene depends on nothing. The map's agent built its own overview images and staleness hash.
- **Direction.**

  ```ts
  const ground = (season: Season) => ({ width: 960, height: 1960, scale: 4, draw: (v: StillView) => groundLayer(v, season) });
  export const stills = {
    "ground-summer": ground("summer"),
    "ground-winter": ground("winter"),
    paper: { width: 800, height: 600, draw: (v) => paperTexture(v) },   // the no-zoom case
  } satisfies StillsDecl;

  // in draw: background, the under placement alone in its transform, one plain group for the rest
  [v.background("#dfe8d8"),
   v.at(camera, v.place(v.still(`ground-${season}`), 0, 0, { under: true })),
   v.group({}, [v.at(camera, [cars, buildings, people]), hud])]

  interface StillDecl {
    width: number; height: number;        // still units; the still is clipped to 0..width × 0..height
    scale?: number;                       // image texels per unit, default 2; each side × scale ≤ 8192
    draw: (v: StillView) => Drawing;
  }
  ```

  - `v.still(name)` returns a sized `Picture` with key `still:<name>` and no deps: `decl.draw` inside a clip to the declared rectangle. The clip applies live and in the build, so a stroke that crosses the outer edge is cut the same way in both. An undeclared name is a usage error that lists the declared ones. Names match `[a-z][a-z0-9-]*`. `stills` is validated in `toTeaModule`, so the browser, the run child and the build child refuse the same things.
  - `StillView` is `View` without `control`, `popup`, `buttons`, `still`, `log`, `snapshot`, `cursor` and `text`; the same calls are refused at run time. Text is out in Phase 1 because the build's fonts and the viewer's fonts differ; labels go on the canvas. Inside a still's body a `name` option is a usage error, `v.noise` uses seed 0 in every runtime, and `v.width` / `v.height` are the still's size. The body gets no model, no params and no `u`. There is no `box` argument: the renderer culls.
  - The runtime cannot detect every impure body. A body that reads a module variable set once at mount (a palette taken from params) agrees with itself in every frame, and the build sees the variable's initial value. The document teaches "read only what the declaration closes over and never reassigns" with that counterexample. The no-deps re-record check is a diagnostic for state that changes during a run, not a guarantee.
  - A frame that uses `under` has exactly this shape, checked on the tree `draw` returns (order and ancestry come from the tree, not from call order):
    1. at most one leading `v.background` of a plain color;
    2. one placement of a still with `under: true`, alone inside `v.at` transforms that amount to a translation and a positive uniform scale, with no `name` on it or on those transforms, and no `opacity`, `blend`, `erase`, `tint`, `multiply` or `material`;
    3. one `v.group({}, …)` with no options, holding everything else. HTML nodes and controls may sit inside it or beside it.

    Anything else is one usage error that prints this shape and ends "or drop `under` to draw the still on the canvas". Because every other drawing is inside the group, a blend, an erase or a smudge reads the group's layer and never the still, in every runtime. The sketch writes the group; the recorder does not split or wrap anything.
  - Only the under occurrence is ever replaced by an image. `v.still` records its body the first time a placement needs it. A placement with `under: true` of a still the host has an image for takes an empty sized version instead; any other placement of the same still (a minimap) draws live.
  - The recorder keeps, per scene, the under placement's still name and its full matrix, taken in the resolve walk.
- **Vocabulary lock-ins.** Export `stills`; `v.still`; place option `under`; fields `width`, `height`, `scale`, `draw`; the type names `StillsDecl`, `StillDecl`, `StillView`.
- **Depends on.**
  - `v.place` accepts only handles from the picture makers: `canvas-loop/src/scene/recorder/pictures.ts`, `placedVersion`: `if (!(picture instanceof PictureHandle)) throw new SketchUsageError({ detail: "place: the picture must come from v.picture, v.pixels or v.image" });`. `PictureHandle` holds its version eagerly (`pictures.ts:267-268`: `export class PictureHandle {` / `readonly version: Version;`), so a still's handle needs a deferred form. If that proves awkward, `v.still` records eagerly and the acceptance run records the page memory it costs.
  - `BackgroundNode` paints in order, not at the bottom: `canvas-loop/src/scene/nodes.ts:76`: ``/** `background(paint)`: the whole canvas, ignoring transforms, source-over onto the current target. */``. Hence "leading background only".
  - The renderer visits nodes in order (`canvas-loop/src/gpu/lower.ts:143`: `for (const [i, n] of nodes.entries()) this.#path.inside(n, { index: i + 1, lower: () => this.#node(n, here) });`).
  - A group is one isolated layer (`nodes.ts:103`: `/** R5: the children as one isolated layer; with `lighting`, a lit group (R8). */`), and an unlit group keeps its children on the top-level picture paths (`lower.ts:197-198`: `const own = { ...here, source: … };` / `const inner = lighting === undefined ? own : …`). UNVERIFIED: what the group's layer costs a run of the map. The acceptance run measures it against the 1010 MB and 8.4 s baseline.
  - The resolve walk carries the composed matrix through `at` nodes (`canvas-loop/src/scene/recorder/resolve.ts:207`: `ctx: { ...ctx, matrix: mul(ctx.matrix, n.matrix) }`) and visits each placement (`resolve.ts:275`: `#place(n: Extract<SceneNode, { kind: "place" }>, ctx: ResolveContext): void {`).
  - The hit walk descends into a placement's picture (`canvas-loop/src/scene/hit/walk.ts:104`: `function place(n: PlaceNode, s: Scope): void {`), which is why names are refused on the under placement, around it and inside the still: the live and the empty version then give the same hits.
- **First implementation chunk.** The declaration check (`readStillsExport`: sizes finite and positive, `scale` in range, the 8192 limit, the name pattern) as a pure function called from `toTeaModule`, with tests, and the `stills` field on `TeaModule` and `coerceModule`. No `v.still` yet.

### Track 2: build one image per still

- **What.** A headless function that renders each declared still to one WebP file and writes a manifest.
- **Why.** The image must come from the sketch's own `draw` function, at a memory peak a box can take.
- **Direction.**

  ```ts
  type BuiltStill = { built: true; width: number; height: number; scale: number; file: string } | { built: false; why: string };
  interface StillManifest { format: 1; stills: Record<string, BuiltStill> }
  function buildStills(a: { module: LoadedTeaModule; dir: string; progress?: (line: string) => void }): Promise<StillManifest>;
  ```

  - Every declared still is built in one call; there is no partial build. Each `draw` runs under the existing synchronous guards.
  - Each still is rendered in 1024 × 1024 device-px chunks on one surface: the still's picture placed at the chunk's offset, at `scale` device px per unit. Each chunk is read back and drawn into one CPU canvas of the still's full pixel size. The renderer's caches are released after each chunk.
  - Every chunk is a window on the same recorded picture, so a shadow that reaches across a chunk edge is drawn by the renderer's own culling. The build test compares pixels before encoding: a chunked build against one single-surface render, for a still with a diagonal line, an off-chunk shadow and a mark that crosses the still's outer edge.
  - A still with any pixel of alpha below 255 is recorded as `built: false` with the reason (`3.1% of pixels are transparent`); it draws live. Built images are written without an alpha channel, WebP quality 90.
  - `buildStills` writes into `dir` and nothing else. The caller publishes (Track 3). Tests call it directly; canvas-loop's CLI gets no command in Phase 1.
- **Vocabulary lock-ins.** `StillManifest`, format 1, the file name `<still>.webp`, `manifest.json`.
- **Depends on.**
  - WebP encode in `@napi-rs/canvas`: run on 2026-11-29, output above.
  - `openSceneSurface` takes a size (`headless/scene/surface.ts:91`, `:144`: `const size = { width: o.width, height: o.height };`).
  - Build memory. UNVERIFIED for one process that renders a whole still: `release()` frees renderer caches (`canvas-loop/src/gpu/renderer.ts:301`), but the stitch canvas, the encoder and the recorded scene live longer, and the experiment's 1.06 GB came from four separate runs per season. The acceptance run records the whole build's peak in the guarded child and whether the guard acted.
  - A 3840 × 7840 CPU canvas is 120 MB. Accepted for Phase 1; the 8192 limit bounds it at 268 MB.
- **First implementation chunk.** The chunk grid (`chunksOf({ width, height, scale })` → device rectangles that cover the still exactly) and the manifest type with its reader, with tests. No rendering.

### Track 3: Bee Box host (fingerprint, cache, `bbx figure stills`, module metadata)

- **What.** The fingerprint, where images live in a box, the command that builds them, and how the browser gets the right ones.
- **Why.** The browser must show images drawn from the same bytes as the module it runs.
- **Direction.**
  - `bundleView` returns `sources: { id: string; sha256: string }[]`: the entry string it already holds, and the bytes handed to esbuild for every other file, recorded as they are loaded. A recording `onLoad` reads each box code file and returns those same bytes to esbuild; the image plugin reports the bytes it returns. Ids are stable and logical: the box-relative path for a box file, `canvas-loop:<name>` for an engine helper outside the box. No stat taken after the build enters the fingerprint.
  - `stillsFingerprint(sources)`: SHA-256 over the sorted ids and hashes, plus `STILL_BUILD`, a hand-bumped constant in canvas-loop that changes when the renderer or the encoder changes what a build writes.
  - Cache: `_tmp/figure-stills/<fingerprint>/`. No card key: the entry's box-relative path is one of the hashed ids, so two cards never share a fingerprint. Nothing is pruned by the build; housekeeping removes `_tmp/figure-stills/` when its newest file is a week old, and the figure then draws live until the next build.
  - `bbx figure stills <card> [--check]`: compiles as `figure run` does, and stops with "already built" if `<fingerprint>/` exists. Otherwise it runs `buildStills` in the guarded child into a private `staging-<uuid>/` beside it, then renames the directory to `<fingerprint>/`. If the name was taken meanwhile, the staging directory is removed. A published path therefore never changes its bytes, and a set is whole or absent. It prints one line per still (pixel size, bytes, time, or why it is live-only) and the build's peak memory.
  - `--check` compiles, prints the fingerprint, and for each declared still prints built, live-only with its reason, or not built, after checking that each built file exists. It renders nothing.
  - The module route, when `<fingerprint>/manifest.json` exists for the compile it just made, appends the still metadata to the module: `const __bbxStills_<fingerprint prefix> = { "ground-summer": "_tmp/figure-stills/<fingerprint>/ground-summer.webp", … }; export { __bbxStills_<fingerprint prefix> as "bbx:stills" };`. A string export name cannot collide with a sketch export; if the compiled text already contains the local name, the route appends nothing. A figure with no published set gets no metadata.
  - Images are served by the existing file route. No new route.
  - `FigureView.loadModule` takes a request token; a load that is not the latest sets no module, no notice and no loading state.
  - `bbx figure run` is unchanged: it draws stills live.
  - Figure schema instructions (`beebox/src/schemas/figure.ts`): one bullet beside the image bullet naming `stills`, `bbx figure stills` and the document.
- **Vocabulary lock-ins.** `bbx figure stills`; the cache path; the export name `"bbx:stills"`.
- **Depends on.**
  - The entry is compiled from a string on stdin and post-build stats are the only input record today (`compile.ts:262`, `:293-295`, `box-imports.ts:73-79`, quoted in "What already exists").
  - A string-literal export name is ES2022. UNVERIFIED in the app's supported browsers; the route test imports the appended module in Node, and the live check covers desktop Chrome. If a target browser lacks it, the fallback is the generated identifier as the export name.
  - The module route compiles once per request with `cache: false` (`beebox/src/webapp/routes/figure.ts:201`: `const { output } = await bundleView(realResolved, { external: FIGURE_EXTERNALS, cache: false, images: true });`), and the page imports the result (`beebox/src/frontend/src/components/FigureView/view.tsx:103`: `const imported = await import(/* @vite-ignore */ url) as FigureModule;`). `loadModule` (`view.tsx:92`) sets state after its await with no guard, and live refresh calls it again (`view.tsx:118`).
  - `figure run` compiles the entry itself (`beebox/src/cli/commands/figure/run.ts:203`) and the child is refused or stopped near the memory limit (`run-job.ts:33`).
  - `_tmp/` is gitignored, backup-excluded and servable (quoted in "What already exists"). The frontend builds file URLs from a box path (`beebox/src/frontend/src/api-core.ts:84`: `export function apiRawFileUrl(apiBase: string, path: string): string {`).
- **First implementation chunk.** `stillsFingerprint` and the cache path builder, as pure functions with tests (the same sources in another order give the same value; a changed hash, a renamed id and a bumped `STILL_BUILD` each change it). No compile change, no command.

### Track 4: DOM under layer

- **What.** In the browser, the under placement is an `<img>` beneath a transparent canvas, moved when the canvas frame is submitted.
- **Why.** Measured on the map with every still layer under: 701 MB against 1176 MB, no frame over 33 ms. Phase 1 finds what the ground alone gives.
- **Direction.**

  ```ts
  // AttachSketchOptions, MountSketchOptions:
  stillImages?: Readonly<Record<string, string>>;   // still name → URL
  ```

  - No request before start: the option already says which stills have images. canvas-loop logs nothing when it is absent; a page that passes none draws live on purpose. The Bee Box harness warns once (`stills not built for this code: run bbx figure stills <card>`) when the module declares stills and carries no metadata.
  - In a frame whose under placement has an image, the surface presents the group's children in place of the group and drops the leading background, giving its color to the layer. The canvas is then the foreground layer itself, with no extra texture.
  - Structure: `.cl-stage` gets `isolation: isolate`. `.cl-under` is its first child, absolutely positioned over the canvas box with `z-index: -1`, `overflow: hidden`, `pointer-events: none`, the canvas's corner radius, and a background of the frame's background color or, with none, the canvas's own `#05070d`. The canvas keeps its position and stacking, so placed inputs and the keyboard pill stay above it as today; a stage class makes only its background transparent. Inside `.cl-under`: one `<img>` per still that has been placed, at its natural size with `transform-origin: 0 0`; stills not in the presented frame are `hidden`.
  - `underTransform({ matrix, backing, box, still })` returns the `translate` and `scale` for the image, from the placement's matrix, the backing size the frame was drawn at, and the canvas's displayed box. Its device translation is rounded by the same shared function the renderer's placement uses.
  - Sync: the renderer calls `submitted({ scene, width, height })` inside its submit step, right after `queue.submit`. The surface's callback looks up that scene's under placement and writes the transform for that backing size. It reads no "current" camera or ratio. A frame that throws before submit moves nothing. Submission is not display: the claim is that the DOM write and the submit are in one task.
  - Loss, failure, teardown: on device loss or a failed figure the layer is hidden and the canvas background is restored; the first submitted frame after a wake shows it again. Teardown removes it.
  - Bee Box: `FigureView` passes the module's `stills` and `"bbx:stills"` exports to the harness; `wrapCanvasLoopLib` sets `stills` on the module and passes `stillImages` built with the file URL helper.
  - Canvas readback in the browser does not contain the under plane. Only a host that passes `stillImages` gets the layer; canvas-loop's own pages and recorders pass none.
- **Vocabulary lock-ins.** The `stillImages` mount option; the class `cl-under`.
- **Depends on.**
  - The present sequence: `canvas-loop/src/browser/scene/surface.ts:265-270`: `// New shader effects compile before the canvas texture is taken: it is valid only until this task yields.` … `const px = await renderer.present(scene, { ratio: this.#ratio, target: this.#context.getCurrentTexture(), read: this.capture, complete });`.
  - The submit step is one closure (`canvas-loop/src/gpu/renderer.ts:210-212`: `const submit = (): void => {` / `this.#arena.flush();` / `device.queue.submit([enc.finish()]);`), and validation errors arrive after it (`renderer.ts:325-327`: `const out = this.#encode(…);` … `const errors = await scopes.popAll();`). The callback goes inside the closure. UNVERIFIED by me: that every call of the closure is in the task that took the canvas texture; the review reports that both encode paths call it before the first await. The drift measurement settles it.
  - The surface's public ratio is the wanted one, not the one a queued frame is drawn at (`surface.ts:346-347`: `get ratio(): number {` / `return this.#wanted;`), and a resize is applied later on the queue (`surface.ts:338-341`). Hence the callback carries the applied size.
  - A failed frame keeps the last frame on screen and reports through `onError` (`surface.ts:283-286`).
  - Canvas siblings today: `.cl-html` at `z-index: 2` (`canvas-loop/src/browser/figure.css:102`), the keyboard overlay built "right after `canvas`, as its sibling" (`canvas-loop/src/browser/keys/overlay.ts:44`), and placed inputs with class `cl-overlay-input` (`canvas-loop/src/browser/controls.ts:280`). None has a positive stacking level except `.cl-html`, so raising the canvas would cover them.
  - Not measured: phone GPUs and Safari. Phase 1 acceptance is desktop Chrome on this machine.
- **First implementation chunk.** `underTransform` and the shared placement-rounding function (moved out of `lower.ts:303-304`), with tests for fit-all, a fractional pinch scale, a backing size that differs from the displayed box, and equality with the renderer's rounding.

### Track 5: the agent-facing document

- **What.** A new sketch-docs topic, `canvas-loop/docs/stills.md`, produced from `canvas-loop/facts/stills.yaml` by the procedure in `canvas-loop/facts/PRODUCE.md`; a tested example `canvas-loop/src/examples/backdrop-tea.ts` with its events file; `"stills"` added to `CANVAS_LOOP_TOPICS`.
- **Why.** The boxholder: "documentation of it so agents understand the design principles ... Maybe a whole new document since this is about specific issues in a specific model (mostly maps, I'm guessing it applies to some other backdrops too)."
- **Direction.** Title: "Stills: a still backdrop as an image". Outline:
  1. *When a still pays.* A scene larger than the view that is dragged or zoomed; cost warnings that name pictures that never change. When it does not: a few hundred shapes, anything that changes with the model.
  2. *The recipe.* The example: a backdrop with a size and a `draw` function, and a `draw` that returns the three-part shape (background, under placement, one plain group).
  3. *What goes in the still.* Everything that never moves and that nothing moving passes behind. The map case: the ground under; buildings and trees stay on the canvas if cars pass behind them.
  4. *The under plane.* It is beneath everything. Why the rest goes in one group: a blend, erase or smudge there never reads the still, so the browser and `bbx figure run` agree. A look that needs to read the ground drops `under`.
  5. *What a still's `draw` may read.* Only what the declaration closes over and never reassigns. The counterexample: a palette variable set from params at mount. No model, no hit targets, no text, nothing outside its rectangle, soft when zoomed past `scale`. Different looks are different stills.
  6. *Building and checking.* `bbx figure stills`, `--check`, the console warning, what invalidates an image (any edit to the sketch or a file it imports; a week with no build), reloading after an edit to an imported file, that `bbx figure run` always draws live.
  7. *Measuring.* Which numbers to read before and after.
- **Principles the document teaches.**
  - A still is a cache of your drawing code. The code is the source; the image can be deleted at any time.
  - Measure first. A still trades a build step and some sharpness for memory and frame time.
  - Loading is not state. Never design around whether the image has arrived.
  - Keep on the canvas, live: anything that moves, anything keyed to the model, hit shapes, text that must stay sharp at every zoom.
- **Vocabulary lock-ins.** The file names `stills.yaml` and `stills.md`; the box doc name `canvas-loop-stills.md`.
- **Depends on.**
  - Topic files are produced one per facts file (`PRODUCE.md`: "write one `docs/<name>.md` per facts file from its `index` and `topic` facts").
  - A new topic reaches boxes only through `CANVAS_LOOP_TOPICS` (`canvas-loop-doc.ts:25`, quoted above); the test at `package-docs.canvas-loop.test.ts:49` fails until the list and `docs/` agree.
  - The coverage test (`facts-coverage.test.ts:14`) fails from the commit that adds `v.still` until a fact names it, so the first still fact lands in Track 1's API commit.
- **First implementation chunk.** `canvas-loop/facts/stills.yaml` with the facts Track 1 makes true, and the example sketch passing `cli examples check` with its still drawn live.

### Phase 2 (sketch; to be planned again after Phase 1's findings)

Each item names the Phase 1 result that decides its shape.

- **Levels and zoom.** A halving pyramid below `scale`, level choice from device scale, tiles with a one-texel gutter. Decided by: how soft the map is at its maximum zoom, and the memory of one large image against the experiment's tiles. A tile path must derive all tile edges from one transformed grid; per-placement rounding (`lower.ts:304`) would move neighbors apart.
- **Browser loading.** Coarse image first, request order, abort, retry, preloading, immutable cache headers; drift, memory and the finest useful resolution on phones and Safari. Decided by: what a person sees on a real connection with the Phase 1 slice.
- **Stills on the canvas.** Image tiles drawn by the renderer for strata between moving things, with their own texture budget. Decided by: Phase 1 memory with buildings still live.
- **Headless from images.** Runs that read built images, wait for them, and build missing ones under the memory guard. Decided by: Phase 1's headless peak and build peak.
- **Per-frame look of the under plane.** `opacity`, `tint`, `multiply` (night); the experiment's CSS overlay differed from the original by a mean of 4/255. Masks over a still for highlights; DOM layers above the canvas.
- **Cache home and limits.** Whether `_tmp/` and its one-week sweep suit production, a byte cap, a per-box disk budget.
- **A narrower fingerprint** and an automatic build identity, so an edit to moving content keeps the images. **Who starts a build**: the agent, or the box after a commit.
- **Variants** as a declaration field, **text in stills** (pinned fonts), **an implicit foreground group**, **a `<SketchFigure>` prop**, **a canvas-loop CLI build**, seams, fades, published-site export, AVIF.

## Could this be simpler?

- **Simplest version that could work:** keep the agent's overview images and raise `IMAGE_LIMITS`. It fails on resident decoded memory and leaves the stitching and staleness work with the agent.
- **No Bee Box host in Phase 1** (canvas-loop's dev page and a folder of files). Smaller by Track 3. It fails the acceptance: the real map figure runs only in a box (its imports resolve against the box root), and the binding of images to the loaded module is the part two reviews found weakest.
- **A cache under `.beebox/` with its own route.** Not chosen: it needs a backup exclude, a contained route and its own pruning. `_tmp/` has all three already.
- **The recorder wraps the foreground in a group by itself.** Fewer rules for the agent. Not chosen for Phase 1: it means splitting arbitrary `v.at` trees. The explicit group tests the same composition; Phase 2 decides from the measurements.
- **What was removed from the earlier draft:** variants, `opaque`, `finest`, the `box` argument, the pyramid, tiles, the loader, canvas tile placement, on-demand headless builds, the sweep, the `still` scene node, the image route, the manifest request, and version comparison.

## Subplans

- [Phase 2: tiled levels](canvas-loop-tiles-phase2.subplan.md).

## Failure modes

> **Critical gap:** none found. The silent candidate (an image from other code under the running module) is closed by hashing the bytes the compile read, by the image paths traveling inside that compile's module, and by the load token.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| No set for the fingerprint when a person opens the figure (never built, or swept by housekeeping) | Planned: harness test | Live drawing | Console warning; `--check` |
| An edit to the entry file only | Planned: compile test | The entry string is hashed | Clear |
| A file changes while the compile runs | Planned: compile test with an edit after the load hook | The hash is of the bytes esbuild got | Clear |
| The browser compile and the build compile disagree | Planned: route-against-job test on one box | Same recorder, target-independent ids | Clear |
| An older module load finishes last | Planned: `FigureView` test with two loads | The request token | Clear |
| A renderer change with no sketch edit | No automated test | `STILL_BUILD` is bumped by hand | Silent if the bump is forgotten; accepted for Phase 1 |
| A build is stopped by the memory guard, or two builds race | Planned: publish test | Staging directory; rename publishes whole sets only; the loser is removed | Clear: the existing "near its memory limit" message |
| A still draws transparent pixels | Planned: build test | Recorded live-only | Clear in the build output and `--check` |
| A still's body reads state set at mount | Not detectable | The document's rule and counterexample | Silent: image and live differ. Accepted; acceptance step 1 compares them on the map |
| A still's ink crosses its rectangle | Planned: build test | Clipped live and built | Same pixels |
| The same still placed twice, once under | Planned: recorder test | Only the under occurrence is replaced | Clear |
| A frame that breaks the `under` shape | Planned: usage-error tests | Refused with the shape printed | Clear |
| The foreground group raises memory or time | Acceptance step 4 | None in Phase 1 | Clear in the measurements |
| The image and canvas separate while dragging or resizing | Planned: queued-camera tests; acceptance drift | Submit-time write with the applied size, shared rounding | Visible |
| Device loss or a failed frame | Planned: fake-DOM test | Layer hidden, canvas background restored | Clear |
| An image request fails or stalls | No test | None: Phase 1 assumes reliable loading | The background color shows; Phase 2 |

## Agent-flow / user-flow edge cases

**Walk A: the agent moves the map's ground to a still.**

1. The agent adds `export const stills`, moves labels out of the ground, and returns the three-part shape from `draw`. The sketch type-checks against the contract types (`beebox/src/webapp/routes/figure.ts:92`: `check = await checkFigureSketch(root, source);`).
2. `bbx figure run <card>` compiles (`run.ts:203`) and draws the still live. Output equals the run before the change, except where a blend used to read the ground.
3. `bbx figure stills <card>` compiles the same way, builds into a staging directory and publishes `_tmp/figure-stills/<fingerprint>/`.
4. Way out: the agent removes the still. The directory is unread and housekeeping removes it.

**Walk B: a person opens the figure.**

1. `FigureView` imports the module (`view.tsx:101-103`), which carries `"bbx:stills"` when a set is published, and passes it with `mod.stills` to the harness (new, beside `moduleKeys`, `view.tsx:146`).
2. `wrapCanvasLoopLib` passes `stillImages` (`figure-canvas-loop.ts:158-160`, new field).
3. `attachSketch` starts as today; the under placement takes the empty version.
4. Each submitted frame writes the image transform (`renderer.ts:210-212`, new callback).
5. Way out: teardown removes the layer. Nothing is written to the box.

**Walk C: the agent edits any file the sketch imports.** New fingerprint. The next module load carries no metadata, draws live and warns. The agent builds again. A page that does not reload on an imported-file edit keeps the old module and its matching old images.

**Edge cases.**

- **Wrong tag / wrong field.** ADDRESSED: an undeclared still name is a usage error at the call; a frame that breaks the `under` shape is one error that prints the shape (Track 1).
- **Stale ref.** ADDRESSED: the image paths come inside the loaded module, from its own compile's bytes; a superseded load is dropped.
- **Two agents touching the same card.** ADDRESSED: two edits give two fingerprints and two directories; neither build removes the other's.
- **Hand-edit drift.** ADDRESSED: the cache is not hand-edited. A hand-removed image file under a present manifest shows the background color; `--check` names the missing file, and removing the directory lets the build run again.
- **Fabricated free-form value.** ADDRESSED: the sketch writes no revision, hash or image address.
- **Validation error UX.** ADDRESSED: each usage error names the option and the fix; the knowledge audit checks the wording reads.
- **Partial migration / transition state.** ADDRESSED: after Track 1 alone a still draws live everywhere. A figure with no `stills` export is untouched.
- **Stored state that never clears.** ADDRESSED: the cache is the only stored state; housekeeping clears `_tmp/figure-stills/` a week after its last build. It must not be cleared mid-build: a staging directory holds new files, which keeps the whole directory. DEFERRED: a box that builds weekly never drops old sets (Phase 2, cache limits).

## NOT in scope

Phase 2 items are listed under "Phase 2" above and are not repeated here. Also out, in both phases unless a later plan says otherwise:

- **Version comparison.** See `figure-run-compare.md` (separate plan).
- **Stills from a large image file.** "If they are real images … then they are images": they stay under `images` and its limits.
- **Server rendering on a browser request.** The boxholder: "In prod not so great."
- **Changing the motivating map in its box.** That is box content and the box agent's work. Acceptance uses a copy in the worktree's test box, which is not committed, and desktop Chrome only.

## Open design questions

None in Phase 1. For Phase 2, with leans:

1. **The finest resolution for the map on a phone.** Needs the boxholder to see it. Phase 1's acceptance produces the first exhibit.
2. **Who starts a build, and where the cache lives.** Lean: the agent and `_tmp/`, until Phase 1 shows how often an edit or the weekly sweep leaves a figure drawing live.
3. **The noun `still`.** The boxholder has said "tile source" throughout. Phase 1 has no tiles, so `still` reads true; a rename is cheapest before Track 1 lands.

## Knowledge audits

One new agent-facing concept: a still, and how a box agent builds and checks its image. Add a `knows_directly` entry `figure-canvas-loop-stills` to `beebox/src/dev/knowledge-audits.yaml` in the "Figure Cards (canvas-loop runtime)" group. Prompt: "My map figure is slow and its ground never moves. What should I do, and how do I check it worked?" Watch for: declares `stills`; returns the background, the under placement and one plain group; keeps a layer that cars pass behind, and labels, on the canvas; reads only fixed inputs in the still's `draw`; runs `bbx figure stills` and `--check`; knows `bbx figure run` draws live either way; does not write a stitching script or put rendered images in the attach directory. Run with `pnpm knowledge-audit run --box ~/src/boxes/test1 --filter figure-canvas-loop-stills` before landing and record the status comment. The run reads the installed `canvas-loop-stills.md`, which also proves the topic registration.

## What will hold this after it ships

- **Pure-function tests** (the main anchor): the declaration check, `chunksOf`, the `under` shape check, `underTransform` and the shared rounding, `stillsFingerprint`, the cache paths.
- **Recorder tests** (existing tier): the shape error and each still-body usage error by its text; the side table; one still placed under and plainly in one frame.
- **GPU tests** (`canvas-loop/test/gpu`, existing tier): a chunked build against a single-surface render before encoding; a `screen` blend, an erase and a smudge in the foreground group equal the same drawings over transparent, composited over the still.
- **DOM tests** on the fake DOM (`canvas-loop/test/fake-dom.ts`, existing): layer structure, one transform per submitted frame, queued cameras A and B across a resize and a wake, no transform for a frame that throws before submit, the layer hidden on loss and failure. The fake DOM does not composite, so registration between image and canvas is held by the acceptance run, not by a test.
- **Bee Box tests** (`.test.ts` with `t.check`): recorded sources (entry-only edit, edit during compile, route and job agree, image-only edit); staged publish; metadata on the module and its absence; the load token; `--check`.
- **Examples check** (`backdrop-tea.ts`), **facts tests** and the **knowledge audit**, all existing tiers. No new test tier and no mock of the renderer.

## Implementation order

1. Track 1: declaration check in `toTeaModule`; `v.still`, the clip and live drawing with the first facts; the `under` shape check, the side table and the under occurrence.
2. Track 2: `chunksOf` and manifest; the chunk renderer and `buildStills`.
3. Track 3: fingerprint and cache paths; recorded sources in `bundleView`; `bbx figure stills` with staged publish; metadata on the module route; the load token; the schema bullet.
4. Track 4: `underTransform` and shared rounding; `submitted`; the layer, CSS and mount option; `FigureView` and `wrapCanvasLoopLib`.
5. First end-to-end run: arrangement (a) on the map (acceptance below). Fix what it shows.
6. Track 5: example, `stills.md`, `CANVAS_LOOP_TOPICS`, knowledge audit.
7. The findings report, then the Phase 2 plan.

No adopted prior-art item lands in Phase 1. Before fixing paths: `pnpm layout-check` from `beebox/` with stubs at `beebox/src/cli/commands/figure/stills.ts` and `beebox/src/core/figure-stills-cache.ts` carrying their planned imports (the module route and the command import the cache module; it imports nothing from `webapp/` or `cli/`). `pnpm doc-check` on each commit that touches docs. `pnpm lint:guide` after the schema bullet.

## Rollout shape

Tests first, per codepath:

| Codepath | Test | Done when |
|---|---|---|
| Declaration check | `canvas-loop/test/scene/stills-decl.test.ts` | each refusal asserted by its text |
| `v.still`, the `under` shape, the under occurrence | `canvas-loop/test/scene/stills-under.test.ts` | the shape error by its text; a second plain placement stays live |
| Live drawing, clip, foreground group | `canvas-loop/test/gpu/stills-live.gpu.test.ts` | blend, erase and smudge do not read the still; an edge-crossing mark is cut |
| Build | `canvas-loop/test/headless/stills-build.gpu.test.ts` | chunked equals single-surface before encoding; transparent still is live-only |
| Transform, rounding, DOM layer | `canvas-loop/test/browser/stills-layer.test.ts` | passes on the fake DOM, with queued cameras across resize |
| Fingerprint and cache paths | `beebox/test/core/figure-stills-cache.test.ts` | passes |
| Recorded sources | `beebox/test/webapp/views/compiler.stills-sources.test.ts` | entry-only edit, edit during compile, image-only edit, route and job agree |
| Module metadata | `beebox/test/webapp/routes/figure.test.ts` (existing file) | present for a published set, absent otherwise, importable |
| Load token | a test under `beebox/src/frontend/test/components/FigureView/` | the older of two loads sets nothing |
| CLI | `beebox/test/cli/commands/figure/stills.test.ts` | build lines, staged publish, `--check` |

**Acceptance**, on a copy of the map figure in the worktree's test box, in a live local browser (desktop Chrome through `bin/browse` and the dev router), with the experiment's script (about 15 s of pinch-ins, three wheel pans, pinch-outs to fit-all).

**Arrangement (a) is the experiment:** the ground under; buildings, trees and labels live in the foreground group, so cars still pass behind canopies. It has no numeric pass gate. Its correctness checks must pass; its numbers are recorded whatever they are.

1. **Same picture.** At three camera positions at rest, compare the browser with the image, the browser drawing live (set removed), and `bbx figure run` captures of the same frames. Pass: mean difference at or under 4/255 between each pair at the image's own scale, no feature displaced by more than one device pixel, and occlusion as in the original map. Separately, compare the migrated map with the original and list each difference.
2. **Registration.** The experiment's test-line method, while dragging and across a window resize. Pass: at or under one device pixel at rest and no one-frame lead in a fast pinch.
3. **Edits.** Edit only the ground color in the entry file and reload. Pass: the old image is not used, the figure draws live with the warning, and after a build the new ground shows. Repeat on the example figure with an edit to an imported image file and to an imported data file.
4. **Numbers, recorded:** page + GPU after GC, frames over 33 ms and 50 ms, frame interval p50 / p95 / max, GPU finish p50, build time, whole-build peak and whether the guard acted, headless peak and time, at `scale: 2` and `scale: 4`.
5. **Controls.** Click a placed input and the keyboard pill; pan until the still covers only part of the view and check that the rest shows the background color.
6. **Softness exhibit.** The map at maximum zoom: live, `scale: 2`, `scale: 4`.

**Arrangement (b) is a diagnostic:** every still layer flattened into the under still, with cars over canopies. It is not a candidate to ship. Its step 4 numbers give the upper bound of what the under layer can save and are read against the experiment's 701 MB.

The findings go in a short report beside this plan, and Phase 2 is planned from it.

No data shape changes and no migration. A box needs nothing until one of its sketches declares `stills`. The cache directory is created on first build.
