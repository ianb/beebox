/**
 * The one call every upload writer makes before it names and stores image
 * bytes: a HEIC becomes a WebP, so the box never holds a photo most tools
 * cannot read. The bytes decide, never the name or a declared MIME type.
 * Writers: chat uploads, capture, quick capture, Gmail.
 * plan:heic-intake-conversion
 */

import * as path from "node:path";
import { errorMessage } from "../../shared/error-guards.js";
import { classifyHeif, convertHeicToWebp } from "./convert.js";

/**
 * What a writer stores. `webp`: converted. `heic`: a HEIC that could not be
 * converted, stored as it came under a `.heic` name. `unchanged`: not a HEIC.
 */
export type IncomingImageOutcome = "webp" | "heic" | "unchanged";

export interface IncomingImage {
  name: string;
  bytes: Buffer;
  outcome: IncomingImageOutcome;
  /** The stored type when the outcome changed it; undefined for `unchanged`. */
  mimeType?: "image/webp" | "image/heic";
}

/** `name` with its extension replaced by `ext` (`.webp`), or `ext` appended. */
function withExtension(name: string, ext: string): string {
  const current = path.extname(name);
  return `${current === "" ? name : name.slice(0, -current.length)}${ext}`;
}

/** Convert `bytes` when they are a HEIC; otherwise return them unchanged. */
export async function normalizeIncomingImage({ name, bytes }: { name: string; bytes: Buffer }): Promise<IncomingImage> {
  if (await classifyHeif(bytes) === "other") return { name, bytes, outcome: "unchanged" };
  try {
    const converted = await convertHeicToWebp(bytes);
    return { name: withExtension(name, ".webp"), bytes: converted.bytes, outcome: "webp", mimeType: "image/webp" };
  } catch (error) {
    const kept = withExtension(name, ".heic");
    console.warn(`HEIC conversion failed for ${name}; stored as ${kept}: ${errorMessage(error)}`);
    return { name: kept, bytes, outcome: "heic", mimeType: "image/heic" };
  }
}
