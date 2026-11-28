// Markdown-to-tab copier. The connector imports a tab's Markdown into a
// scratch Google Doc, reads that doc with the Docs API, and passes the scratch
// body here. `buildTabCopy` returns the `documents.batchUpdate` requests that
// rebuild the content in one tab of the real doc, or the names of the
// constructs the Docs API cannot write into a tab (the push is then refused).
// It does not emit the deletion of the tab's old content.

import { buildContent, InvalidScratchDocumentError } from "./tab-copy/blocks.js";
import { scanContent } from "./tab-copy/validate.js";
import { scratchSchema } from "./tab-copy/schema.js";
import type { TabCopyResult } from "./tab-copy/schema.js";

export type { DocsRequest, TabCopyResult } from "./tab-copy/schema.js";
export { InvalidScratchDocumentError, MissingScratchListError } from "./tab-copy/blocks.js";

/** Every tab body starts at index 1, after the section break. */
const TAB_START_INDEX = 1;

export interface BuildTabCopyOptions {
  scratch: { body: unknown; lists: unknown };
  tabId: string;
  existingTabIds: ReadonlySet<string>;
}

export function buildTabCopy(opts: BuildTabCopyOptions): TabCopyResult {
  const parsed = scratchSchema.safeParse(opts.scratch);
  if (!parsed.success) throw new InvalidScratchDocumentError(parsed.error.message);
  const content = parsed.data.body.content ?? [];
  const found = new Set<string>();
  scanContent(content, { existingTabIds: opts.existingTabIds, found, isBody: true });
  if (found.size > 0) return { ok: false, unsupported: [...found] };
  const requests = buildContent(
    { lists: parsed.data.lists ?? {}, tabId: opts.tabId },
    { content: content.filter((el) => el.sectionBreak === undefined), at: TAB_START_INDEX, mergeLast: true },
  );
  return { ok: true, requests };
}
