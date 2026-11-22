---
title: "Convert HEIC images to AVIF or WebP when they enter a box"
workstream: unattached
area: beebox
labels: [images, upload, capture, gmail]
filed-by: agent
discovered-by: boxholder
discovered-in: main-checkout triage of a production attach-guard block, 2026-11-22
---

The boxholder's direction (2026-11-22): many tools cannot read HEIC, so a HEIC image should be converted to AVIF or WebP when it arrives, and the rest of the box should only see the converted file.

Today each intake path handles HEIC separately, and most of them store the HEIC bytes unchanged:

- **Chat composer.** The browser decodes HEIC with libheif (`beebox/src/frontend/src/lib/heif/`) to make the reduced inline copy. The original is stored as HEIC. The chat prompt tells the agent to convert it with `sips` or ImageMagick (`beebox/src/core/chat/session/prompts.ts`).
- **Capture gallery picker.** Stores HEIC bytes under a `.jpg` name: [The capture gallery picker stores a HEIC photo under a .jpg name](../bugs/2026-11-16-capture-gallery-stores-heic-as-jpg.md).
- **iOS bulk upload and quick capture.** Both send `image/heic` (`ios-app/BeeBox/Services/BulkPhotoStaging.swift`, `beebox/src/shared/quick-capture.ts`).
- **Gmail attachments.** Since `f5ba1d096` a HEIC attachment is saved as `.heic` instead of `.bin`. It is not converted.
- **Scan analysis.** The Gemini path sends HEIC bytes through unchanged (`readGeminiScanImage` in `beebox/src/core/describe-images/gemini.ts`). The other vision providers go through sharp.
- **Thumbnails.** sharp's prebuilt libvips decodes HEIF only for AVIF, not HEVC, so `/api/images` returns 415 for a HEIC.

## Constraints

- sharp cannot do the decode. Two available decoders: production's ImageMagick reads HEIC (libheif 1.17.6, checked 2026-11-16), and `libheif-js` is already a frontend dependency and runs in Node as WebAssembly. A local dev Mac may not have ImageMagick; it has `sips`.
- Keep EXIF: the photo's date and location are card data. A canvas re-encode in the browser drops them; a server-side conversion can keep them.
- Orientation must be applied or kept, as the frontend decoder does now (`irot`/`imir`).

## Open questions

- Keep the original HEIC as well (annexed), or discard it after a verified conversion?
- AVIF or WebP. AVIF is smaller and keeps more detail; WebP encodes faster and more tools read it.
- One shared server-side conversion step for every intake path, or conversion at each path?
- Existing HEIC files in boxes: migrate them, or convert only new arrivals?
