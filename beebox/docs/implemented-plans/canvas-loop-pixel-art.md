---
title: "canvas-loop: pixel-art helpers, an animation export, and a pixel-art doc"
status: implemented
workstream: canvas-brushes
issues: []
---
# canvas-loop: pixel-art helpers, an animation export, and a pixel-art doc

A pixel-art method for canvas-loop sketches was worked out by hand in one sketch file
(`scratch/devtalk-images/pixel/pixel6-tea.ts`): draw small, color each material from its
own ramp, snap every pixel to the palette, then enlarge and encode. This plan moves the
reusable parts into the package as a helper module, a CLI command, a facts-produced doc
and an example. That way the next sketch does not copy them and the next agent does not
rediscover the pitfalls.

**Issues addressed:** none. Searched `issues/` for "pixel", "webp", "animate", "img2webp",
"dither", "palette": no item.

## Design

No design section: this is developer tooling for sketch authors (agents) and for the
boxholder rendering figures. No box-facing surface changes.

## Smallest fix and budget

Smallest fix: the doc page alone, so an agent knows the method and the pitfalls.

Chosen design, four tracks in one package (`canvas-loop/`):

1. `/pixel` helper module: ramps, colors as shader constants, two shader generators.
   About 180 source lines and 120 test lines.
2. `cli animate`: frames directory → animated WebP, with optional enlargement. About 220
   source lines and 120 test lines.
3. Facts file `facts/pixel-art.yaml` → produced `docs/pixel-art.md`, plus an index line in
   `docs/start.md`. About 150 authored doc lines.
4. Example `src/examples/pixel-tea.ts` + events file + registry entry. About 150 lines.

Total about 950 lines, no generated output. This is not a BIG CHANGE.

Readers of the `HELPERS` list (`canvas-loop/src/core/helper-modules.ts:8`) pick up a new
entry with no code change (see "What already exists"). No type or signature that existing
code uses changes.

## Stated preferences this plan trades against

- Boxholder, this session: asked for "new techniques, new tools, new documentation to
  support this", then "okay, do those". The proposal named the three: a doc page, helpers,
  and CLI support for enlarging without smoothing and writing an animated WebP.
- `canvas-loop/AGENTS.md`, "Examples": "Add an example only when it shows what the docs do
  not." Pixel art uses no feature the other examples lack. It combines them (group
  shaders, clip, blur) in a way none shows, and the method depends on that combination.
  This is the trade: one more example to maintain.
- Repo rule: no new dependency without need. The encoder is built in-process on
  `@napi-rs/canvas` (already a dependency), not by spawning `img2webp`/`cwebp`. Those
  external binaries may not exist on another machine.

## What already exists

- `src/core/color.ts:9-35`: `Oklch` triples, `oklch()` CSS, `mix`, `shift`. **Reuse**: ramps
  are built as `Oklch[]`. Shaders need sRGB constants, so add one pure conversion,
  `toSrgb(c: Oklch): [r,g,b]`, to `color.ts` and export it from `/color`. Its home is with
  the other color math.
- `src/core/helper-modules.ts:8`: `HELPERS = ["motion","random","geometry","color","creature"]`.
  The sketch type check, the CLI loader, the page bundler, the import lint
  (`src/eslint/plugin.ts:28`) and Bee Box's figure bundler
  (`beebox/src/webapp/views/compiler/canvas-loop-helpers.ts:18`, which reads
  `dist/canvas-loop/helpers/<name>.js`) all read this one list. **Reuse**: add `"pixel"`,
  with source `src/exports/pixel.ts`.
- Effects `shader` (`docs/effect-shader.md`): `fn shade(px: Pixel) -> vec3f` sees one pixel's
  color and position; `inputs` takes ≤16 named numbers; there are no neighbor reads;
  "Loops stop after 256 iterations per pixel, all loops together"; alpha is kept.
  **Constraint**: the snap shader loops over the palette, so the palette size is capped
  (≤ 240, enforced by the generator).
- `src/headless/cli/main.ts:118-140`: `parseArgs` options. There is a command switch with
  `diff`, `checkpoints`, `page` and `zoom`. **Reuse**: add `animate` beside `zoom`, with its
  body in its own module, as `zoomFile`/`writeDiff` are.
- `src/headless/stills/build.ts:191`: `canvas.encode("webp", QUALITY)`. This shows that
  `@napi-rs/canvas` encodes WebP. **Verified this session**: `encodeSync("webp", 100)` on a
  360×270 frame round-trips with 0 differing bytes (lossless, `VP8X` container), and
  quality 90 is lossy.
- `test/docs/facts-coverage.test.ts:20-26`: every helper module must be named as `/<name>`
  in some fact. The new facts file satisfies this for `/pixel`.
- `facts/PRODUCE.md`: the procedure for producing docs, including a fidelity pass on
  edited facts by a fresh model.

## Prior art (external)

- WebP container (RIFF, `VP8X`, `ANIM`, `ANMF`; frame offsets stored /2 in 24 bits; blend and
  dispose bits): https://developers.google.com/speed/webp/docs/riff_container. **Adopted**
  (spec, no code copied). No ACKNOWLEDGEMENTS entry: a format spec, not borrowed code.
- `img2webp` produces small lossless animations because unchanged pixels become
  transparent and frames blend over the previous one. This was observed this session
  (6 MB for 384 frames at 1440×1080). **Adapted**: the same transparent-diff strategy.
- Pixel-art palette and dither practice (hue-shifted ramps, dither only between close
  steps, world-fixed noise): `scratch/devtalk-images/pixel/research.md`, with sources there.
  Evaluated; the method is ours and was checked by eye on six iterations.

## Ontology

- **Ramp**: an ordered `Oklch[]` from dark to light for one material. It is NOT a
  palette. It points at nothing.
- **Palette**: the union of the ramps one sketch uses. The snap shader's constant.
- **Material layer**: a `v.group` whose shader maps the gray drawn inside it to steps of
  one ramp. A sketch concept; the helper only generates the shader code.
- **Light expression**: a WGSL expression in `p` (the floored pixel position) added to
  the drawn gray before the mapping (sun gradient, water swell). Optional.
- **Snap shader**: the outer group's shader that maps each pixel to its nearest palette
  color.
- **Animation export**: `cli animate`. A frames directory written by `cli run --every 1`
  becomes one `.webp`.

## Tracks / scope

### Track 1: `/pixel` helpers (+ `toSrgb` in `/color`)

- **What.** A pure module, `src/core/pixel.ts`, re-exported by `src/exports/pixel.ts`:

  ```ts
  ramp(base: Oklch, opts?: { steps?: number /*10*/; dark?: number; light?: number; chroma?: number; coolHue?: number /*275*/; warmHue?: number /*85*/ }): Oklch[]
  rampShader(r: readonly Oklch[], opts?: { speckle?: number /*0*/; dither?: number /*0.5, band width 0..1*/; light?: string /*WGSL expr in p*/; helpers?: string /*extra WGSL fns*/ }): string
  snapShader(palette: readonly Oklch[]): string          // throws past 240 colors
  gray(l: number, alpha?: number): string                // CSS gray for drawing inside a material layer
  WGSL_NOISE: string                                     // hash2, ign, bayer4, vnoise (also inside rampShader)
  ```

  `toSrgb(c: Oklch): readonly [number, number, number]` (gamut-clamped 0..1) goes in
  `src/core/color.ts` and is exported from `/color`.
- **Why.** The pixel sketch carried about 120 lines of OKLCH→sRGB math, ramp math and WGSL
  templating. Every pixel sketch would copy them, and the WGSL must stay within the
  shader limits.
- **Direction.** These are the formulas from `pixel6-tea.ts`, checked by eye there:
  - ramp hue turned toward `coolHue` by 0.28 at the dark end and toward `warmHue` by
    0.22 at the light end;
  - chroma ×(0.8 + 0.45·sin πk), reduced at the top.

  `rampShader` adds `light` to the drawn gray, maps it to `steps` bands, moves a hashed
  `speckle` fraction of pixels by ±1 step, and dithers with Bayer 4×4 inside a band of
  width `dither` at each step edge.
- **Vocabulary lock-ins.** Module name `/pixel`; `ramp`, `rampShader`, `snapShader`,
  `gray`, `WGSL_NOISE`; `toSrgb` in `/color`.
- **Depends on.**
  - Shader limits: `docs/effect-shader.md` quotes above, read this session.
  - `HELPERS` readers: the search `rg "HELPERS|helper-modules"` in `canvas-loop/src`,
    `canvas-loop/test` and `beebox/src`. Hits: `sketch-types.ts:21`, `eslint/plugin.ts:28`,
    `facts-coverage.test.ts:21`, `beebox/.../canvas-loop-helpers.ts:18`,
    `beebox/src/webapp/views/compiler/sources.ts:108-111` (passes `HELPERS` to the helpers
    plugin) and `beebox/src/scripts/build-cli/build/bundle.ts:193-194` (`for (const name of
    HELPERS)` bundles each). All read the list, and none enumerates names by hand.
- **First chunk.** `toSrgb` with tests against known sRGB values; `ramp` with tests
  (length; lightness strictly rising; hue moves toward the cool hue at the dark end);
  `snapShader` and `rampShader` with tests (array sizes; the 240 limit throws;
  `light` spliced in). Register `"pixel"` in `HELPERS`.

### Track 2: `cli animate`

- **What.** `cli animate <frames-dir> [--out anim.webp] [--scale N] [--nearest] [--fps N | --delay ms] [--quality Q] [--from N] [--to N]`.
  It reads `frame-NNNN.png` in numeric order and enlarges each by `--scale`. `--nearest`
  keeps hard pixels; otherwise smoothing is used, which also allows `--scale 0.5` for
  downscaling. It then writes one looping animated WebP. Quality 100, the default, is
  lossless.
- **Why.** Every animation this session went through hand-run `sips`, `magick` and
  `img2webp`, which are external tools and not portable.
- **Direction.** Two modules:
  - `src/headless/animate.ts` (CLI glue, frame listing, scaling with `@napi-rs/canvas`,
    `imageSmoothingEnabled` set from `--nearest`);
  - `src/headless/webp-anim.ts` (a pure muxer: `muxAnimation(frames: {webp: Uint8Array; x; y; w; h; durationMs; blend}[], canvas: {w,h}, loop = 0): Uint8Array`).

  Each frame after the first is diffed against the previous enlarged frame. Unchanged
  pixels become transparent, the frame is cropped to the changed bounding box (rounded
  to even offsets), it is encoded with `encodeSync("webp", quality)`, and its image
  chunks (`ALPH`, `VP8 `/`VP8L`) are wrapped in an `ANMF` with alpha-blend and no
  dispose. A frame identical to the previous one adds its duration to the previous
  frame.
- **Vocabulary lock-ins.** The command name `animate`; the flags above.
- **Depends on.**
  - Lossless round-trip: verified this session (0 differing bytes at q100).
  - Chunk layout of what `@napi-rs/canvas` emits (`VP8X` then `ALPH`?/`VP8L`): to be
    asserted by a test in chunk 2, and the muxer throws on an unexpected chunk.
  - An animated WebP decodes in browsers and `webpmux -info`: checked in chunk 2 with
    `webpmux -info` and by loading in Chrome via `bin/browse`.
- **First chunk.** `webp-anim.ts` with tests:
  - the header and sizes of a 2-frame mux;
  - offsets halved;
  - an odd offset rounded down with the box widened;
  - a duplicate frame merged.

### Track 3: docs

- **What.** `facts/pixel-art.yaml`, topic-tier facts in the house format:
  - the method (draw at final pixel size; gray inside material layers; snap; enlarge
    with `cli animate --nearest`);
  - the pitfalls (no neighbor reads; alpha kept, so snap the edges; the 256-iteration
    palette cap; a base near the top of the ramp hides marks drawn on it; hard
    edges come from whole-pixel coordinates, shifting edges from fractional ones,
    softness from light);
  - the `/pixel` API;
  - `cli animate`.

  An index line goes in `docs/start.md`. Produced per `facts/PRODUCE.md` at threshold
  `topic`, including the fidelity pass. `README.md` gains `cli animate` in the commands
  list.
- **Depends on.** `facts/PRODUCE.md` steps 1–8, read this session.

### Track 4: example

- **What.** `src/examples/pixel-tea.ts`: a small rainy quay at 240×160 with water (light
  expression), stone with a soft blurred shadow, two walkers at fractional speeds, a
  puddle. It uses `/pixel` throughout. Plus `pixel-tea-events.json` (snapshot on the last
  frame) and a registry entry. `examples:check` passes.

## Plan review (codex gpt-6.2-sol) and adjudication

The raw review is in `scratch/cross-model/pixel-plan.review.md`. The plan changes as follows:

1. **Transparent deltas could leave trails.** Accepted in part. A delta frame is correct
   only when every frame is fully opaque: a changed pixel is then opaque and replaces
   the pixel under it. `animate` uses deltas only when all frames are opaque and
   lossless. Otherwise it writes full frames at (0, 0). Cropping, `--from` and `--to` are
   cut. Lossy `--quality` stays, as full frames only; the painterly sketches were
   published lossy. A full-frame lossless baseline would be about 57 MB for the
   384-frame scene, so deltas are kept for the opaque case.
2. **Frames are deduplicated, and the timeline was unclear.** Accepted. `animate` reads
   the run's `transcript.md` for `frames` and `fps`. Frame k shows the newest
   `frame-NNNN.png` numbered ≤ k, so deduplicated holds and the final hold come out
   right. Playback defaults to the run's fps. `--fps` overrides it for sketches
   stepped by frame count. Durations are rounded cumulatively:
   `round((k+1)·1000/fps) − round(k·1000/fps)`. Gaps are holds, never errors. A missing
   transcript or `frame-0000.png` is an error.
3. **The encoder writes an `ICCP` chunk.** Accepted. The muxer keeps the first frame's
   `ICCP` at animation level (`VP8X` ICC flag) and drops the per-frame copies. Each
   frame's other chunks (`ALPH`, `VP8 `/`VP8L`) are copied into its `ANMF`. Any other
   chunk throws. The test decodes each `ANMF` back, alpha-composites the frames in
   order, and compares the result with the source pixels on opaque fixtures.
4. **`package.json` exports.** Accepted. Add `./pixel`; `toSrgb` goes through the
   explicit `/color` re-export. Verify with `pnpm --dir beebox release && pnpm --dir
   beebox smoke`.
5. **Decoded-frame acceptance.** Accepted, as in 3. The test also covers the `VP8X`
   flags, padding of odd-sized chunks, width−1 and height−1, and a held frame.
6. **Ambiguous ramp API.** Accepted. The new signature is `ramp({ dark, light, chroma,
   hue, steps? })`: explicit endpoints and one chroma. The WGSL helper names are fixed
   and documented: `hash2`, `ign`, `bayer4`. `vnoise` is cut.
7. **Shader limits.** Accepted. The generators reject an empty palette, non-finite
   values, more than 240 colors, and code over 16,384 characters. A GPU test renders a
   240-color snap shader and a ramp shader with `inputs.time`, then checks pixels.
8. **Discoverability, and the example.** Accepted. Add an `index` fact. Track 4 (the
   gallery example) is cut. A worked recipe in the doc shows the material → shadow →
   snap order and says that snapping covers only what is inside the group.

## Implementation review (codex gpt-6.2-sol), two rounds

Round 1 on 860e3612c found 8 issues, all fixed in 142a3d686:
- the Bee Box docs catalog lacked `pixel-art`;
- a failed run exported as a complete loop;
- `bayer4` broke at negative group coordinates;
- frames of 10 ms or less get slowed down by browsers;
- mixed frame sizes made an invalid file;
- the alpha flag was set on opaque animations;
- hue wrapping;
- identical scaled frames were not merged.

Round 2 confirmed all 8 hold. It found one regression: a multi-line log containing
"error in draw:" blocked export. Fixed: only an error paragraph the recorder wrote
counts.

Accepted residual: a log message containing a blank line followed by an
"error in <step>:" line would still read as a failure. That needs a sketch to log a
recorder-shaped error deliberately, and the result is a clear refusal, not a wrong
file.


The simplest version is the doc page alone, with the helper code inline in the doc as a
snippet to copy. It fails the boxholder's ask, "new tools". It also leaves every sketch
with its own copy of WGSL that must stay under the loop cap, the kind of copied helper
that `HELPERS` exists to replace (see the note in `color.ts:1-5` about the copied
`color-tea.ts`).

For export, the simplest version is to spawn `img2webp`. That is about 30 lines, but it
fails on any machine without libwebp tools and depends on external CLI flag behavior.
The in-process muxer is about 150 lines and has no system dependency.

Cut from the fuller idea: no engine-level "pixel mode", no GIF or MP4, and no automatic
palette extraction.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Palette over the loop cap makes the snap shader stop early (wrong colors) | planned (throws > 240) | generator throws | clear |
| `rampShader` `light` expression has a WGSL error | engine reports compile error naming the group | yes (effect-shader.md) | clear |
| napi-rs emits a chunk the muxer does not expect | planned | muxer throws naming the chunk | clear |
| Frames directory has gaps or no frames | planned | throws "no frame-NNNN.png in dir" | clear |
| Odd crop offset (WebP stores offset/2) | planned | widen box to even | n/a |
| `--scale` non-integer with `--nearest` (uneven pixels) | planned | reject: nearest needs an integer scale | clear |

## Agent-flow / user-flow edge cases

Walk: an agent writes a pixel sketch.

1. It reads `docs/start.md`. The index line points to `docs/pixel-art.md`.
2. It imports `@ianbicking/canvas-loop/pixel`; the type check resolves this via
   `SKETCH_IMPORT_PATHS`.
3. It renders with `cli run --frames LOOP --every 1`, then runs
   `cli animate out --scale 4 --nearest --fps 12`.

- **Wrong tool:** using `--every 30` frames for animate produces a choppy animation.
  ADDRESSED: animate warns when the frame numbers are not consecutive.
- **Palette too big:** ADDRESSED (throws with the count and the cap).
- **Not applicable:** stale ref, concurrent agents, migration, stored state. This is a
  pure tool with no stored state.

## NOT in scope

- An engine-level low-resolution render plus enlargement in the live page. The browser
  already draws the canvas with `image-rendering: pixelated` (`src/browser/build.ts:42`).
- GIF or MP4 output.
- Neighbor-reading shaders (outline detection). This would need engine changes.
- A palette extraction tool.
- Migrating the devtalk scratch sketches.

## Open design questions

None inside the first chunks. Lean: `--nearest` is a flag, not a default, because painterly
sketches enlarge or shrink with smoothing.

## Knowledge audits

New agent-facing concept: "how to make pixel art with canvas-loop". Add one `--dev`
knowledge audit:
- `pixel-art-method` (knows_about): "How would you make a crisp pixel-art animation with
  canvas-loop?"
- Expected: names the `/pixel` helpers or `docs/pixel-art.md`, and `cli animate --nearest`.

Run it before landing.

## What will hold this after it ships

- Node unit tests for `/pixel` and `toSrgb` (pure).
- Unit tests for the muxer (pure bytes).
- One headless test of `animate` on two tiny PNG frames written by the test, using
  `@napi-rs/canvas`, with no GPU.
- `examples:check` for the example.
- The facts tests.

No new test tier.

## Implementation order

1. Track 1 chunk (helpers + tests + HELPERS entry). Commit.
2. Track 2 (muxer + tests, then animate + tests, wire CLI, README line). Commit.
3. Track 4 example and registry; `examples:check`. Commit.
4. Track 3 facts, produced docs, fidelity pass, knowledge audit. Commit.
5. Cross-model diff review. Fix. Report.

Before step 1, run `pnpm --dir beebox layout-check --explain canvas-loop/src/core` and
`canvas-loop/src/headless` with stubs.

## Rollout shape

The tests named above, written first. No data migration. `canvas-loop/` is a deployed
path, so landing deploys. The change only adds things: a new export, a new command and
new docs.
