/**
 * Utilities for accepting images pasted/dropped into the chat composer.
 *
 * Images get downscaled client-side before being encoded as base64 so we
 * don't ship multi-megabyte phone photos through JSON. Photos re-encode via
 * `encodeCanvasBlob` — WebP when the browser can, else JPEG — both far smaller
 * than the source (AVIF is excluded: the Anthropic API rejects it — see
 * `canvas-encode.ts`). PNG sources are kept as **lossless PNG**: the browser
 * canvas only produces *lossy* WebP (no lossless flag exists), so converting a
 * screenshot / line-art PNG here would silently degrade it.
 * PNG→WebP belongs to the lossless, high-effort server-side intake step, not
 * this lossy client path (see issues/features/2026-06-18-avif-webp-for-stored-images.md).
 *
 * This is the transient chat-attachment path (already downscaled); archival
 * fidelity is the server's job.
 */

import { encodeCanvasBlob } from "./canvas-encode";
import { isHeifBlob } from "@shared/heif/sniff";
import { decodeHeifToBitmap, HeifDecoderUnavailableError, HeifUnreadableError } from "./heif/decode";

/** Max longest-side dimension after downscaling. */
const MAX_DIMENSION = 1920;

/** Quality for re-encoded photos. */
const PHOTO_QUALITY = 0.85;

/**
 * Something went wrong while decoding/re-encoding a pasted or dropped image.
 * The detail names the specific failed step (decode, reader, encode, etc.).
 */
class ImageProcessingError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "ImageProcessingError";
  }
}

// Fixed failure details, named so they're passed as identifiers — a bare string
// literal is disallowed as an Error constructor's first argument.
const IMG_ERR = {
  decode: "Failed to decode image",
  readerResult: "Unexpected reader result",
  fileReader: "FileReader failed",
  canvasContext: "Canvas 2D context unavailable",
  toBlob: "canvas.toBlob failed",
} as const;

/**
 * Decoded result ready to attach to a chat message.
 */
export interface ProcessedImage {
  mimeType: string;
  /** Raw base64 (no data: prefix). */
  dataBase64: string;
  /** Object URL for UI preview (caller should revoke when done). */
  objectUrl: string;
  /** Pixel dimensions after downscaling. */
  width: number;
  height: number;
  /** Byte length of the encoded bytes (for UI display). */
  byteLength: number;
}

/**
 * Decode `blob` to a drawable source with EXIF orientation already baked into
 * the pixels — the ingress-normalization half of the orientation contract
 * (`shared/image-orientation.ts`). `createImageBitmap(..., { imageOrientation:
 * "from-image" })` requests that explicitly rather than depending on the
 * `<img>`-element default (`image-orientation: from-image`), which not every
 * engine has always applied; the `<img>` path is the fallback for engines that
 * reject the options bag, and its default is also from-image. The subsequent
 * canvas re-encode then emits pixels-upright output with no orientation tag.
 */
async function decodeOriented(blob: Blob): Promise<DecodedSource> {
  try {
    return await decodeNative(blob);
  } catch (e) {
    // The browser could not read it. A HEIC off an iPhone is the usual case
    // outside Safari; libheif decodes that in a worker that loads only now.
    if (!(await isHeifBlob(blob))) throw e;
    const bitmap = await decodeHeifToBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  }
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
}

async function decodeNative(blob: Blob): Promise<DecodedSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height };
    } catch (_e) {
      // Engine rejected the options bag — fall back to the <img> decode below,
      // whose default image-orientation is also from-image. /* ignore: capability fallback */
    }
  }
  const img = await readImageElement(blob);
  return { source: img, width: img.naturalWidth, height: img.naturalHeight };
}

function readImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ImageProcessingError(IMG_ERR.decode));
    };
    img.src = url;
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new ImageProcessingError(IMG_ERR.readerResult));
        return;
      }
      // result is a data URL like "data:image/png;base64,AAAA...". Strip prefix.
      const comma = result.indexOf(",");
      resolve(comma !== -1 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () =>
      reject(reader.error ?? new ImageProcessingError(IMG_ERR.fileReader));
    reader.readAsDataURL(blob);
  });
}

/**
 * Downscale and re-encode an image blob for chat attachment.
 *
 * Skips resize when the source already fits within MAX_DIMENSION. Photos
 * re-encode to WebP when supported (else JPEG); PNG sources stay lossless
 * PNG, since the canvas can only produce lossy WebP.
 */
export async function processImageBlob(blob: Blob): Promise<ProcessedImage> {
  const decoded = await decodeOriented(blob);
  const srcW = decoded.width;
  const srcH = decoded.height;

  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
  const width = Math.round(srcW * scale);
  const height = Math.round(srcH * scale);

  const wasPng = blob.type === "image/png";

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageProcessingError(IMG_ERR.canvasContext);
  // decoded.source has orientation already baked into its pixels, and a canvas
  // re-encode never writes an EXIF tag — so the output is orientation-normalized.
  ctx.drawImage(decoded.source, 0, 0, width, height);
  // A full-size phone photo's bitmap is tens of megabytes; release it now
  // rather than at garbage collection.
  if ("close" in decoded.source) decoded.source.close();

  // PNG sources stay lossless PNG — canvas WebP is always lossy, so a pasted
  // screenshot/line-art would degrade. Photos take the WebP → JPEG cascade
  // (already lossy, so re-encoding is a clean win). The produced blob's type is
  // the format actually written, so label by it.
  const outBlob = wasPng
    ? await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"))
    : await encodeCanvasBlob(canvas, { quality: PHOTO_QUALITY, fallback: "image/jpeg" });
  if (!outBlob) throw new ImageProcessingError(IMG_ERR.toBlob);

  const mimeType = outBlob.type;
  const dataBase64 = await blobToBase64(outBlob);
  const objectUrl = URL.createObjectURL(outBlob);

  return {
    mimeType,
    dataBase64,
    objectUrl,
    width,
    height,
    byteLength: outBlob.size,
  };
}

/**
 * Decode a raw base64 payload (no `data:` prefix) back into a Blob, without a
 * network round-trip. Inverse of the {@link ProcessedImage.dataBase64} this
 * module produces — used to reconstruct the upload Blob after downscaling
 * (screenshot-request-handler) and to decode the clerk relay's captured PNG
 * (screenshot-relay). One decoder, both callers.
 */
export function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (c) => c.codePointAt(0) ?? 0);
  return new Blob([bytes], { type: mimeType });
}

/**
 * Extract EVERY file from a ClipboardEvent / DragEvent data transfer — not just
 * images. Returns an empty array if there are none.
 *
 * It deliberately does not filter by type: the composer routes a whole selection
 * to one destination (`components/chat/file-routing.ts`), so dropping a PDF next
 * to a photo must hand both over rather than quietly keeping the photo. Filtering
 * to images here is what used to make a dropped document vanish.
 */
export function extractTransferFiles(
  dt: DataTransfer | null | undefined
): File[] {
  if (!dt) return [];
  // Prefer the files array (covers drag-drop cleanly).
  if (dt.files.length > 0) return Array.from(dt.files);
  // Fall back to items (covers clipboard paste on Chrome). `kind === "file"`
  // skips the string entries a text paste carries.
  const out: File[] = [];
  for (const item of Array.from(dt.items)) {
    if (item.kind === "file") {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  return out;
}

/**
 * The image formats the composer takes, as the message below lists them. HEIC
 * and HEIF decode natively in Safari and through libheif elsewhere.
 */
const ACCEPTED_IMAGE_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/heic", "image/heif"]);

/** The same formats by extension, for a file whose `type` is empty. */
const ACCEPTED_IMAGE_EXTENSIONS: ReadonlySet<string> = new Set(["JPG", "JPEG", "PNG", "GIF", "WEBP", "HEIC", "HEIF"]);

/** A picked file that did not become an attachment, and what {@link processImageBlob} threw for it. */
export interface ImageFailure {
  file: File;
  error: unknown;
}

/**
 * What to tell someone whose picked file did not make it into the message.
 *
 * The encoder takes what the browser can decode, plus HEIF through libheif.
 * Before libheif, the usual casualty was a HEIC straight off an iPhone, and the
 * message then named neither the format nor the reason: the only place the word
 * "HEIC" appeared was a developer console line. A first-time user guessed their
 * way to the answer and said their mother would not have. So the message names
 * the format, and the ones that work.
 */
export function unsupportedImageMessage(failures: ImageFailure[]): string {
  const kinds = failures.map(({ file, error }) => ({ file, kind: failureKind(file, error) }));
  const ofKind = (kind: FailureKind) => kinds.filter((k) => k.kind === kind).map((k) => k.file);
  const unavailable = ofKind("reader-unavailable");
  const damaged = ofKind("damaged");
  const unsupported = ofKind("unsupported");
  const parts: string[] = [];
  if (unavailable.length > 0) {
    parts.push("HEIC files can't be added right now: the HEIC reader didn't load. Reload the page and try again.");
  }
  if (unsupported.length > 0) {
    const named = [...new Set(unsupported.map(formatLabel))].filter((f) => f !== "").toSorted();
    const subject = named.length > 0
      ? `${named.join(" and ")} files`
      : unsupported.length === 1 ? "That file" : "Those files";
    parts.push(`${subject} can't be added: this browser can't read that format. JPEG, PNG, GIF, WebP and HEIC work.`);
  }
  if (damaged.length > 0) {
    parts.push(damaged.length === 1
      ? "That image file can't be read; it may be damaged."
      : "Those image files can't be read; they may be damaged.");
  }
  return parts.join(" ");
}

type FailureKind = "reader-unavailable" | "damaged" | "unsupported";

/**
 * Why one file failed. The HEIF errors are decided by the bytes, so they
 * classify a HEIC whose `type` is empty (a paste) correctly. Otherwise a file
 * of a format the app accepts that still failed to decode is damaged:
 * blaming its format would contradict the list the message gives. With no
 * `type`, the extension names the format, as it does in the message.
 */
function failureKind(file: File, error: unknown): FailureKind {
  if (error instanceof HeifDecoderUnavailableError) return "reader-unavailable";
  if (error instanceof HeifUnreadableError) return "damaged";
  const listed = file.type === "" ? ACCEPTED_IMAGE_EXTENSIONS.has(formatLabel(file)) : ACCEPTED_IMAGE_TYPES.has(file.type);
  return listed ? "damaged" : "unsupported";
}

/** "HEIC" from `image/heic`; falls back to the extension, else "". */
function formatLabel(file: File): string {
  const subtype = file.type.startsWith("image/") ? file.type.slice("image/".length) : "";
  if (subtype !== "") return subtype.replace(/^x-/, "").toUpperCase();
  const dot = file.name.lastIndexOf(".");
  return dot === -1 ? "" : file.name.slice(dot + 1).toUpperCase();
}
