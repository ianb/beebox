/**
 * Push of a tabbed gdoc card: each edited tab file is written into its tab
 * through the Docs API, every other tab untouched (plan:gdoc-tabs, Track 5).
 *
 * Google's Markdown importer is the parser: each edited file is imported into
 * a scratch doc, whose structure `buildTabCopy` turns into requests for the
 * real tab. All edited tabs go in one `batchUpdate` conditioned on the
 * baseline revision, the one the files were exported from, so an edit made
 * upstream at any point after that — even during the scratch imports — makes
 * Google reject the whole batch and nothing is written.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { contentHash } from "../../../../lib/content-hash.js";
import { errorMessage } from "../../../../shared/error-guards.js";
import {
  RevisionMismatchError,
  type DocumentStructure,
  type DocumentTab,
  type DriveFile,
  type GoogleDriveService,
} from "../../../../services/google-drive/core.js";
import type { FileState, PushResult } from "../../types.js";
import { tryGetDocument } from "./document-read.js";
import { flattenTabs } from "./lossy.js";
import { baselineRevision, currentBaseline, recordParked, recordPushRefusal } from "./sync-state.js";
import { buildTabCopy } from "./tab-copy.js";
import { checkTabExports, tabText } from "./tab-export-check.js";
import type { TabFileMap } from "./tab-layout.js";
import { stripsUpstreamTrailingWhitespace } from "./whitespace.js";

const SCRATCH_NAME = "Bee Box scratch — safe to delete";
const SCRATCH_MAX_AGE_MS = 60 * 60 * 1000;
const CHECKED_BOX = /^\s*[*+-] \[[Xx]]/m;

export interface TabPushInput {
  file: DriveFile;
  service: GoogleDriveService;
  state: FileState;
  boxRoot: string;
  localDir: string;
  tabFiles: TabFileMap;
  /** Tab files with an unpushed edit, with their content. */
  edits: Array<{ file: string; content: string }>;
}

interface TabEdit {
  file: string;
  content: string;
  tab: DocumentTab;
  title: string;
}

function refuse(input: TabPushInput, reason: string): PushResult {
  recordPushRefusal(input.state, reason);
  console.warn(`[google-drive] Not pushing ${input.file.name}: ${reason}`);
  return { pushed: [] };
}

/** Export one tab and check it is that tab's Markdown. */
async function exportTab(input: TabPushInput, edit: TabEdit): Promise<string> {
  const markdown = await input.service.exportDocTab(input.file.id, edit.tab.tabProperties.tabId);
  const check = checkTabExports([{ title: edit.title, text: tabText(edit.tab), markdown }]);
  if (!check.ok) throw new TabExportMismatchError(check.reason);
  return markdown;
}

class TabExportMismatchError extends Error {
  constructor(reason: string) {
    super(`Untrustworthy tab export: ${reason}`);
    this.name = "TabExportMismatchError";
  }
}

/** Park each edited tab's upstream copy as `<file>.remote.md`. */
async function park(input: TabPushInput, opts: { edits: TabEdit[]; remote: { modifiedTime: string; revisionId: string | null }; why: string }): Promise<PushResult> {
  const pushed: string[] = [];
  for (const edit of opts.edits) {
    const parked = path.join(input.localDir, `${edit.file.slice(0, -".md".length)}.remote.md`);
    await fs.writeFile(parked, await exportTab(input, edit));
    pushed.push(path.relative(input.boxRoot, parked));
  }
  recordParked(input.state, opts.remote);
  console.warn(`[google-drive] Refusing to push ${input.file.name}: ${opts.why}. Wrote upstream beside each edited tab file`);
  return { pushed };
}

/** Delete scratch docs a crashed push left behind. Best effort: a failure only warns. */
async function sweepScratch(service: GoogleDriveService): Promise<void> {
  try {
    const before = new Date(Date.now() - SCRATCH_MAX_AGE_MS).toISOString();
    for (const id of await service.listScratchDocuments(before)) await service.deleteFile(id);
  } catch (e) {
    console.warn(`[google-drive] Could not sweep old scratch docs: ${errorMessage(e)}`);
  }
}

/** Import an edit into a scratch doc, read it back, delete it, and build the tab copy. */
async function copyRequests(
  input: TabPushInput,
  opts: { edit: TabEdit; existingTabIds: ReadonlySet<string> },
): Promise<{ requests: unknown[] } | { unsupported: string[] }> {
  const scratchId = await input.service.importMarkdownAsDocument({ name: SCRATCH_NAME, markdown: opts.edit.content });
  let scratch: DocumentStructure;
  try {
    scratch = await input.service.getDocument(scratchId);
  } finally {
    await input.service.deleteFile(scratchId).catch((e: unknown) => {
      console.warn(`[google-drive] Could not delete scratch doc ${scratchId}: ${errorMessage(e)}`);
    });
  }
  const body = scratch.tabs[0]?.documentTab;
  const result = buildTabCopy({
    scratch: { body: body?.body ?? { content: [] }, lists: body?.lists ?? {} },
    tabId: opts.edit.tab.tabProperties.tabId,
    existingTabIds: opts.existingTabIds,
  });
  return result.ok ? { requests: result.requests } : { unsupported: result.unsupported };
}

/** The request clearing a tab's body, all but the final newline it must keep. */
function clearTab(tab: DocumentTab): unknown[] {
  const content = tab.documentTab?.body?.content ?? [];
  const end = content.at(-1)?.endIndex ?? 1;
  if (end - 1 <= 1) return [];
  return [{ deleteContentRange: { range: { startIndex: 1, endIndex: end - 1, tabId: tab.tabProperties.tabId } } }];
}

/**
 * Push the edited tab files. Any failure before the batch is applied — an
 * export, a scratch import, a Docs read — leaves Google untouched (the batch
 * is atomic and is sent last), so it becomes a refusal: the pull that follows
 * still runs and the card says why, and the next sync retries.
 */
export async function pushTabLayout(input: TabPushInput): Promise<PushResult> {
  try {
    return await pushTabEdits(input);
  } catch (e) {
    return refuse(input, `Could not push the edited tabs (${errorMessage(e)}); retrying on the next sync.`);
  }
}

async function pushTabEdits(input: TabPushInput): Promise<PushResult> {
  const { file, service, state } = input;
  const read = await tryGetDocument(service, { fileId: file.id, fileName: file.name });
  if (read.doc === null) {
    return refuse(input, `Could not read this Google Doc's tabs (${read.outcome.failure.message}); retrying on the next sync.`);
  }
  const doc = read.doc;
  const byId = new Map(flattenTabs(doc.tabs).map((tab) => [tab.tabProperties.tabId, tab]));
  const edits: TabEdit[] = [];
  for (const { file: rel, content } of input.edits) {
    const record = input.tabFiles[rel];
    const tab = record === undefined ? undefined : byId.get(record.tabId);
    if (record === undefined || tab === undefined) {
      const title = record?.title ?? rel;
      return refuse(
        input,
        `Tab "${title}" was deleted in Google Docs, so the edit in ${rel} cannot be pushed. ` +
          `Move what you need into another tab file, then delete ${rel}.`,
      );
    }
    edits.push({ file: rel, content, tab, title: tab.tabProperties.title });
  }
  const base = baselineRevision(state);
  if (base === undefined) {
    return refuse(input, "This Google Doc's tabs have not been read completely yet; retrying on the next sync.");
  }

  // Diverged by Docs revision only: Drive's modifiedTime lags behind a Docs
  // API write, so it would read this connector's own last push as a remote edit.
  if (doc.revisionId !== base) {
    return park(input, {
      edits,
      remote: { modifiedTime: file.modifiedTime, revisionId: doc.revisionId ?? null },
      why: "remote changed since last pull",
    });
  }
  const checked = edits.find((edit) => CHECKED_BOX.test(edit.content));
  if (checked !== undefined) {
    return refuse(
      input,
      `Tab "${checked.title}" has a checked checkbox, which the Google Docs API cannot write into a tab; ` +
        "pushing it would uncheck it. Change it in Google Docs.",
    );
  }
  for (const edit of edits) {
    if (stripsUpstreamTrailingWhitespace(edit.content, await exportTab(input, edit))) {
      return park(input, {
        edits: [edit],
        remote: currentBaseline(state),
        why: `the edit to ${edit.file} strips trailing whitespace that carries line breaks inside nested lists`,
      });
    }
  }

  await sweepScratch(service);
  const existingTabIds: ReadonlySet<string> = new Set(byId.keys());
  const requests: unknown[] = [];
  for (const edit of edits) {
    const copy = await copyRequests(input, { edit, existingTabIds });
    if ("unsupported" in copy) {
      return refuse(
        input,
        `Tab "${edit.title}" contains ${copy.unsupported.join(", ")}, which the Google Docs API cannot write into a tab. ` +
          `Remove ${copy.unsupported.length === 1 ? "it" : "them"} from ${edit.file}, or make the change in Google Docs.`,
      );
    }
    requests.push(...clearTab(edit.tab), ...copy.requests);
  }
  try {
    await service.batchUpdateDocument(file.id, { requests, requiredRevisionId: base });
  } catch (e) {
    if (!(e instanceof RevisionMismatchError)) throw e;
    // Changed upstream after the check; the next sync parks the new copy.
    console.warn(`[google-drive] Not pushing ${file.name}: ${e.message}`);
    return { pushed: [] };
  }
  for (const edit of edits) state.contentHashes[edit.file] = contentHash(edit.content);
  return { pushed: edits.map((edit) => path.relative(input.boxRoot, path.join(input.localDir, edit.file))), wroteUpstream: true };
}
