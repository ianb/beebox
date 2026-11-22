/**
 * Gmail MIME parsing — turns raw Gmail API message payloads into our flat
 * `FetchedMessage` shape: header extraction, base64url decoding, MIME-tree
 * walking, text-body extraction (text/plain preferred, html fallback), and
 * attachment-ref collection with safe filenames.
 */

import * as path from "node:path";
import { NotFoundError } from "../../lib/errors.js";
import { ASSET_EXTENSIONS } from "../../lib/asset-extensions.js";
import { mimetypeToExtension } from "../../lib/mimetype.js";
import { normalizeIncomingImage } from "../../lib/heic/intake.js";
import type {
  GoogleGmailService,
  GmailMessage,
  GmailPayload,
} from "../../services/google-gmail/core.js";

export interface FetchedMessage {
  messageId: string;
  threadId: string;
  from: string;
  to: string;
  cc: string | undefined;
  /** Gmail's `internalDate`: when the message arrived in the mailbox. */
  received: string;
  subject: string;
  textBody: string;
  labels: string[];
  attachments: Array<{
    filename: string;
    contentType: string;
    size: number;
    content: Buffer;
  }>;
}

/**
 * Generate a safe directory name from a subject and thread ID.
 */
export function safeDirectoryName(subject: string, threadId: string): string {
  const safePart = subject
    .replace(/^(re|fwd|fw):\s*/gi, "")
    .replace(/[^\d\sA-Za-z-]/g, "")
    .replace(/\s+/g, "_")
    .slice(0, 40);
  const shortId = threadId.slice(-8);
  return `thread-${safePart}-${shortId}`;
}

/**
 * Text attachment types kept under their own name. They are not assets: text
 * stays in git (plan:attach-guard-bin-text).
 */
export const GMAIL_TEXT_EXTENSIONS: readonly string[] = [
  "txt", "csv", "rtf", "svg", "html", "htm", "xml", "json", "ics", "eml", "vcf",
];

/**
 * Asset types a mail attachment may not claim by name: `frozen` is a beebox
 * page snapshot, and `bin` is the generic suffix this module assigns, so a
 * sender's `photo.bin` sent as `image/heic` becomes `photo.heic`.
 */
const NOT_CLAIMABLE = new Set(["frozen", "bin"]);

/**
 * Extensions an attachment keeps from its own filename. Derived from the asset
 * list, so every binary type the box annexes is accepted here and the two
 * lists cannot drift (a HEIC photo once landed as `.bin` because they had).
 */
export const GMAIL_ALLOWED_EXTENSIONS: ReadonlySet<string> = new Set(
  [...ASSET_EXTENSIONS.filter((ext) => !NOT_CLAIMABLE.has(ext)), ...GMAIL_TEXT_EXTENSIONS].map((ext) => `.${ext}`),
);

/**
 * Produce a safe attachment filename with an allowed extension: the sender's
 * extension when allowed, else the content type's (`lib/mimetype.ts`), else
 * `.bin`.
 */
export function safeAttachmentFilename(
  opts: { originalFilename: string | undefined; contentType: string; partId: string | undefined },
): string {
  const { contentType, partId } = opts;
  // The sender chooses the name, and the caller joins it onto the attachment
  // directory: keep only its last path segment, so `../../x.pdf` cannot write
  // outside the attach scope.
  const segment = path.posix.basename((opts.originalFilename ?? "").replaceAll("\\", "/"));
  const originalFilename = segment === "." || segment === ".." ? "" : segment;
  const typed = mimetypeToExtension(contentType.toLowerCase());
  const fromType = GMAIL_ALLOWED_EXTENSIONS.has(typed) ? typed : ".bin";
  if (originalFilename) {
    const ext = path.extname(originalFilename);
    if (GMAIL_ALLOWED_EXTENSIONS.has(ext.toLowerCase())) {
      return originalFilename;
    }
    return `${path.basename(originalFilename, ext)}${fromType}`;
  }

  const base = partId ? `attachment-${partId.replace(/[^\w-]/g, "")}` : "attachment";
  return `${base}${fromType}`;
}

export function makeSnippet(text: string, maxLen?: number): string {
  maxLen = maxLen ?? 100;
  return text
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function getHeader(payload: GmailPayload | undefined, name: string): string | undefined {
  if (!payload || !payload.headers) return undefined;
  const lower = name.toLowerCase();
  const found = payload.headers.find((h) => h.name.toLowerCase() === lower);
  return found ? found.value : undefined;
}

function decodeBase64Url(data: string): Buffer {
  // Gmail uses URL-safe base64 (- → +, _ → /, no padding)
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64");
}

/**
 * Walk a payload tree and collect all parts.
 */
function flattenParts(payload: GmailPayload): GmailPayload[] {
  const result: GmailPayload[] = [payload];
  if (payload.parts) {
    for (const child of payload.parts) {
      result.push(...flattenParts(child));
    }
  }
  return result;
}

/**
 * Strip HTML to plain text — minimal fallback when no text/plain part exists.
 */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\S\s]*?<\/style>/gi, "")
    .replace(/<script[\S\s]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractTextBody(payload: GmailPayload | undefined): string {
  if (!payload) return "";
  const parts = flattenParts(payload);

  // Prefer text/plain
  for (const p of parts) {
    if (p.mimeType === "text/plain" && p.body && p.body.data && !p.filename) {
      return decodeBase64Url(p.body.data).toString("utf-8");
    }
  }

  // Fall back to text/html
  for (const p of parts) {
    if (p.mimeType === "text/html" && p.body && p.body.data && !p.filename) {
      return htmlToText(decodeBase64Url(p.body.data).toString("utf-8"));
    }
  }

  return "";
}

interface AttachmentRef {
  filename: string;
  contentType: string;
  size: number;
  attachmentId: string;
  partId: string | undefined;
}

/**
 * `name`, or `name` with `-2`, `-3`… before its extension when the message
 * already has an attachment by that name. Compared ignoring case and Unicode
 * normalization form, as APFS does: `café` composed and decomposed name one file.
 * Every attachment is written into one directory, so a repeat would overwrite
 * the earlier file.
 */
function uniqueFilename(name: string, used: Set<string>): string {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  const key = (candidate: string): string => candidate.normalize("NFC").toLowerCase();
  let candidate = name;
  for (let n = 2; used.has(key(candidate)); n++) candidate = `${stem}-${String(n)}${ext}`;
  used.add(key(candidate));
  return candidate;
}

/**
 * The message's attachments as the box stores them: a HEIC photo is converted
 * to WebP (plan:heic-intake-conversion), renamed, and kept unique among the
 * message's other names. Called only for a message about to be written, so a
 * re-fetched thread does not convert old attachments again.
 */
export async function normalizeAttachmentImages(attachments: FetchedMessage["attachments"]): Promise<FetchedMessage["attachments"]> {
  const used = new Set<string>();
  for (const attachment of attachments) uniqueFilename(attachment.filename, used);
  const stored: FetchedMessage["attachments"] = [];
  for (const attachment of attachments) {
    const image = await normalizeIncomingImage({ name: attachment.filename, bytes: attachment.content });
    stored.push(image.mimeType === undefined
      ? attachment
      : { filename: uniqueFilename(image.name, used), contentType: image.mimeType, size: image.bytes.length, content: image.bytes });
  }
  return stored;
}

export function extractAttachmentRefs(payload: GmailPayload | undefined): AttachmentRef[] {
  if (!payload) return [];
  const parts = flattenParts(payload);
  const refs: AttachmentRef[] = [];
  const used = new Set<string>();
  for (const p of parts) {
    const hasFile = !!p.filename || !!(p.body && p.body.attachmentId);
    if (!hasFile) continue;
    if (!p.body || !p.body.attachmentId) continue;
    refs.push({
      filename: uniqueFilename(
        safeAttachmentFilename({
          originalFilename: p.filename || undefined,
          contentType: p.mimeType || "application/octet-stream",
          partId: p.partId,
        }),
        used,
      ),
      contentType: p.mimeType || "application/octet-stream",
      size: p.body.size ?? 0,
      attachmentId: p.body.attachmentId,
      partId: p.partId,
    });
  }
  return refs;
}

function isoDateFromInternal(internalDate: string | undefined): string {
  if (!internalDate) return new Date().toISOString();
  const ms = parseInt(internalDate, 10);
  if (Number.isNaN(ms)) return new Date().toISOString();
  return new Date(ms).toISOString();
}

/**
 * Parse a Gmail API message into our flat FetchedMessage shape, downloading
 * attachment bytes via separate API calls. Null when an attachment is not
 * found: the message was deleted after its thread was fetched, and the
 * thread's other messages still sync.
 */
export async function parseGmailMessage(
  raw: GmailMessage,
  { service, labelMap }: { service: GoogleGmailService; labelMap: Map<string, string> },
): Promise<FetchedMessage | null> {
  const messageIdHeader = getHeader(raw.payload, "Message-ID") || raw.id;
  const from = getHeader(raw.payload, "From") || "unknown";
  const to = getHeader(raw.payload, "To") || "";
  const cc = getHeader(raw.payload, "Cc");
  const subject = getHeader(raw.payload, "Subject") || "(no subject)";
  const received = isoDateFromInternal(raw.internalDate);
  const textBody = extractTextBody(raw.payload);

  const labels = (raw.labelIds || []).map((id) => labelMap.get(id) || id);

  const attachmentRefs = extractAttachmentRefs(raw.payload);
  const attachments: FetchedMessage["attachments"] = [];
  for (const ref of attachmentRefs) {
    let att;
    try {
      att = await service.getAttachment(raw.id, ref.attachmentId);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
      console.warn(`Gmail: skipped message ${raw.id}; ${error.message}`);
      return null;
    }
    attachments.push({
      filename: ref.filename,
      contentType: ref.contentType,
      size: ref.size > 0 ? ref.size : att.size,
      content: decodeBase64Url(att.data),
    });
  }

  return {
    messageId: messageIdHeader,
    threadId: raw.threadId,
    from,
    to,
    cc: cc || undefined,
    received,
    subject,
    textBody,
    labels,
    attachments,
  };
}

/** Return the RFC Message-ID header without substituting Gmail's API id. */
export function rfc822MessageIdFor(raw: GmailMessage): string | undefined {
  return getHeader(raw.payload, "Message-ID");
}

export interface GmailMessageSummary {
  messageId: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
  labels: string[];
}

/** Build bounded triage metadata without downloading bodies or attachments. */
export function summarizeGmailMessage(
  raw: GmailMessage,
  labelMap: Map<string, string>,
): GmailMessageSummary {
  return {
    messageId: raw.id,
    threadId: raw.threadId,
    from: getHeader(raw.payload, "From") || "unknown",
    subject: getHeader(raw.payload, "Subject") || "(no subject)",
    date: isoDateFromInternal(raw.internalDate),
    snippet: raw.snippet ?? "",
    labels: (raw.labelIds ?? []).map((id) => labelMap.get(id) ?? id),
  };
}
