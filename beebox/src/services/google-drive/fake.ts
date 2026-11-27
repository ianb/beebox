/**
 * In-memory fake of GoogleDriveService for tests.
 *
 * Backed by plain Maps/arrays so tests can prepare files, spreadsheets, and
 * documents up front and observe writes via `updateLog` / `contentUpdateLog`.
 */

import { NotFoundError } from "../../lib/errors.js";
import { fakeDocumentMethods } from "./fake-docs.js";
import type {
  DriveComment,
  DriveFile,
  DocumentBody,
  GoogleDriveService,
  SpreadsheetMetadata,
} from "./types.js";

class NoExportForMimeTypeError extends Error {
  readonly mimeType: string;
  readonly fileId: string;
  constructor(mimeType: string, fileId: string) {
    super(`No export for mimeType ${mimeType} on ${fileId}`);
    this.name = "NoExportForMimeTypeError";
    this.mimeType = mimeType;
    this.fileId = fileId;
  }
}

export interface FakeSpreadsheet {
  metadata: SpreadsheetMetadata;
  sheets: Map<string, string[][]>;
}

/** The single-tab body a test describes; `getDocument()` presents it as tab `t.0`. */
export interface FakeDocumentStructure {
  documentId: string;
  title: string;
  /** Absent models a read-only share, where Google reports no revision. */
  revisionId?: string;
  body?: DocumentBody;
  inlineObjects?: Record<string, unknown>;
  footnotes?: Record<string, unknown>;
}

/** One tab of a tabbed fake doc. `markdown` is what `exportDocTab` returns. */
export interface FakeTab {
  id: string;
  title: string;
  parentId?: string;
  markdown: string;
  body?: DocumentBody;
  inlineObjects?: Record<string, unknown>;
  footnotes?: Record<string, unknown>;
}

/**
 * In-memory representation of a Google Doc for fakes.
 *
 * `exports` maps mimeType → content so tests can prepare the markdown body
 * the connector will pull. `structure` holds the title, revision, and — for
 * a doc without `tabs` — the one tab's body, `inlineObjects`, `footnotes`
 * that `getDocument()` returns as tab `t.0`. With `tabs`, the doc has those
 * tabs instead, and `exportDocTab` serves each tab's `markdown`
 * (`tabExportStatus` makes a tab's export fail with that HTTP status).
 * `revisionId` and `modifiedTime` change on every write so conflict
 * detection works. A whole-doc `updateFileContent` deletes every tab but the
 * first, as Google does.
 */
export interface FakeDocument {
  structure: FakeDocumentStructure;
  exports: Map<string, string>;
  comments: DriveComment[];
  tabs?: FakeTab[];
  tabExportStatus?: Map<string, number>;
}

export interface FakeGoogleDriveOptions {
  files?: DriveFile[];
  spreadsheets?: Map<string, FakeSpreadsheet>;
  documents?: Map<string, FakeDocument>;
}

export interface FakeGoogleDriveService extends GoogleDriveService {
  files: DriveFile[];
  spreadsheets: Map<string, FakeSpreadsheet>;
  documents: Map<string, FakeDocument>;
  updateLog: Array<{ fileId: string; sheetTitle: string; values: string[][] }>;
  contentUpdateLog: Array<{ fileId: string; mimeType: string; content: string }>;
  /** Every `batchUpdateDocument` that was applied, in order. */
  batchUpdateLog: Array<{ fileId: string; requiredRevisionId: string; tabIds: string[] }>;
  /** Ids of files `deleteFile` removed, in order. */
  deletedFiles: string[];
  /** Stable, human-readable snapshot of remote state and writes so far. */
  describe(): string;
}

export function createFakeGoogleDrive(
  opts?: FakeGoogleDriveOptions,
): FakeGoogleDriveService {
  const fake: FakeGoogleDriveService = {
    ...fakeDocumentMethods(() => fake),
    files: opts?.files ? [...opts.files] : [],
    spreadsheets: opts?.spreadsheets ? new Map(opts.spreadsheets) : new Map(),
    documents: opts?.documents ? new Map(opts.documents) : new Map(),
    updateLog: [],
    contentUpdateLog: [],
    batchUpdateLog: [],
    deletedFiles: [],

    async getFile(fileId) {
      const file = fake.files.find((f) => f.id === fileId);
      if (!file) throw new NotFoundError(fileId, "File");
      // A copy, like a real response: a later write must not update metadata
      // a caller already holds.
      return { ...file };
    },

    async listFiles(folderId) {
      // Mirrors the real query's `trashed = false`: a trashed child drops out
      // of its folder listing while `getFile` still reports it.
      return fake.files.filter(
        (f) => !f.trashed && f.parents !== undefined && f.parents.includes(folderId),
      );
    },

    async listSpreadsheets() {
      return fake.files.filter(
        (f) => !f.trashed && f.mimeType === "application/vnd.google-apps.spreadsheet",
      );
    },

    async getSpreadsheet(fileId) {
      const ss = fake.spreadsheets.get(fileId);
      if (!ss) throw new NotFoundError(fileId, "Spreadsheet");
      return ss.metadata;
    },

    async getSheetValues(fileId, sheetOpts) {
      const ss = fake.spreadsheets.get(fileId);
      if (!ss) throw new NotFoundError(fileId, "Spreadsheet");
      const values = ss.sheets.get(sheetOpts.sheetTitle);
      if (!values) throw new NotFoundError(sheetOpts.sheetTitle, "Sheet");
      return values;
    },

    async updateSheetValues(fileId, updateOpts) {
      const ss = fake.spreadsheets.get(fileId);
      if (!ss) throw new NotFoundError(fileId, "Spreadsheet");
      ss.sheets.set(updateOpts.sheetTitle, updateOpts.values);
      fake.updateLog.push({
        fileId,
        sheetTitle: updateOpts.sheetTitle,
        values: updateOpts.values,
      });
    },

    async exportFile(fileId, mimeType) {
      const doc = fake.documents.get(fileId);
      if (!doc) throw new NotFoundError(fileId, "Document");
      const content = doc.exports.get(mimeType);
      if (content === undefined) {
        throw new NoExportForMimeTypeError(mimeType, fileId);
      }
      return content;
    },

    async updateFileContent(fileId, updateOpts) {
      const doc = fake.documents.get(fileId);
      if (!doc) throw new NotFoundError(fileId, "Document");
      doc.exports.set(updateOpts.mimeType, updateOpts.content);
      // Google turns a Markdown upload into a one-tab document.
      delete doc.tabs;
      doc.structure.revisionId = `rev-${Date.now()}-${fake.contentUpdateLog.length + 1}`;
      const file = fake.files.find((f) => f.id === fileId);
      if (file) file.modifiedTime = new Date().toISOString();
      fake.contentUpdateLog.push({
        fileId,
        mimeType: updateOpts.mimeType,
        content: updateOpts.content,
      });
    },

    async listComments(fileId) {
      const doc = fake.documents.get(fileId);
      return doc ? [...doc.comments] : [];
    },

    describe() {
      const lines: string[] = [];
      lines.push("files:");
      for (const file of fake.files.toSorted((a, b) => a.id.localeCompare(b.id))) {
        const flags = [
          ...(file.trashed ? ["trashed"] : []),
          ...(file.parents ? [`parents=${file.parents.join(",")}`] : []),
          ...(file.shortcutDetails ? [`shortcutTo=${file.shortcutDetails.targetId}`] : []),
        ];
        const suffix = flags.length > 0 ? ` ${flags.join(" ")}` : "";
        lines.push(
          `  ${file.id} "${file.name}" ${file.mimeType} modified=${file.modifiedTime}${suffix}`,
        );
      }
      lines.push("spreadsheets:");
      for (const [id, sheet] of [...fake.spreadsheets].toSorted(([a], [b]) => a.localeCompare(b))) {
        lines.push(`  ${id} "${sheet.metadata.properties.title}"`);
        for (const [title, values] of [...sheet.sheets].toSorted(([a], [b]) => a.localeCompare(b))) {
          lines.push(`    ${title}: ${JSON.stringify(values)}`);
        }
      }
      lines.push("documents:");
      for (const [id, doc] of [...fake.documents].toSorted(([a], [b]) => a.localeCompare(b))) {
        lines.push(`  ${id} revision=${doc.structure.revisionId} comments=${String(doc.comments.length)}`);
        for (const tab of doc.tabs ?? []) {
          const parent = tab.parentId === undefined ? "" : ` parent=${tab.parentId}`;
          lines.push(`    tab ${tab.id} "${tab.title}"${parent}: ${JSON.stringify(tab.markdown)}`);
        }
        for (const [mimeType, content] of [...doc.exports].toSorted(([a], [b]) => a.localeCompare(b))) {
          lines.push(`    ${mimeType}: ${JSON.stringify(content)}`);
        }
      }
      lines.push(`updateLog (${String(fake.updateLog.length)}):`);
      for (const entry of fake.updateLog) {
        lines.push(`  ${entry.fileId} ${entry.sheetTitle} ${JSON.stringify(entry.values)}`);
      }
      lines.push(`contentUpdateLog (${String(fake.contentUpdateLog.length)}):`);
      for (const entry of fake.contentUpdateLog) {
        lines.push(`  ${entry.fileId} ${entry.mimeType} ${JSON.stringify(entry.content)}`);
      }
      return lines.join("\n");
    },
  };

  return fake;
}
