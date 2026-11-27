/**
 * Shared types for the Google Drive service.
 *
 * Leaf module: the public data shapes plus the service interface, imported by
 * both the real implementation (`google-drive.ts`) and the in-memory fake
 * (`google-drive-fake.ts`) without forming an import cycle between them.
 */

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  /**
   * Whether Drive has this item in the owner's trash. `listFiles` filters
   * `trashed = false`, so a child that vanishes from a folder listing is only
   * distinguishable from a *moved* child by a `getFile` that reports this.
   */
  trashed: boolean;
  owners?: Array<{ emailAddress: string; displayName?: string }>;
  parents?: string[];
  webViewLink?: string;
  /**
   * Present only on `application/vnd.google-apps.shortcut` items. A folder
   * listing returns the shortcut, never the target, so a consumer that means
   * the target has to follow this itself.
   */
  shortcutDetails?: { targetId: string; targetMimeType?: string };
  /** Private app properties; `bbxScratch: "1"` marks a scratch import doc (`SCRATCH_PROPERTY`). */
  appProperties?: Record<string, string>;
}

export interface SheetProperties {
  sheetId: number;
  title: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  properties: { title: string };
  sheets: Array<{ properties: SheetProperties }>;
}

export interface DriveCommentReply {
  id: string;
  content: string;
  author?: { displayName?: string; emailAddress?: string };
  createdTime?: string;
  modifiedTime?: string;
}

export interface DriveComment {
  id: string;
  content: string;
  author?: { displayName?: string; emailAddress?: string };
  resolved?: boolean;
  createdTime?: string;
  modifiedTime?: string;
  /** The document text the comment is anchored to, if any. */
  quotedFileContent?: { mimeType?: string; value: string };
  replies?: DriveCommentReply[];
}

/**
 * Narrow shape of the Google Docs API document resource, as read with
 * `includeTabsContent=true`.
 *
 * Only the fields the connector inspects: the tab tree, and per tab the body
 * (walked for lossy-content detection and tab text) plus the keyed footnote
 * and inline-object dictionaries. With `includeTabsContent=true` the API
 * leaves the top-level `body` out; every reader goes through `tabs`.
 */
export interface DocumentTextRun {
  content?: string;
  textStyle?: Record<string, unknown>;
  suggestedInsertionIds?: string[];
  suggestedDeletionIds?: string[];
}

export interface DocumentParagraphElement {
  equation?: unknown;
  /** Read only by the tab copier, which refuses it (the Docs API cannot insert one). */
  horizontalRule?: unknown;
  inlineObjectElement?: { inlineObjectId: string };
  footnoteReference?: { footnoteId: string };
  textRun?: DocumentTextRun;
}

export interface DocumentTable {
  tableRows?: Array<{ tableCells?: Array<{ content?: DocumentStructuralElement[] }> }>;
}

export interface DocumentStructuralElement {
  endIndex?: number;
  paragraph?: { elements?: DocumentParagraphElement[] };
  table?: DocumentTable;
}

export interface DocumentBody {
  content?: DocumentStructuralElement[];
}

export interface DocumentTabProperties {
  tabId: string;
  title: string;
  parentTabId?: string;
}

export interface DocumentTab {
  tabProperties: DocumentTabProperties;
  documentTab?: {
    body?: DocumentBody;
    inlineObjects?: Record<string, unknown>;
    footnotes?: Record<string, unknown>;
    /** List definitions, keyed by the `bullet.listId` paragraphs carry. */
    lists?: Record<string, unknown>;
  };
  childTabs?: DocumentTab[];
}

export interface DocumentStructure {
  documentId: string;
  title: string;
  /** Absent on a read-only share: Google reports it only with edit access. */
  revisionId?: string;
  tabs: DocumentTab[];
}

export interface GoogleDriveService {
  /** Get file metadata from Drive API */
  getFile(fileId: string): Promise<DriveFile>;

  /** List files in a folder */
  listFiles(folderId: string): Promise<DriveFile[]>;

  /** List spreadsheets accessible to the user */
  listSpreadsheets(): Promise<DriveFile[]>;

  /** Get spreadsheet metadata (title, sheet tabs) */
  getSpreadsheet(fileId: string): Promise<SpreadsheetMetadata>;

  /** Get cell values from a sheet tab (with formulas by default) */
  getSheetValues(fileId: string, opts: {
    sheetTitle: string;
    valueRenderOption?: string;
  }): Promise<string[][]>;

  /** Update cell values in a sheet tab */
  updateSheetValues(fileId: string, opts: {
    sheetTitle: string;
    values: string[][];
  }): Promise<void>;

  /** Export a Drive file as a given mimeType (e.g. text/markdown for a Doc) */
  exportFile(fileId: string, mimeType: string): Promise<string>;

  /** Replace the content of a Drive file via media upload (auto-converts mimeType) */
  updateFileContent(fileId: string, opts: {
    mimeType: string;
    content: string;
  }): Promise<void>;

  /** Fetch the structured Docs API representation of a Google Doc, every tab included */
  getDocument(fileId: string): Promise<DocumentStructure>;

  /**
   * Export one tab of a Google Doc as Markdown. Uses the Docs editor's export
   * endpoint (undocumented; Drive's export has no tab parameter). Throws
   * `TabExportError` on anything but a Markdown body.
   */
  exportDocTab(fileId: string, tabId: string): Promise<string>;

  /**
   * Create a scratch Google Doc from Markdown through Drive's importer, tagged
   * with `SCRATCH_PROPERTY` so folder mirroring skips it and a sweep can
   * delete it. Returns its file id.
   */
  importMarkdownAsDocument(opts: { name: string; markdown: string }): Promise<string>;

  /** Scratch docs (tagged with `SCRATCH_PROPERTY`) last modified before `before`. */
  listScratchDocuments(before: string): Promise<string[]>;

  /** Permanently delete a Drive file. */
  deleteFile(fileId: string): Promise<void>;

  /**
   * Apply Docs API requests in one atomic batch. With `requiredRevisionId`,
   * Google rejects the whole batch if the doc changed since that revision
   * (`RevisionMismatchError`).
   */
  batchUpdateDocument(fileId: string, opts: { requests: unknown[]; requiredRevisionId: string }): Promise<void>;

  /** List comments on a Drive file */
  listComments(fileId: string): Promise<DriveComment[]>;
}
