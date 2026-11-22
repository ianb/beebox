// # Gmail attachment filenames
//
// `safeAttachmentFilename` keeps a sender's filename when its extension is
// allowed, else takes the extension of the part's content type, else `.bin`.
// The allowed set is derived from `ASSET_EXTENSIONS` plus a short text list, so
// a type the box annexes cannot be renamed `.bin` by a separate Gmail list (a
// HEIC photo once was). See `src/connectors/gmail/mime.ts` and
// plan:attach-guard-bin-text.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { GMAIL_ALLOWED_EXTENSIONS, GMAIL_TEXT_EXTENSIONS, extractAttachmentRefs, normalizeAttachmentImages, safeAttachmentFilename } from "../../../src/connectors/gmail/mime.js";
import { readFile } from "node:fs/promises";
import { ASSET_EXTENSIONS } from "../../../src/lib/asset-extensions.js";
import { MIMETYPE_EXTENSIONS, mimetypeToExtension } from "../../../src/lib/mimetype.js";

// An iPhone photo keeps its name and case; annex matches extensions in any case:
void test("An iPhone photo keeps its name and case", async (t) => {
  t.check(safeAttachmentFilename({ originalFilename: "IMG_0042.HEIC", contentType: "image/heic", partId: "2" }), "IMG_0042.HEIC");
  t.check(safeAttachmentFilename({ originalFilename: "IMG_0042.heif", contentType: "image/heif", partId: "2" }), "IMG_0042.heif");
});

// With no filename, the content type names the extension:
void test("With no filename, the content type names the extension", async (t) => {
  t.check(safeAttachmentFilename({ originalFilename: undefined, contentType: "image/heic", partId: "1.2" }), "attachment-12.heic");
  t.check(safeAttachmentFilename({ originalFilename: undefined, contentType: "IMAGE/HEIC", partId: undefined }), "attachment.heic");
  t.check(safeAttachmentFilename({ originalFilename: undefined, contentType: "application/x-unknown", partId: "3" }), "attachment-3.bin");
});

// A filename whose extension is not allowed keeps its stem and takes the content
// type's extension. `.bin` and `.frozen` are never kept from a sender: `.bin` is
// the generic suffix this module assigns, and `.frozen` is beebox's page snapshot:
void test("A filename whose extension is not allowed keeps its stem", async (t) => {
  t.check(safeAttachmentFilename({ originalFilename: "photo.bin", contentType: "image/heic", partId: "2" }), "photo.heic");
  t.check(safeAttachmentFilename({ originalFilename: "page.frozen", contentType: "text/html", partId: "2" }), "page.html");
  t.check(safeAttachmentFilename({ originalFilename: "setup.exe", contentType: "application/octet-stream", partId: "2" }), "setup.bin");
  t.check(safeAttachmentFilename({ originalFilename: "data.bin", contentType: "application/octet-stream", partId: "2" }), "data.bin");
});

// Every binary type the Gmail connector can write is annexed, and everything else
// it can write is text, which the commit guard leaves in git. So no attachment
// name it chooses can block a commit by extension alone:
void test("Every binary type the Gmail connector can write is annexed", async (t) => {
  const assets = new Set(ASSET_EXTENSIONS.map((ext) => `.${ext}`));
  const text = new Set(GMAIL_TEXT_EXTENSIONS.map((ext) => `.${ext}`));
  t.check([...GMAIL_ALLOWED_EXTENSIONS].filter((ext) => !assets.has(ext) && !text.has(ext)), []);
  t.check([...assets].filter((ext) => !GMAIL_ALLOWED_EXTENSIONS.has(ext)), [".frozen", ".bin"]);
  t.check(GMAIL_TEXT_EXTENSIONS.filter((ext) => assets.has(`.${ext}`)), []);

  // Every extension the shared MIME map produces is one Gmail accepts, so a
  // content type it knows never falls back to `.bin`:
  t.check(Object.values(MIMETYPE_EXTENSIONS).filter((ext) => !GMAIL_ALLOWED_EXTENSIONS.has(ext)), []);
  t.check(mimetypeToExtension("image/heic"), ".heic");
});

// The sender chooses the filename and the connector joins it onto the attachment
// directory, so only its last path segment is kept:
void test("Only the last path segment of a sender's filename is kept", async (t) => {
  t.check(safeAttachmentFilename({ originalFilename: "../../../_config/report.pdf", contentType: "application/pdf", partId: "2" }), "report.pdf");
  t.check(safeAttachmentFilename({ originalFilename: "..\\..\\scan.png", contentType: "image/png", partId: "2" }), "scan.png");
  t.check(safeAttachmentFilename({ originalFilename: "..", contentType: "image/png", partId: "4" }), "attachment-4.png");
});

// Every attachment of a message is written into one directory, so two parts that
// end up with the same name (here because a `.dat` sent as a PDF takes `.pdf`)
// get distinct names instead of one overwriting the other:
void test("Two parts with the same final name get distinct names", async (t) => {
  const part = (partId: string, filename: string) => ({ partId, filename, mimeType: "application/pdf", body: { attachmentId: `att-${partId}`, size: 10 } });
  const refs = extractAttachmentRefs({ partId: "", mimeType: "multipart/mixed", parts: [part("1", "report.pdf"), part("2", "report.dat"), part("3", "Report.PDF")] });
  t.check(refs.map((r) => r.filename), ["report.pdf", "report-2.pdf", "Report-3.PDF"]);

  // Composed and decomposed forms of one name are one file on APFS:
  const accented = extractAttachmentRefs({ partId: "", mimeType: "multipart/mixed", parts: [part("1", "caf\u00E9.pdf"), part("2", "cafe\u0301.dat")] });
  t.check(accented.map((r) => r.filename), ["caf\u00E9.pdf", "cafe\u0301-2.pdf"]);
});

// ## A HEIC attachment is stored as WebP
//
// The message card's `attachments` list is built from what this returns, so
// the card names the WebP, its type and its size (plan:heic-intake-conversion).
// The new name stays unique among the message's other attachments: here the
// sender also attached a file already called `IMG_0042.webp`.
void test("A HEIC attachment becomes a WebP with a name unique in its message", async (t) => {
  const heic = await readFile(new URL("../../fixtures/heif/red-blue-exif.heic", import.meta.url));
  const other = Buffer.from("not an image");
  const stored = await normalizeAttachmentImages([
    { filename: "IMG_0042.HEIC", contentType: "image/heic", size: heic.length, content: heic },
    { filename: "IMG_0042.webp", contentType: "image/webp", size: other.length, content: other },
  ]);
  t.check(
    stored.map((a) => ({ filename: a.filename, contentType: a.contentType, sizeMatches: a.size === a.content.length, riff: a.content.toString("latin1", 0, 4) })),
    [
      { filename: "IMG_0042-2.webp", contentType: "image/webp", sizeMatches: true, riff: "RIFF" },
      { filename: "IMG_0042.webp", contentType: "image/webp", sizeMatches: true, riff: "not " },
    ],
  );
});
