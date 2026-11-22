---
title: "canvas-loop image assets"
status: draft
workstream: canvas-brushes
issues: []
---
# canvas-loop image assets

Let a canvas-loop sketch draw image files (PNG, WebP and AVIF first, then JPEG) that sit beside it: a photo background, a gallery of photos, a sprite sheet. Today a sketch can only draw shapes or compute pixels (`v.pixels`); it cannot load an image. The boxholder asked for it on 2026-11-21 ("no video, but we should be able to load image assets, so you can do that") after several reference demos (Motion's photo galleries, Revideo's avatar over a background photo) could only be approximated with painted art.

**Issues addressed:** none. Searched `issues/` for canvas-loop with image, photo, asset, png, jpeg, texture; no hits.

## Design

No design section: this changes the authoring surface of a developer sandbox and of box figures (a box agent may draw an image file that sits beside a figure's sketch), not what a person meets in the box beyond the figures themselves.

## Smallest fix and budget

**Smallest fix:** a sketch imports an image file beside it (`import photo from "./photo.png"`), lists it in `export const images = { photo }`, and draws `v.image("photo")`, a `Picture` placed like any other (its `width` and `height` are on the `Picture`). An image import is the file's **bytes** (`Uint8Array`), not a URL: every bundler already carries them inside the module, so the runtime decodes them without a fetch. The runtime decodes every listed image before `init`, in both runtimes.

**First chunk (end to end):** bounded local PNG, WebP and AVIF images (boxholder, 2026-11-21: "make sure webp and avif also work for images, I like those formats"; `@napi-rs/canvas` 1.1.0 `loadImage` decodes both headless, checked 2026-11-21, and Chrome and Safari decode both in `createImageBitmap`), one PNG drawn from the same figure source in the Bee Box browser figure and in `bbx figure run`, plus the standalone CLI. JPEG follows in chunk 2, once its decode contract (EXIF orientation, colour profile) is tested.

**Budget:** about 550 lines of source (import plumbing in five resolvers and the box compiler's asset policy, preload and teardown in two runtimes, asset-owned pixel versions, module handoffs, type declarations), 300 of tests, 80 of docs. About 1,000 changed lines.

## Stated preferences this plan trades against

- **Boxholder, 2026-11-21:** "no video, but we should be able to load image assets, so you can do that." Images only.
- **Boxholder, earlier this workstream:** `@/` imports in box code must keep working ("if there's a hole in what @/ importing can do, then that's something to fix"). An `@/` import of an image works and passes the same asset policy.
- **TEA discipline:** `draw` stays pure. Images decode once, before frame 0; nothing loads mid-run.
- **Determinism** (`canvas-loop/AGENTS.md:20`, a re-run reproduces the exact pixels): each runtime decodes the same bytes the same way every run. Browser–headless parity is not claimed; the decode contract below fixes the choices that would otherwise be left to the implementation, and a test measures the difference on a fixture.
- **One catalogue** (plan `canvas-loop-sketch-helpers.md`): `src/core/helper-modules.ts` stays an exact map of helper package names. Image extensions are a separate list exported beside it (`IMAGE_EXTENSIONS`), read by the same resolvers.

## What already exists

- `View.pixels(options, fill)` (`src/core/tea.ts:286`) and its recorder (`src/scene/recorder/picture-calls.ts:82`, `pictures.ts:106`): user-keyed versions, filled and audited per version, evicted when idle. **Not reused as is:** a key like `"image:" + name` could collide with a user key, the headless audit would re-copy every image, and a large image can exceed the 16 MiB idle budget and be destroyed and re-uploaded. **Reuse the lower layer:** one immutable, asset-owned `PixelsVersion` per decoded image, made at preload, wrapped in the usual frame-scoped `Picture` by `v.image`. The GPU upload path (`src/gpu/images.ts:14`, premultiplying at `:30`) is reused. The CPU version lives for the run; its texture is exempt from `ImageCache.endFrame()` idle eviction but is freed by renderer release and teardown (`src/gpu/renderer.ts:268`; browser sleep calls release), and the next draw re-uploads from the kept pixels without decoding again. Worst case per figure: 32 MiB CPU plus 32 MiB GPU, plus temporary decode buffers.
- `View.place(picture, x, y, options)`, `v.at({ scale })`, `Picture.width/height` (`src/core/paint.ts:314`): placing and sizing. **Reuse.**
- Removed-call table (`src/scene/errors.ts:23`, `"v.image": PICTURES`). **Change:** remove the entry; `v.image` checks its argument is a string naming a declared image, and a non-string first argument gets the old migration hint.
- `attachSketch` (`src/browser/mount.ts:116`): starts asynchronously. **Extend:** decode before `startFigure`; recheck teardown after decoding; close bitmaps on failure; drop results if torn down meanwhile.
- `teaRun` (`src/headless/tea-runtime/runner.ts:120`): **Extend:** decode before `init`; a failure is a `SketchUsageError` reported like an `init` error, with the transcript's header written.
- Module handoffs that rebuild a module from chosen fields: React `SketchFigure` (`src/react/SketchFigure/figure/view.tsx:112`, effect deps `:197`) and the box figure factory's `module` literal (`beebox/src/schemas/figure.ts:124`). **Extend** both to carry `images`.
- Resolvers: the Node import hook (`src/headless/sketch-imports.ts`), the page bundler (`src/browser/bundle.ts:27`), the dev-demo build (`src/dev-demo/build.ts:82`), the sketch type check (`src/headless/sketch-types.ts:65`, roots `:163`), the import lint (`src/eslint/plugin.ts`), and the box figure compiler (`beebox/src/webapp/views/compiler/compile.ts:280`, `@/` plugin `box-imports.ts:26`). **Extend** each.
- Checkpoints (`src/headless/checkpoint/save.ts:30`) copy sibling `.ts` files. **Extend:** copy sibling image files by the same rule, so a checkpoint re-runs.

## Prior art (external)

- esbuild's `binary` loader (an import becomes a `Uint8Array` of the file) and the `declare module "*.png"` convention of front-end builds. Chosen over the `dataurl` loader: the bytes need no `fetch`, so the box's `connect-src` policy (`beebox/src/lib/csp.ts:34`, no `data:`) does not apply.
- `createImageBitmap(blob, { imageOrientation: "from-image", premultiplyAlpha: "none", colorSpaceConversion: "default" })` (HTML Standard, ImageBitmap options), read back through an sRGB `OffscreenCanvas`; and `@napi-rs/canvas` 1.1.0 `Image` drawn to an sRGB canvas, which converts a profiled image when drawing. Both convert to sRGB; neither pinned API can reliably ignore a profile (WebKit carries the source colour space through `"none"`), so the contract is conversion, checked by fixture.

## Ontology

- **Image** (new): a `.png`, `.webp` or `.avif` (chunk 1) or `.jpg`/`.jpeg` (chunk 2) file beside the sketch or reached by `@/`, imported as its bytes.
- **`images` export** (new): `export const images = { name: bytes }`. Plain data; validated at load (each value a `Uint8Array`, names unique and non-empty).
- **Decoded image** (new, internal): straight-alpha 8-bit sRGB RGBA, EXIF orientation applied, as one asset-owned `PixelsVersion`.
- **`v.image(name)`** (changed meaning): the decoded image as a `Picture`.

## Decode contract

- Straight (unpremultiplied) alpha at the renderer boundary; the GPU premultiplies on upload as it does for `v.pixels`.
- Pixels are converted to sRGB in both runtimes; an image with no profile is taken as sRGB.
- EXIF orientation is applied in both runtimes (chunk 2, JPEG); dimensions are after rotation, and the header check reads the orientation so its size is the turned one. Gate: an asymmetric JPEG under orientations 1–8 (baseline and progressive) whose corner pixels and swapped dimensions are asserted in both, and a JPEG with an sRGB or a Display P3 ICC profile. Measured alike (HeadlessChrome 150, @napi-rs/canvas 1.1.0): those cases, grey and Adobe-RGB files, an EXIF segment anywhere before SOS in either byte order, and damaged-but-whole entropy data (the same wrong pixels in both).
- JPEG refusals (chunk 2), by what the two runtimes do differently or what is not decoded everywhere: arithmetic coding (Chrome fails, headless decodes); 12-bit samples (Chrome fails, headless draws transparent); a file cut before EOI (Chrome fails, headless draws the rest transparent); CMYK and YCCK (with an ICC profile they differ by up to 6 levels); lossless and hierarchical frames (Chrome and headless agree on lossless, Safari is not checked); a deferred height (DNL); two EXIF segments. Missing rows of a cut file whose EOI is present draw grey in both and are not detected.
- After the chunk-2 review (coordinator decisions, 2026-11-21): a JPEG with more than one IFD0 Orientation, an Orientation in the Exif sub-IFD, EXIF after SOS, a malformed SOS, or DHP/EXP is refused; a PNG `eXIf` or WebP `EXIF` orientation other than 1 is refused (Chrome applies the PNG one and headless does not; the reverse for WebP); an AVIF's `irot`/`imir` are drawn alike in both and a quarter turn swaps the checked size; preload reads and decodes a copy of each declared array; extensions are accepted in lower or all-upper case.
- An animated PNG or WebP draws its default (static) image, as `createImageBitmap` specifies; the headless decoder is checked to agree. An animated WebP's frames (ANMF) are checked to lie inside its VP8X canvas, so neither decoder draws larger than the header's size.
- An animated AVIF (ftyp major brand `avis`, or a `moov` track) is refused at preload: a decoder may draw a sequence frame larger than the primary item's `ispe`, which no header check bounds before decoding (coordinator decision, 2026-11-21, after cross-model review). The error says to use a still AVIF, a WebP or a PNG.
- AVIF can carry wide-gamut color and more than 8 bits; it is converted to 8-bit sRGB like any other image. Measured alike in both runtimes: nclx BT.709, BT.2020 and Display P3 primaries with the sRGB or BT.709 transfer, and ICC profiles (sRGB, Display P3). An HDR transfer (PQ, HLG) is refused at preload: headless draws the coded values where a browser tone-maps them.
- Gate: a fixture with a non-sRGB profile and semi-transparent pixels asserts expected sRGB values in both runtimes, with a stated tolerance for alpha rounding through readback. If a runtime cannot meet it, that format or profile case is refused at preload, not drawn differently.
- Corrupt input: a file whose header does not parse, or whose decode fails or returns other dimensions than the header, is refused; each decoder compares its own dimensions before allocating a readback canvas. A PNG's stream is checked first in both runtimes (chunk CRCs, IDAT inflating to exactly the IHDR's need, every scanline filter 0–4). Partial pixels from a truncated WebP or AVIF body are not promised to be detected.

## Limits

- **Per asset, at build time:** each bundler's checked loader refuses an image file over 4 MB (read bounded) before inlining it.
- **Per sketch, at preload** (so direct `attachSketch`/`teaRun` callers are checked too): the declared byte arrays total at most 4 MB; each image's header (PNG signature and IHDR; WebP `RIFF`/`WEBP` with its `VP8 `, `VP8L` or `VP8X` chunk; AVIF by a bounded ISOBMFF box scan to `ftyp` brand `avif`/`avis` and the primary item's `ispe`; JPEG by a bounded marker scan to its SOF) gives at most 2048 px a side; the sum of `width × height × 4` is at most 32 MiB of retained RGBA. Images decode one at a time.
- A playground bundle holds many sketches; the per-sketch limits apply to each sketch's `images`, not to the bundle.

## Tracks / scope

### Track 1: importing an image
- Each resolver turns an image import into its bytes through one checked load step: canonicalize the resolved path, check it is inside the allowed root, read at most 4 MB, return the bytes. The Node hook gets a resolve branch for local images and a synchronous `load` that returns ESM (base64 decoded to a `Uint8Array`); esbuild builds use a file-namespace `onLoad` returning `{ contents, loader: "binary" }`. A plain extension `loader` entry is not used: it checks nothing.
- The box figure compiler opts in at the figure route and `bbx figure run` only, with the box root as the allowed root, not for other authored views. The check runs after resolution, so relative and `@/` image imports are treated alike and code aliases are unchanged. Consumers of the React wrapper supply their own byte-emitting build.
- Types: `declare module "*.png" { const bytes: Uint8Array; export default bytes; }` in a shipped `images.d.ts`, copied by the declarations build (`beebox/tsconfig.declarations.canvas-loop.json`) and listed in `beebox/tsconfig.base.json` so existing boxes get it without a scaffold change; also in the virtual checker's roots, the packed checker's root (`beebox/src/core/figure-sketch-check.ts:20`), and the canvas-loop browser/React/dev-demo tsconfigs. Verified for relative and `@/` imports in linked and packed boxes. A missing file is reported by the resolver, not the types.
- Lint: allow `./<name>.png`, `.webp`, `.avif` (and in chunk 2 `.jpg`, `.jpeg`) imports.

### Track 2: loading and drawing
- `images` joins the checked optional exports, `coerceModule`, `toTeaModule`, the React wrapper and the figure factory.
- Preload: headless with `@napi-rs/canvas`; browser with a `Blob` from the bytes and `createImageBitmap` (options above), read back through an `OffscreenCanvas`.
- Failures by phase: a missing, oversized or out-of-root import fails the build naming the import path; an undecodable or over-limit image fails preload naming its declared name (bytes carry no path; never the payload); an unknown name fails in `draw` listing the declared names. All validation lives in preload, so every caller gets it. Browser bitmaps close in `finally`, on success and failure.
- `v.image(name): Picture`.

### Track 3: docs, example, proof
- `TEA.md` "Images": importing, declaring, drawing, sizing, the decode contract, the limits, and that editing only an image needs a figure reload.
- `src/examples/images-tea.ts` with a small generated CC0 PNG and an events file, registered in the playground.
- Proof: the release smoke fixture box draws a PNG in `bbx figure run`; the dev box figure draws it in the browser (screenshot).
- JPEG (chunk 2): an EXIF-rotated fixture in both runtimes; then the avatar-over-photo demo.

## Could this be simpler?

The simplest version is headless only, PNG only. It would let renders use images but not the live page, the playground or box figures, where the demos run. A string path resolved at run time would skip the resolver work but needs a file-serving rule in the box and a `fetch` under the box's content security policy; importing bytes makes each bundler carry the image as it already carries code. Asset-owned pixel versions cost one small recorder change and avoid a collision bug and a reupload-per-reappearance cost that the `v.pixels` path would have.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| An image import names a missing file | Planned | Build error naming the import | Clear |
| An image resolves outside the box root | Planned | Build error naming the import | Clear |
| Undecodable bytes | Planned | Preload error naming the image | Clear |
| Over the side, byte, or decoded limits | Planned | Error naming the image and the limit | Clear |
| `v.image` with an undeclared name, or old sprite-style arguments | Planned | `SketchUsageError` listing names / migration hint | Clear |
| A wrapper drops `images` (React, figure factory) | Planned | Unknown-name error at first `v.image` | Clear |
| Teardown during preload | Planned | Results dropped, bitmaps closed | Silent by design |
| Browser and headless decode differ | Planned (measured) | Documented figure | Documented |
| Only the image file changes in a box | No | Documented: reload the figure | Documented |

## NOT in scope

- Video, animated image frames, audio files.
- SVG, HEIC, GIF files.
- Loading images at run time, from the network, or from user input.
- Colour management (profiles are ignored).
- Image processing beyond what pictures already do.
