/**
 * Push of a single-layout gdoc card: `<basename>.md` uploaded over the whole
 * Google Doc through Drive's Markdown import.
 *
 * Drive's import replaces the whole document and leaves one tab, so the
 * push must know the doc has exactly one tab. Order (plan:gdoc-tabs, Track 2):
 * 1. Only when no Docs revision is stored (the last pull could not read the
 *    Docs API): divergence by `modifiedTime` or by an export that differs
 *    from the last pulled one → park upstream as `.remote.md`.
 *    With a revision, the revision decides (step 3): Drive's `modifiedTime`
 *    settles a moment after a write (measured 2026-11-27), so the pull right
 *    after this connector's own upload records a time that then moves.
 * 2. Trailing-whitespace damage → park.
 * 3. The last call before the upload reads the Docs API structure: a
 *    revision different from the baseline parks; a failed read or more than
 *    one tab refuses, with the reason on the card.
 * 4. Upload.
 * The upload itself cannot be conditional (Drive ignores If-Match), so a tab
 * added between step 3 and step 4 is lost. The boxholder accepted that window.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { contentHash } from "../../../../lib/content-hash.js";
import type { DriveFile, GoogleDriveService } from "../../../../services/google-drive/core.js";
import type { FileState, PushResult } from "../../types.js";
import { tryGetDocument } from "./document-read.js";
import { countTabs } from "./lossy.js";
import { baselineRevision, currentBaseline, recordParked, recordPushRefusal, type RemoteState } from "./sync-state.js";
import { stripsUpstreamTrailingWhitespace } from "./whitespace.js";

const MARKDOWN_MIME = "text/markdown";

export interface SinglePushInput {
  file: DriveFile;
  service: GoogleDriveService;
  state: FileState;
  boxRoot: string;
  localDir: string;
  cardBasename: string;
  /** The edited `<basename>.md` content, known to differ from the stored hash. */
  localContent: string;
}

/** Park the upstream copy beside the local file; the next pull marks the conflict. */
async function parkUpstream(
  input: SinglePushInput,
  opts: { markdown: string; remote: RemoteState; why: string },
): Promise<PushResult> {
  const remoteMdPath = path.join(input.localDir, `${input.cardBasename}.remote.md`);
  await fs.writeFile(remoteMdPath, opts.markdown);
  recordParked(input.state, opts.remote);
  console.warn(
    `[google-drive] Refusing to push ${input.file.name}: ${opts.why}. ` +
      `Wrote upstream to ${input.cardBasename}.remote.md`,
  );
  return { pushed: [path.relative(input.boxRoot, remoteMdPath)] };
}

/** Refuse without parking: the cause is not a remote edit, and the edit stays pending. */
function refuse(input: SinglePushInput, reason: string): PushResult {
  recordPushRefusal(input.state, reason);
  console.warn(`[google-drive] Not pushing ${input.file.name}: ${reason}`);
  return { pushed: [] };
}

export async function pushSingleLayout(input: SinglePushInput): Promise<PushResult> {
  const { file, service, state, cardBasename } = input;

  // 1. Without a revision to go by (the last pull could not read the Docs
  // API), divergence is a moved modifiedTime or an export that differs from
  // the one the local file was pulled as. The content comparison catches an
  // edit Drive's lagging modifiedTime does not show yet. Read the revision
  // before exporting, so the parked copy is at least as new as the revision
  // recorded for it.
  const storedRevision = baselineRevision(state);
  let remoteMarkdown: string;
  if (storedRevision === undefined) {
    const read = await tryGetDocument(service, { fileId: file.id, fileName: file.name });
    remoteMarkdown = await service.exportFile(file.id, MARKDOWN_MIME);
    const pulledAs = state.contentHashes[`${cardBasename}.md`];
    if (file.modifiedTime !== state.lastModified || contentHash(remoteMarkdown) !== pulledAs) {
      const remote = { modifiedTime: file.modifiedTime, revisionId: read.doc?.revisionId ?? null };
      return parkUpstream(input, { markdown: remoteMarkdown, remote, why: "remote changed since last pull" });
    }
  } else {
    remoteMarkdown = await service.exportFile(file.id, MARKDOWN_MIME);
  }

  // 2. The remote is at the baseline, so its export is the text the local
  // file was edited from. Stripped trailing whitespace is lint damage that
  // would flatten nested lists upstream.
  if (stripsUpstreamTrailingWhitespace(input.localContent, remoteMarkdown)) {
    return parkUpstream(input, {
      markdown: remoteMarkdown,
      remote: currentBaseline(state),
      why:
        "the local file strips trailing whitespace off lines it otherwise keeps, and that " +
        "whitespace carries line breaks inside nested lists (redo the edit on top of the " +
        ".remote.md, leaving its trailing whitespace alone)",
    });
  }

  // 3. The last read before the upload.
  const read = await tryGetDocument(service, { fileId: file.id, fileName: file.name });
  if (read.doc === null) {
    return refuse(
      input,
      `Could not confirm this Google Doc has only one tab (${read.outcome.failure.message}); ` +
        "a push could delete its other tabs.",
    );
  }
  if (storedRevision !== undefined && read.doc.revisionId !== storedRevision) {
    const markdown = await service.exportFile(file.id, MARKDOWN_MIME);
    const remote = { modifiedTime: file.modifiedTime, revisionId: read.doc.revisionId ?? null };
    return parkUpstream(input, { markdown, remote, why: "remote changed since last pull" });
  }
  const tabs = countTabs(read.doc);
  if (tabs > 1) {
    return refuse(
      input,
      `This Google Doc now has ${String(tabs)} tabs; pushing ${cardBasename}.md would delete all but the first.`,
    );
  }

  // 4. Upload.
  await service.updateFileContent(file.id, { mimeType: MARKDOWN_MIME, content: input.localContent });
  state.contentHashes[`${cardBasename}.md`] = contentHash(input.localContent);
  return { pushed: [path.relative(input.boxRoot, path.join(input.localDir, `${cardBasename}.md`))], wroteUpstream: true };
}
