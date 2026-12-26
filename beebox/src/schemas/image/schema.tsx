/**
 * Image card schema — photos from capture sessions.
 *
 * Created by the capture preparation worker (or `bbx scan-import` for
 * standalone photo/PDF batches). A capture-session image starts with no
 * analysis; the chat agent working the parent capture card fills in
 * description/OCR/rotation/document metadata itself (via subagents reading
 * the image file) as part of annotating that capture. `bbx scan-import` runs
 * its own vision analysis at import time instead, so its image cards can
 * arrive with a `description` already.
 *
 * Layout: `photo-001.image.card` next to `photo-001.attach/photo-001.jpg`.
 * `filename.ref:` points into the attach scope via the `attach/` virtual
 * prefix.
 */

import { stringify as stringifyYaml } from "../../lib/yaml-package.js";
import { z } from "zod";
import { cardSchema, type InferCardFields, type SummaryAttrs } from "../../exports/cards.js";
import { truncateTitle } from "../../core/file-summary.js";
import { titleFromFilename } from "../../shared/card-name.js";
import { mediaVia } from "../../cards/media-via.js";

/** How an image came into the box: `filename.via.channel`. */
const ImageChannelSchema = z.enum([
  "camera-user",
  "camera-environment",
  "gallery",
  "import",
  "screenshot",
  "chat",
  "download",
  "scan",
  "generated",
]);
export type ImageChannel = z.infer<typeof ImageChannelSchema>;

const ImageViaSchema = mediaVia(ImageChannelSchema);
export type ImageVia = z.infer<typeof ImageViaSchema>;

const ImageRotationSchema = z.enum(["0", "90", "180", "270"]);
export type ImageRotation = z.infer<typeof ImageRotationSchema>;

const FilenameEntry = z.object({
  ref: z.string(),
  via: ImageViaSchema,
});

const TextBlock = z.object({
  // The surface the text is on: "whiteboard", "photo", "back".
  surface: z.string().optional(),
  content: z.string(),
});

const ExifMeta = z.object({
  date: z.string().datetime({ offset: true }).optional(),
  camera: z.string().optional(),
  gps: z.string().optional(),
  width: z.string().optional(),
  height: z.string().optional(),
});

const SubjectBbox = z.object({
  y1: z.string(),
  x1: z.string(),
  y2: z.string(),
  x2: z.string(),
});

/**
 * A date as printed on the photographed document, kept verbatim: evidence
 * for a later normalized date entry (`beebox/cards` `DateEntrySchema`), not
 * one itself.
 */
const DocumentDate = z.object({
  label: z.string(),
  value: z.string(),
});

/**
 * What an image row carries beyond its title: enough for the list component
 * to draw a thumbnail.
 */
interface ImageAttrs {
  "has-text"?: boolean;
  rotation?: ImageRotation;
  filename?: string;
}

const DocumentMeta = z.object({
  kind: z.string().optional(),
  from: z.string().optional(),
  dates: z.array(DocumentDate).optional(),
});

export const ImageSchema = cardSchema("image", {
  brief: "A photo",
  description: "A photo (typically from a capture session) — the image file lives in the attach scope; analysis fills description/OCR/EXIF",
  category: "synced",
  fields: {
    "has-text": z.boolean().optional(),
    rotation: ImageRotationSchema.optional(),
    filename: FilenameEntry,
    description: z.string().optional(),
    creation: z.string().optional(),
    text: z.array(TextBlock).optional(),
    exif: ExifMeta.optional(),
    "subject-bbox": SubjectBbox.optional(),
    document: DocumentMeta.optional(),
    /** An agent judged the image not useful; the capture timeline skips it. */
    unusable: z.boolean().optional(),
  },
  instructions: `# Image Cards

An image card represents a photo, typically from a capture session.
The image file itself lives in the card's attach scope, pointed to by
\`filename.ref:\` (attach scope: see ABOUT_CARDS). An image card has no
body: everything goes in frontmatter (notes in \`creation:\` or
\`via.note\`).

Frontmatter fields:
- \`filename:\` — \`{ref, via}\` for the attached image file.
  \`via\` says how the image came into the box:
  - \`channel\` — \`camera-user\`, \`camera-environment\`, \`gallery\`, \`import\`,
    \`screenshot\`, \`chat\` (pasted or attached in a chat), \`download\`,
    \`scan\`, or \`generated\`.
  - \`at\` — the acquisition timestamp supplied by the
    capture/upload/import flow (for example, camera shutter time,
    gallery selection time, or import-session start). It is not
    derived from EXIF.
  - \`original\` (optional) — the date of the original, when it is
    known and differs from \`at\`: a scanned 1970s photo gets
    \`original: "1974"\` (\`YYYY\`, \`YYYY-MM\`, or \`YYYY-MM-DD\`).
  - \`note\` (optional) — how or why it was acquired, in prose.
- \`description:\` — one sentence describing what the image *looks
  like* (filled during analysis) — the visual field, used as alt text.
- \`contains:\` — one sentence stating what someone could *learn* from
  this image — the retrieval field (also filled during analysis; when
  absent, search falls back to \`description\`). Carry the fact when
  it's concise ("Boiler serial number K-44210"), don't point at it.
- \`creation:\` — optional free-text notes on how the image came to
  be. Only include when there's something worth recording. For
  AI-generated images (\`filename.via.channel: generated\`), use \`model: {modelId}\\nprompt: {prompt text}\`.
- \`text:\` — array of \`{surface?, content}\` entries with transcribed
  text content from the image, if any. \`surface\` describes what the
  text is on ("whiteboard", "business card", "printed page",
  "screen").
- \`exif:\` — EXIF metadata extracted from the image file. Put the
  camera's original photographic timestamp in \`exif.date\` when
  available; it may differ from \`filename.via.at\`.
- \`subject-bbox:\` — bounding box of the main subject on a 0-1000
  scale (\`{y1, x1, y2, x2}\`). Present when the subject doesn't fill
  the entire frame.
- \`document:\` — present when the image is a photograph of a document
  (bill, letter, form, receipt, statement, …). \`kind\` is a short
  free-text category ("utility bill", "lab results"), \`from\` is the
  issuer/sender, \`dates\` is an array of \`{label, value}\` entries.
  Date values are kept as they appear in the document (evidence, not
  ISO dates); a card that records a normalized date uses a date entry.
- \`has-text\` — true if the image contains readable text, false
  otherwise. Always true when a \`document:\` field is present.
- \`rotation\` — degrees clockwise the image needs to be rotated to
  appear upright: \`"0"\`, \`"90"\`, \`"180"\`, or \`"270"\`.
- \`unusable: true\` — set when the image is not useful (accidental
  capture, too blurry). The capture's timeline leaves it out.

For an image that arrived as part of a capture, analysis is your
job: OCR any text and write a description via a subagent that reads
the actual image file (don't infer content from the transcript
alone), then fill in the fields above.
For an image dropped by \`bbx scan-import\`, analysis already ran
(a vision pass) at import time — treat those fields as authoritative unless
something looks wrong. An image with no \`description:\` has not
been analyzed yet.`,
  // What the image LOOKS like is its title; the attached file travels as
  // attrs so the list component can draw a thumbnail.
  summarize: (card, base) => {
    const ref = card.filename.ref;
    let title = "";
    if (card.description !== undefined && card.description.trim() !== "") {
      title = card.description.trim();
    } else if (ref !== "") {
      title = titleFromFilename(ref);
    }
    const attrs: ImageAttrs = {};
    if (card["has-text"] !== undefined) attrs["has-text"] = card["has-text"];
    if (card.rotation !== undefined) attrs.rotation = card.rotation;
    if (ref !== "") attrs.filename = ref;
    return {
      ...base,
      title: title === "" ? base.title : truncateTitle(title, 80),
      attrs,
    };
  },
});

export type ImageFields = InferCardFields<typeof ImageSchema>;

/** What `ImageSchema.summarize` hands a list component (see {@link SummaryAttrs}). */
export type ImageSummaryAttrs = SummaryAttrs<typeof ImageSchema>;

/**
 * Build the file content for a new image card. Used when first storing a
 * captured photo — analysis fields are filled in later by the chat agent
 * annotating the parent capture card.
 */
export function createImageTemplate(options: {
  via: ImageVia;
  filename: string;
}): string {
  const fields = {
    filename: {
      ref: `attach/${options.filename}`,
      via: options.via,
    },
  };
  return `---\n${stringifyYaml(fields)}---\n`;
}
