---
title: "Convert HEIC photos to WebP where they enter a box"
status: implemented
workstream: heic-intake-conversion
issues:
  - ../../../issues/closed/features/2026-11-22-convert-heic-on-intake.md
  - ../../../issues/closed/bugs/2026-11-16-capture-gallery-stores-heic-as-jpg.md
---
# Convert HEIC photos to WebP where they enter a box

A HEIC photo (HEVC-coded HEIF, the iPhone's default) is stored in the box as
HEIC today. sharp, the vision providers, the Claude API, and the agents cannot
read it. This plan converts a HEIC to WebP at each place that writes upload
bytes into the box, before the card that names the file is written. The EXIF
block goes into the WebP unchanged except for its orientation tag.

**Issues addressed:**
`issues/features/2026-11-22-convert-heic-on-intake.md` (the request) and
`issues/bugs/2026-11-16-capture-gallery-stores-heic-as-jpg.md` (resolved: the
capture writer names a photo by its bytes). The queue was searched for `heic`,
`heif`, `HEIC`, and `iPhone photo`. No other open item matched; the closed
`heic-upload` work is the chat-composer decoder this plan reuses.

## Design

No design section: a person sees no new surface. A HEIC photo they send
arrives as a `.webp` file with the same date, place and camera data. A
thumbnail that showed an error now shows the photo.

## Smallest fix and budget

The smallest fix converts in the one inbox pre-action the boxholder named. It
reaches only Gmail (see *Could this be simpler?*), so it is not the fix.

The chosen design has three tracks:

1. A shared decoder: move `sniff.ts` and `libheif.ts` from the frontend to
   `src/shared/heif/`. The frontend and backend import one copy.
2. A server converter, `src/lib/heic/`: decode with libheif-js, encode with
   sharp, write the EXIF, ICC and XMP blocks into the WebP container.
3. Five writer call sites use the converter before they name the file.

Estimate (additions plus deletions): source and tests about 750 lines (about
330 source, 420 tests); authored docs about 40 lines (the chat prompt line,
`mobile-contract.md`, schema comments); generated output: the
`pnpm-lock.yaml` entry for `libheif-js` in `beebox`, about 5 lines, plus three
binary fixtures. Not a BIG CHANGE.

Spread of each changed signature: no exported signature changes. The new
function `normalizeIncomingImage` has five callers, one per writer.
`decodeHeifPrimary` and `isHeifHeader` move; their importers are
`src/frontend/src/lib/image-paste.ts:19`,
`src/frontend/src/lib/heif/decoder/worker.ts`, and
`src/frontend/test/lib/heif.test.ts`.

## Stated preferences this plan trades against

- The boxholder (2026-11-22, issue *Decision*): "convert HEIC in the incoming
  processing that already cleans new material before triage, so one step
  covers every upload path, including paths not listed here." This plan keeps
  the goal and changes the place. The incoming processing (wakeup pre-actions
  and `bbx intake`) sees inbox cards only, and four of the five photo paths
  never write to the inbox. See *Could this be simpler?*. The cross-model
  review (codex gpt-6.2-sol, 2026-11-22) marked this a human decision; it is
  reported to the boxholder as a changed decision, and the implementation
  goes ahead because the boxholder's stated goal ("one step covers every
  upload path") is what the named place cannot meet.
- The handoff: "Prefer one decoder that works the same in dev, tests and
  prod." libheif-js (WebAssembly) is the only decoder. No ImageMagick and no
  `sips`.
- Engineering principle 8 (one way to do each thing): one decoder module, used
  by the browser and the server.
- Engineering principle 4 (resilient and never silent): a failed conversion
  keeps the original bytes under their real extension and logs a warning. An
  upload is never lost because conversion failed.
- Engineering principle 6 (right-sized defensiveness): no inbox pre-action
  safety net. It would need generic ref rewriting for every card type and has
  no caller that the writers do not already cover.
- `src/shared/image-orientation.ts:12-17`: "an image at rest inside a box is
  orientation-normalized … Every path that *transcodes* must bake the
  orientation into pixels and emit a value-1 / absent tag." The converter is a
  transcoder and follows that contract.

## What already exists

- **Browser HEIF decoder.** `src/frontend/src/lib/heif/decoder/libheif.ts`
  decodes the primary image to upright RGBA: "libheif applies the file's
  `irot`/`imir` transforms while decoding" (lines 7-10). It is "Kept free of
  DOM and worker APIs so a Node test can run it against real files" (line 4).
  `src/frontend/test/lib/heif.test.ts` runs it in Node. Reuse: move it to
  `src/shared/heif/` unchanged except for its `isRecord` import.
- **HEIF sniff.** `src/frontend/src/lib/heif/sniff.ts:18-30`, `isHeifHeader`
  with brands `heic heix heim heis hevc hevx hevm hevs mif1 msf1`. Reuse:
  move. It also matches AVIF files whose major brand is `mif1`; the server
  path adds a sharp check (below).
- **sharp reads a HEIC header.** Run 2026-11-22 against
  `test/fixtures/heif/red-blue.heic`: `sharp(...).metadata()` returned
  `{ format: 'heif', width: 96, height: 48, compression: 'hevc' }`. For a HEIC
  made by `sips` from a JPEG with EXIF it returned `exif` (382 bytes, starting
  `Exif\0\0MM`) and `xmp` (361 bytes). sharp cannot decode the pixels
  (issue, *Thumbnails*). Reuse: `metadata()` supplies `compression`, `exif`,
  `icc` and `xmp`.
- **Orientation contract and EXIF parser.** `src/shared/image-orientation.ts`
  has `parseExifOrientation` (private, lines 85-131), which walks a TIFF
  block's IFD0 for tag 0x0112. Reuse: split out an IFD0-orientation locator
  and add `withUprightExifOrientation(tiff)` beside it.
- **Asset list.** `src/lib/asset-extensions.ts:22-28` lists `webp` and
  `heic`; a `.webp` in an attach scope is annexed like a `.jpg`.
- **Claude API image types.** `src/services/claude-chat-content.ts:31-36`:
  `SUPPORTED_IMAGE_MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif",
  "image/webp"]`; the comment at line 28 says `image/avif` and `image/heic`
  are rejected.
- **The five writers** (mapped 2026-11-22; each line read):
  1. Chat composer: `src/webapp/routes/chat/uploads.ts:109-131` writes the
     multipart buffer to `_tmp/chat/<batch>/<safeName>` and returns
     `{ path, originalName, size, mimetype }` (lines 134-139). No card.
  2. Capture: `src/core/capture/prepare/write-cards.ts:130`
     `const ext = photo.filename.endsWith(".png") ? ".png" : ".jpg";` then
     `writeChildCard` writes the bytes and the image card
     (`filename.ref: attach/photo-NNN.<ext>`). Files: `writeFileCards`
     (line 158) keeps the client's name and writes a file card with
     `mime-type`.
  3. Quick capture: `src/core/quick-capture/source.ts:132-139` takes `ext`
     from the declared MIME type, `fs.copyFile`s `material` to
     `image.<ext>`, and writes an image card with `filename: image.<ext>`.
  4. Bulk upload: `src/core/bulk-upload/prepare.ts:224-233`
     `dedupeName(sanitizeFilename(file.originalName || file.filename))`, then
     `fs.copyFile`, then a `received` entry `{ name, size, mimetype }`.
  5. Gmail: `src/connectors/gmail/mime.ts:258-271` downloads each attachment
     into `{ filename, contentType, size, content }`;
     `src/connectors/gmail/threads.ts:106-114` turns these into the card's
     `attachments: [{ ref: attachments/<filename>, contentType, size }]` and
     lines 138-145 write the bytes.
- **Paths that cannot carry a HEIC** (checked, not changed): `bbx scan-import`
  refuses it (`src/core/upload-helpers.ts:18`, `SUPPORTED_IMAGE_EXTENSIONS`
  has no `.heic`; `src/core/scan/validate.ts:29-40` likewise). `bbx create
  --attachment` (`src/core/commands/create.ts:198`) copies a file an agent
  chose; the agent is the producer there. Card submissions
  (`src/core/cards/accept-submission.ts`) are declared only by
  `browser-task`. `POST /api/upload` has no client (searched `src/frontend`
  and `ios-app` for `/api/upload"`; no hit).

## Prior art (external)

- WebP container format (RIFF, `VP8X` flags, `ICCP`/`EXIF`/`XMP ` chunks and
  their order): https://developers.google.com/speed/webp/docs/riff_container
  — adopted (the chunk writer follows it; a spec, so no ACKNOWLEDGEMENTS
  entry).
- HEIF orientation: ISO/IEC 23008-12 says readers apply `irot`/`imir` and
  ignore the EXIF orientation tag; libheif does this by default
  (https://github.com/strukturag/libheif, `ignore_transformations`).
  Evaluated-only; the decoder already relies on it.
- sharp's prebuilt libvips has no HEVC decoder
  (https://sharp.pixelplumbing.com/install#prebuilt-binaries, "HEIC …
  requires a globally-installed libvips"). Evaluated-only; matches the run
  above.
- WebP's maximum dimension is 16383 px (RIFF container spec, `VP8X` canvas
  fields and VP8 frame header). Evaluated-only; the converter downsizes larger
  images.

## Ontology

- **HEIC** — a HEIF file whose primary image is HEVC-coded. Identified by its
  bytes: an `ftyp` HEIF brand (`isHeifHeader`) and sharp's
  `metadata().compression === "hevc"`. NOT an AVIF (`compression: "av1"`),
  which sharp reads and which is left alone. NOT identified by name or
  declared MIME type.
- **Conversion** — HEIC bytes in, WebP bytes out, with EXIF (orientation set
  to 1), ICC and XMP copied. New: `convertHeicToWebp` in
  `src/lib/heic/convert.ts`.
- **Incoming image** — `{ name, bytes }` that a writer is about to store.
  `normalizeIncomingImage` returns `{ name, bytes, mimeType, converted }`; the
  name's extension is `.webp` when converted. New, in
  `src/lib/heic/intake.ts`.
- Existing nouns used unchanged: image card `filename.ref`
  (`src/schemas/image/schema.tsx`), file card `mime-type`, upload-batch
  `received[].mimetype`, email-message `attachments[].contentType`.

No card field, tag or schema is added.

## Tracks / scope

### Track 1 — Move the HEIF decoder to `src/shared/heif/`

- **What:** `git mv` `sniff.ts` and `decoder/libheif.ts` to
  `src/shared/heif/`. The frontend imports them as `@shared/heif/...`; the
  worker keeps its browser shell.
- **Why:** the server needs the same decoder; a copy would drift (principle
  8).
- **Direction:** `libheif.ts` imports `isRecord` from `../is-record.js`
  instead of its local copy. `libheif-js` is added to `beebox/package.json`
  dependencies (the server loads it); it stays in the frontend package too.
- **Depends on:** the frontend resolves `@shared` (`image-paste.ts` imports
  `@shared/...` today, e.g. `src/frontend/src/lib/file-upload.ts:17`
  `import { isRecord } from "@shared/is-record";`). Node loads the
  WebAssembly without a URL: `heif.test.ts` comment "In Node the glue finds
  `libheif.wasm` beside itself; no URL is needed", and a run on 2026-11-22
  from `beebox/` decoded the fixture via `tsx`.
- **First chunk:** the move, the dependency, and the frontend test passing
  from its new import paths.

### Track 2 — Server converter `src/lib/heic/`

- **What:** `convertHeicToWebp(bytes: Uint8Array): Promise<Buffer>`, plus
  `isHeic(bytes): Promise<boolean>`.
- **Direction:**
  1. Classify (`classifyHeif`): no ISO-BMFF `ftyp` box → `other`; sharp
     reports `format: "heif"` with `compression: "hevc"` (whatever the major
     brand) → `heic-candidate`; sharp reports anything else (AVIF, MP4) →
     `other`; sharp cannot read the header → `heic-candidate` when the major
     or a compatible brand names HEVC HEIF, else `other`. An `avif` or
     `avis` brand anywhere in the `ftyp` box means `other` before sharp is
     asked (sharp reported `hevc` for an AVIF under major brand `mif1`).
  2. Conversion requires sharp's reading of the header: without it the EXIF
     could be dropped silently and the pixel ceiling could not be checked
     before the decode allocates. A candidate sharp cannot read takes the
     failure path (stored as `.heic`). Found by the cross-model diff review:
     a HEIC with major brand `hevx` or `miaf` decodes in libheif but sharp
     cannot read it.
  3. Pixel ceiling: when sharp reports a size over 100 megapixels, do not
     decode; take the failure path.
  4. Decode: load a fresh libheif module for each conversion (dynamic import
     of `libheif-js/libheif-wasm/libheif.js`), then `decodeHeifPrimary`, then
     drop the module. Emscripten memory grows and never shrinks; the browser
     worker is terminated after each file for the same reason
     (`src/frontend/src/lib/heif/decode.ts:62`, `worker.terminate()`). A
     dropped module's memory is garbage-collected. Conversions run one at a
     time through a module-level promise chain, so two uploads do not hold two
     decoded 48 MP images (about 190 MB each).
  5. Encode: `sharp(pixels, { raw: { width, height, channels: 4 } })`,
     `.resize` to fit 16383×16383 when larger, `.webp({ quality: 90 })`.
  6. Metadata: rebuild the RIFF container with a `VP8X` header and the
     `ICCP` (sharp's `icc`), image, `EXIF` (sharp's `exif` without its
     `Exif\0\0` prefix, orientation set to 1), and `XMP ` (sharp's `xmp`)
     chunks. Prototype run 2026-11-22: the output read back through sharp
     with `exif` 376 bytes and `xmp` 361 bytes, and `sips` showed the
     source's camera make and model.
  7. Verify before the writer stores it: sharp decodes the output's pixels
     (`raw().toBuffer()`), the format is `webp`, and the dimensions are the
     output dimensions (after any resize); the `EXIF` chunk is present when
     the source had EXIF. Otherwise throw.
- **Vocabulary lock-ins:** `convertHeicToWebp`, `classifyHeif`,
  `normalizeIncomingImage`, `HeicConversionError`.
- **Depends on:** sharp returns HEIC `exif`/`xmp` (run above). libheif
  applies `irot` (the existing rotated-fixture test, `heif.test.ts`, "The
  stored rotation is applied"). Event-loop cost: a 4032×3024 HEIC decoded in
  994 ms and encoded in 1547 ms (sharp's encode runs off the main thread;
  the decode runs on it), peak RSS 467 MB (run 2026-11-22, synthetic noise
  image, the worst case for size).
- **First chunk:** `convert.ts`, `webp-container.ts`, the orientation helper,
  and their tests on synthetic fixtures.

### Track 3 — Writers

`normalizeIncomingImage({ name, bytes })` in `src/lib/heic/intake.ts`: when
`classifyHeif(bytes)` is `heic-candidate`, convert and return the name with its extension replaced by
`.webp` and `mimeType: "image/webp"`. When conversion throws, log
`HEIC conversion failed for <name>: <reason>; stored as HEIC` and return the
bytes unchanged under a `.heic` name. Otherwise return the input unchanged.

1. **Chat composer** (`uploads.ts`): normalize before choosing `safeName`;
   the response's `path`, `size` and `mimetype` describe the stored file.
   The response shape does not change. Remove "a phone photo may be HEIC —
   convert it with `sips` or ImageMagick" from
   `src/core/chat/session/prompts.ts:98`.
2. **Capture** (`write-cards.ts`): photos are named by their bytes: HEIC →
   `.webp` after conversion; PNG, JPEG and WebP by their magic bytes; any
   other image keeps today's `.jpg` fallback. File-kind uploads that are HEIC
   are converted too, and their file card's `mime-type` is `image/webp`;
   `original-name` keeps the sender's name.
3. **Quick capture** (`source.ts`): read the `material` bytes, normalize, and
   write `image.webp` instead of copying. The declared MIME type no longer
   decides the extension for an image.
4. **Bulk upload** (`prepare.ts`): read the staged file's first 12 bytes; only
   a HEIF header reads the whole file and converts. `received[].name` is the
   `.webp` name (deduped after conversion) and `mimetype` is `image/webp`.
   Other files are copied as now (videos stay streamed). A re-run after a
   crash before the card was written can reach a different outcome than the
   first run (`a.heic` after a failed conversion, then `a.webp`); the
   directory-wide commit (`prepare.ts:116-131`) would stage both. After
   writing a converted or kept HEIC, the writer removes the other outcome's
   file of the same stem unless this run wrote that name for another upload.
   (Emptying the whole directory was considered and rejected: if the card
   was moved away after a commit, the directory could hold committed files.)
5. **Gmail** (`threads.ts` `writeMessage`): normalize each attachment at the
   start of `writeMessage`, which runs only for messages not yet written, so
   a re-fetched thread does not re-convert old attachments. Set `filename`,
   `contentType: "image/webp"` and `size` from the result before the card is
   rendered. Name uniqueness among the message's attachments is re-checked
   after the rename.

- **Depends on:** each writer chooses the stored name before it writes the
  card (lines quoted in *What already exists*), so no card is rewritten
  later. Annex: `.webp` is in `ASSET_EXTENSIONS`, so the file is annexed when
  it is committed, by the same rule as the `.jpg` it replaces. When that
  happens differs by path and does not change: bulk upload, Gmail and
  quick capture without words commit at once; capture (`tmp-capture/` is
  ignored until filing) and quick capture with words (`_content/incoming/`)
  commit when a chat files them; chat uploads in `_tmp/` are never
  committed.
- **First chunk:** the helper and the chat-composer writer, with its route
  test.

## Could this be simpler?

- **Pre-action in the inbox (the boxholder's named place).** Fails on four of
  five paths: capture writes to `<scope>/tmp-capture/`
  (`src/core/capture/prepare/core.ts:208`), quick capture to `_content/captures/`
  or `_content/incoming/` (`source.ts:37-40`), bulk upload to
  `<scope>/tmp-upload/` (`prepare.ts:321`), chat uploads to `_tmp/`. Nothing
  moves these into the inbox (searched `tmp-capture`, `tmp-upload`,
  `incoming` under `src/`; only writers, sweeps and gitignore rules). It fails
  Gmail too in two cases: wakeup runs pre-actions (step 1) before connectors
  (step 4, `src/cli/commands/wakeup/command.ts:172-208`), so a new thread
  gets its intake job before the next cycle converts it; and a reply on a
  filed thread is written beside the filed card, outside the inbox
  (`threads.ts:156-161`). It would also have to rewrite refs in any card
  type after the fact.
- **Convert at read time** (thumbnails, vision). Leaves HEIC in the box, which
  is what the boxholder asked to stop.
- **Copy the HEIC's EXIF with sharp's `withExif`.** That API takes string
  tag values per IFD and rebuilds the block; MakerNotes and rational GPS
  values would not round-trip byte for byte. Writing the original block into
  the WebP container is about 60 lines and keeps every tag.
- **Run the decode in a worker thread.** Keeps the event loop free during the
  ~1 s decode. The CLI is an esbuild bundle with code splitting
  (`src/scripts/build-cli/build/bundle.ts:44-60`); a worker needs its own
  entry point there and a separate loader for dev (`tsx`). Not now: see
  *Failure modes*.

## Subplans

None. The format choice and the keep-or-discard choice are decided under
*Open design questions*.

## Failure modes

> **Accepted risk:** the WebAssembly decode blocks the server's event loop:
> 1.0 s for a 12 MP photo and 3.8 s for 48 MP (measured 2026-11-22 on an
> M-series Mac, synthetic noise images). Chat streaming and other requests
> pause during a HEIC upload or a bulk batch of HEICs. One user per box
> server; conversions are serialized. If it is noticeable, move the decode
> into a worker thread. Whole conversions (decode, encode at libwebp effort
> 2, verify) took 3.1 s at 12 MP; at effort 4 a 48 MP encode alone took
> 17 s, which is why the effort is 2. RSS rose to about 650 MB during three
> back-to-back 48 MP conversions and fell back to about 310 MB; it did not
> keep growing.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A HEIC that libheif cannot decode (truncated, unsupported codec option) | planned: truncated fixture, at the writer | stored unchanged as `.heic`, warning logged | clear (log), photo still visible as a file |
| sharp cannot read a HEIF header (major brand `miaf`, `hevx`) | yes (`convert.test.ts`) | not converted; stored as `.heic` (brand check includes compatible brands) | clear (log) |
| Two bulk names differ only in case (`IMG.webp` from a HEIC, `img.webp`) | yes (`prepare.test.ts`) | dedupe compares case- and normalization-folded names | n/a |
| HEIC over 100 MP | planned (ceiling as a parameter) | not decoded, stored as `.heic`, warning | clear (log) |
| Bulk re-run after a crash, conversion outcome differs | yes (`prepare.annex.test.ts`) | the other outcome's file is removed | n/a |
| An AVIF with `mif1` major brand reaches `isHeic` | planned | `compression: "av1"` → not converted | n/a |
| HEIC larger than 16383 px on a side (panorama) | planned (unit, small synthetic via a stub limit) | resized to fit | silent by design (pixel count reduced) |
| HEIC with no EXIF | planned | WebP without `EXIF` chunk | n/a |
| HEIC with `irot` and EXIF orientation 8 | planned (rotated EXIF fixture) | pixels upright, orientation tag 1 | n/a |
| HEIC with ICC only as `nclx` (no `prof`) | none | no `ICCP` chunk; colours read as sRGB | silent; accepted (sharp exposes no nclx) |
| Converted name collides (`a.heic` and `a.webp` in one Gmail message, one chat batch, one bulk batch) | planned for Gmail and bulk | existing dedupe/`wx` loop runs on the new name | n/a |
| Memory: two conversions at once | none (serialization is one line) | promise chain | n/a |
| Server memory stays at the high-water mark of the largest decode | planned: RSS before/after a 48 MP conversion, measured once and written in the commit | fresh module per conversion | n/a |
| libheif-js missing or its `.wasm` not found in the installed engine | a conversion run from the built CLI bundle (`dist/`), once, before landing | dynamic import throws → treated as conversion failure, HEIC stored, warning | clear (log) |

## Agent-flow / user-flow edge cases

Walk 1 — iPhone photo pasted in the chat composer (web, Chrome):
1. The composer decodes the HEIC for the inline copy
   (`src/frontend/src/lib/image-paste.ts:80`) and uploads the original
   (`src/frontend/src/lib/file-upload.ts:88`).
2. `uploads.ts` normalizes: the file is written as `IMG_0001.webp`; the
   response `path` is `_tmp/chat/<batch>/IMG_0001.webp`, `mimetype`
   `image/webp`.
3. The composer lists `[image#1]: _tmp/chat/<batch>/IMG_0001.webp`; the agent
   reads a file it can open and hand to an API.
4. Way out: the batch directory is swept after a week
   (`src/core/housekeeping.ts`), as before.

Walk 2 — iOS bulk upload of 30 HEIC photos:
1. Each file streams into `_tmp/capture-staging/<id>/`.
2. `prepareBulkBatch` → `buildBatchSummary`: for each HEIC, read, convert,
   write `<uuid>.webp`; the card's `received` lists `.webp` names with
   `image/webp`.
3. The batch commit stages the attach dir; the annex holds the WebP bytes. No
   HEIC enters git.
4. Way out: the chat agent files the batch; the sweep warns after 7 days, as
   before. A crash mid-batch re-runs `buildBatchSummary` (card absent) and
   re-converts; same names.

Walk 3 — capture gallery photo from desktop Chrome (the open bug): staged
bytes are HEIC under `photo-NNN.jpg`; `writeImageCards` sniffs HEIC, converts,
and writes `photo-001.webp` with `filename.ref: attach/photo-001.webp`.

Walk 4 — Gmail attachment `IMG_1234.HEIC`: `parseGmailMessage` converts; the
card lists `attachments/IMG_1234.webp`, `contentType: image/webp`; the bytes
written are WebP.

Walk 5 — quick capture share of a HEIC from Photos: `image.webp`, image card
`filename: image.webp`, committed in `_content/captures/` (or left in
`_content/incoming/` for a chat to file).

- Wrong tag / wrong field — not applicable: no new tag or field.
- Stale ref — ADDRESSED: the card is written after the name is chosen; no
  ref is rewritten later.
- Two agents touching the same card — ADDRESSED: conversion happens inside
  the existing writer before the card exists (quick capture inside its
  existing `withCardLock`).
- Hand-edit drift — not applicable.
- Fabricated free-form value — not applicable.
- Validation error UX — not applicable: no new validation the agent sees.
- Partial migration / transition state — DEFERRED: existing HEIC files stay;
  see *NOT in scope*.
- Stored state that never clears — none stored.

## NOT in scope

- **Existing HEIC files in boxes.** Converting them means rewriting refs in
  arbitrary card types, chat transcripts that name `_tmp` paths, and email
  records. Not trivial, so no migration is proposed now.
- **Keeping the original HEIC.** See *Open design questions*.
- **Read-time fallbacks** (thumbnail route, Gemini scan path). Once intake
  converts, new material does not reach them as HEIC.
- **`bbx create --attachment`.** The agent chooses the file.
- **Card submissions** (`src/core/cards/accept-submission.ts`) are declared
  only by `browser-task`, whose files are browser screenshots. They do not
  receive phone photos today; adding one later means calling
  `normalizeIncomingImage` there. (`POST /api/upload` has no client in
  `src/frontend` or `ios-app`, but converting there cost one call, so it
  converts.)
- **Accepted after the diff review, near-nil reach:** a Gmail HEIC whose
  name is 255 bytes becomes a 256-byte `.webp` name the file system refuses
  after the message card is written (pre-existing card-first order); a
  re-run after a crash whose conversion outcome differs from the first run
  (only when a conversion fails for a transient reason such as memory) can
  leave the other outcome's file in a capture scope, or a deduped `-2` name
  in a bulk scope.
- **Accepted after round 2 of the diff review:** the pixel ceiling reads
  sharp's dimensions, which are after a HEIF clean-aperture crop; a crafted
  file with a small crop over a huge coded image would be decoded at full
  size. Phone photos do not crop that way, and the box's uploader is its
  owner.
- **HDR gain maps, depth maps, Live Photo pairing.** Dropped by conversion.

## Open design questions

Decided here, reviewed by the cross-model plan review:

- **WebP, not AVIF.** The Claude API accepts `image/webp` and rejects
  `image/avif` (`src/services/claude-chat-content.ts:28-36`), and agents hand
  box images to it. The WebP container lets the original EXIF block be copied
  byte for byte with a small chunk writer; AVIF would need ISOBMFF item and
  property editing. A 12 MP encode took 1.5 s.
- **Discard the original HEIC.** The writer stores only the WebP. The
  boxholder asked that "the rest of the box should only see the converted
  file". The common sources keep their own original (the phone's photo
  library, the Gmail message); a file uploaded from elsewhere may not, and
  then the box holds only the WebP at quality 90. The WebP is stored only
  after it decodes and carries the source's EXIF (Track 2, step 7). A failed
  conversion keeps the HEIC.

## Knowledge audits

No new agent-facing concept. The chat prompt loses its HEIC conversion
instruction; nothing replaces it.

## What will hold this after it ships

- Unit tests (`test/lib/heic/convert.test.ts`) on synthetic fixtures in
  `test/fixtures/heif/`: a HEIC with EXIF (date, GPS, camera), the same with
  `irot` 90° and EXIF orientation 8; the truncated HEIC is a slice of the
  first, made in the test. The converted
  output is checked for: its EXIF block equal to the source's except the
  orientation value, which reads 1 (read from the WebP's `EXIF` chunk; the
  existing `readJpegOrientation` returns 1 for any non-JPEG and cannot check
  this); the date and GPS values read from that block; and the red and blue
  halves in their rotated places. `imir` (mirroring) has no fixture: no tool
  here writes one, and libheif applies it on the same path as `irot`.
  The fixtures are made once on macOS (`sips -s format heic` from a
  sharp-written JPEG with EXIF; the rotated one by patching the `irot` byte
  and the EXIF orientation value) and committed; the test file's header
  records how.
- Writer tests extend each writer's existing test file:
  `test/webapp/routes/chat/uploads.test.ts`, `test/core/capture/prepare.test.ts`,
  `test/webapp/routes/quick-capture.test.ts`,
  `test/core/bulk-upload/prepare.annex.test.ts` (a real git-annex
  repository, so it proves the WebP is annexed), and
  `test/connectors/gmail/mime.test.ts`.
- No new test tier.

## Implementation order

1. Track 1: move decoder, add dependency, frontend tests green.
2. Track 2: converter + container writer + orientation helper + fixtures +
   unit tests.
3. Track 3: helper, then writers in order chat → capture → quick capture →
   bulk → Gmail, each with its test; prompt line; `mobile-contract.md` note
   that a HEIC chat upload or bulk item is stored as WebP.
4. Before fixing paths: `pnpm layout-check` with the new `src/shared/heif/`
   and `src/lib/heic/` files.

## Rollout shape

No data-shape change and no migration. Ships as one merge; the new code runs
on the next upload. Done when the converter tests and the five writer tests
pass, `pnpm typecheck`, `pnpm layout-check` and lint pass, a conversion runs
from the built CLI bundle, and an upload of a synthetic HEIC to the dev
server's chat upload route returns a `.webp` path whose bytes are WebP.
