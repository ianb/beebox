/**
 * The document half of the in-memory Google Drive fake: the Docs API tab
 * tree, per-tab export, and the per-tab push writes (scratch import, delete,
 * revision-conditional batch).
 *
 * A fake scratch doc holds each Markdown line as one plain paragraph. The tab
 * copier rebuilds a tab back to front with one `insertText` per paragraph
 * block, so replaying a batch's inserts in reverse rebuilds the Markdown that
 * was imported: a push round-trips through the fake the way it does through
 * Google, without per-test bookkeeping.
 */

import { NotFoundError } from "../../lib/errors.js";
import { TabExportError } from "./doc-tab-export.js";
import { RevisionMismatchError, SCRATCH_PROPERTY } from "./doc-writes.js";
import type { FakeDocument, FakeGoogleDriveService } from "./fake.js";
import type { DocumentBody, DocumentTab, GoogleDriveService } from "./types.js";

function tabContent(source: {
  body?: DocumentBody | undefined;
  inlineObjects?: Record<string, unknown> | undefined;
  footnotes?: Record<string, unknown> | undefined;
}): NonNullable<DocumentTab["documentTab"]> {
  return {
    body: source.body ?? { content: [] },
    ...(source.inlineObjects !== undefined && { inlineObjects: source.inlineObjects }),
    ...(source.footnotes !== undefined && { footnotes: source.footnotes }),
  };
}

/** The Docs API tab tree for a fake doc, built fresh on every read. */
function documentTabs(doc: FakeDocument): DocumentTab[] {
  if (doc.tabs === undefined) {
    return [{ tabProperties: { tabId: "t.0", title: "Tab 1" }, documentTab: tabContent(doc.structure) }];
  }
  const tabs = doc.tabs;
  const build = (parentId: string | undefined): DocumentTab[] =>
    tabs
      .filter((tab) => tab.parentId === parentId)
      .map((tab) => {
        const children = build(tab.id);
        return {
          tabProperties: { tabId: tab.id, title: tab.title, ...(tab.parentId !== undefined && { parentTabId: tab.parentId }) },
          documentTab: tabContent(tab),
          ...(children.length > 0 && { childTabs: children }),
        };
      });
  return build(undefined);
}


/** One plain paragraph per Markdown line, as a fake scratch import produces. */
export function markdownBody(markdown: string): DocumentBody {
  const lines = markdown.endsWith("\n") ? markdown.slice(0, -1).split("\n") : markdown.split("\n");
  return { content: lines.map((line) => ({ paragraph: { elements: [{ textRun: { content: `${line}\n` } }] } })) };
}

/** The tab ids a batch touches, and the text its inserts rebuild, per tab. */
function replayInserts(requests: unknown[]): Map<string, string> {
  const texts = new Map<string, string[]>();
  for (const request of requests) {
    if (typeof request !== "object" || request === null || !("insertText" in request)) continue;
    const insert: unknown = request.insertText;
    if (typeof insert !== "object" || insert === null || !("text" in insert) || !("location" in insert)) continue;
    const location: unknown = insert.location;
    if (typeof location !== "object" || location === null || !("tabId" in location)) continue;
    const tabId = String(location.tabId);
    texts.set(tabId, [...(texts.get(tabId) ?? []), String(insert.text)]);
  }
  // Built back to front: the last insert is the start of the tab. The final
  // paragraph merged into the tab's closing newline, so add it back.
  return new Map([...texts].map(([tabId, parts]) => [tabId, `${parts.toReversed().join("")}\n`]));
}

type DocumentMethods = Pick<
  GoogleDriveService,
  "getDocument" | "exportDocTab" | "importMarkdownAsDocument" | "listScratchDocuments" | "deleteFile" | "batchUpdateDocument"
>;

export function fakeDocumentMethods(self: () => FakeGoogleDriveService): DocumentMethods {
  const docOf = (fileId: string): FakeDocument => {
    const doc = self().documents.get(fileId);
    if (!doc) throw new NotFoundError(fileId, "Document");
    return doc;
  };
  return {
    async getDocument(fileId) {
      const doc = docOf(fileId);
      const { documentId, title, revisionId } = doc.structure;
      return { documentId, title, ...(revisionId !== undefined && { revisionId }), tabs: documentTabs(doc) };
    },

    async exportDocTab(fileId, tabId) {
      const doc = docOf(fileId);
      const status = doc.tabExportStatus?.get(tabId);
      if (status !== undefined) throw new TabExportError({ tabId, status, contentType: "text/html" });
      if (doc.tabs === undefined) {
        const markdown = doc.exports.get("text/markdown");
        if (tabId !== "t.0" || markdown === undefined) throw new NotFoundError(tabId, "Tab");
        return markdown;
      }
      const tab = doc.tabs.find((t) => t.id === tabId);
      if (!tab) throw new NotFoundError(tabId, "Tab");
      return tab.markdown;
    },

    async importMarkdownAsDocument(opts) {
      const fake = self();
      const id = `scratch-${String(fake.files.length + 1)}-${String(fake.deletedFiles.length)}`;
      fake.files.push({
        id,
        name: opts.name,
        mimeType: "application/vnd.google-apps.document",
        modifiedTime: new Date().toISOString(),
        trashed: false,
        appProperties: { [SCRATCH_PROPERTY.key]: SCRATCH_PROPERTY.value },
      });
      fake.documents.set(id, {
        structure: { documentId: id, title: opts.name, revisionId: "scratch-rev", body: markdownBody(opts.markdown) },
        exports: new Map([["text/markdown", opts.markdown]]),
        comments: [],
      });
      return id;
    },

    async listScratchDocuments(before) {
      return self()
        .files.filter((f) => f.appProperties?.[SCRATCH_PROPERTY.key] === SCRATCH_PROPERTY.value && f.modifiedTime < before)
        .map((f) => f.id);
    },

    async deleteFile(fileId) {
      const fake = self();
      fake.files = fake.files.filter((f) => f.id !== fileId);
      fake.documents.delete(fileId);
      fake.deletedFiles.push(fileId);
    },

    async batchUpdateDocument(fileId, opts) {
      const fake = self();
      const doc = docOf(fileId);
      if (doc.structure.revisionId !== opts.requiredRevisionId) {
        throw new RevisionMismatchError({ fileId, requiredRevisionId: opts.requiredRevisionId });
      }
      const rebuilt = replayInserts(opts.requests);
      for (const [tabId, markdown] of rebuilt) {
        const tab = doc.tabs?.find((t) => t.id === tabId);
        if (!tab) throw new NotFoundError(tabId, "Tab");
        tab.markdown = markdown;
        tab.body = markdownBody(markdown);
      }
      fake.batchUpdateLog.push({ fileId, requiredRevisionId: opts.requiredRevisionId, tabIds: [...rebuilt.keys()] });
      doc.structure.revisionId = `rev-batch-${String(fake.batchUpdateLog.length)}`;
      const file = fake.files.find((f) => f.id === fileId);
      if (file) file.modifiedTime = new Date().toISOString();
    },
  };
}
