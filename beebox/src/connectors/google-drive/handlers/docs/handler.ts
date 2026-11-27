/**
 * Drive type handler for Google Docs.
 *
 * A single-tab doc syncs as `<basename>.attach/<basename>.md`; a doc with
 * several tabs as one file per tab under `<basename>.attach/tabs/`
 * (plan:gdoc-tabs). Pull and push for each layout live in their own modules:
 * `pull-content.ts` and `push-content.ts` pick the layout.
 *
 * Conflict detection: the remote baseline (`modifiedTime`, Docs revision) is
 * compared before every push; a divergence parks the upstream copy as a
 * `.remote.md` for a manual merge and marks the card `conflict: true`. A push
 * the connector will not make (it could delete tabs, or the Docs API is
 * unavailable) is refused instead, with the reason in `sync_problem`.
 *
 * Lossy detection walks every tab's Docs API structure for features Markdown
 * export drops (footnotes, images, equations, suggestions, complex tables).
 *
 * Comments are fetched from the Drive comments API and written as a read-only
 * `<basename>.comments.json` sidecar (referenced by the card's
 * `comments.ref`). They are not counted as lossy and never pushed.
 */

import * as path from "node:path";
import type {
  DriveTypeHandler,
  InspectResult,
  PullResult,
  PushResult,
} from "../../types.js";
import type { GoogleDriveService, DriveFile } from "../../../../services/google-drive/core.js";
import { createGdocTemplate } from "../../../../schemas/gdoc.js";
import { reconcileCommentsSidecar } from "../../comments-sidecar.js";
import { requireDocument, tryGetDocument } from "./document-read.js";
import { countTabs, emptyLossy, lossyToTemplateItems, tallyDocument } from "./lossy.js";
import { hasParkedCopy, pullContent, writeCard } from "./pull-content.js";
import { pushContent } from "./push-content.js";
import { clearPushRefusal, pushRefusal, reconcileBaseline } from "./sync-state.js";

const DOC_MIME = "application/vnd.google-apps.document";

const docsHandler: DriveTypeHandler = {
  mimeTypes: [DOC_MIME],
  cardType: "gdoc",

  async inspect(file: DriveFile, service: GoogleDriveService): Promise<InspectResult> {
    // In turn, so a Docs API failure (the boxholder's to fix) wins over a comments one.
    const doc = await requireDocument(service, file);
    const comments = await service.listComments(file.id);
    // Comments aren't lossy — they're captured to a sidecar on sync. Report
    // the count separately so the preview can mention it accurately.
    const lossy = tallyDocument(doc);

    return {
      title: doc.title,
      mimeType: file.mimeType,
      owner: file.owners?.[0]?.emailAddress ?? "unknown",
      modifiedTime: file.modifiedTime,
      details: { revisionId: doc.revisionId, tabs: countTabs(doc), lossy, comments: comments.length },
    };
  },

  async pull(opts): Promise<PullResult> {
    const { file, cardPath, localDir, boxRoot, service, state } = opts;
    const cardBasename = path.basename(cardPath, ".gdoc.card");

    // A failed `getDocument` (scope missing, API disabled) still pulls, with
    // reduced fidelity: no revision, no lossy details, no tab information.
    const [{ doc, outcome }, comments] = await Promise.all([
      tryGetDocument(service, { fileId: file.id, fileName: file.name }),
      service.listComments(file.id),
    ]);
    const content = await pullContent({ file, doc, service, state, boxRoot, localDir, cardBasename });
    const written = [...content.written];
    let changed = content.changed;

    // Capture collaborative feedback as a read-only sidecar in the attach
    // scope. Regenerated every pull, never pushed back.
    const sidecar = await reconcileCommentsSidecar({ localDir, basename: cardBasename, comments, boxRoot });
    written.push(...sidecar.written);
    if (sidecar.changed) changed = true;

    // The card is in conflict while a `.remote.md` from a refused push is
    // still in the attach scope; deleting that file resolves it.
    const hasRemoteFile = await hasParkedCopy(localDir);
    // Move the remote baseline only as far as the local files are reconciled
    // (see sync-state.ts); not at all when the content could not be read.
    if (content.baselineMayMove) {
      reconcileBaseline(state, {
        remote: { modifiedTime: file.modifiedTime, revisionId: doc ? doc.revisionId : null },
        parkedCopyExists: hasRemoteFile,
        dirty: content.dirty,
      });
    }

    const problems = [pushRefusal(state), content.problem].filter((p): p is string => p !== undefined && p !== null);
    const cardContent = createGdocTemplate({
      driveId: file.id,
      // Without the Docs API, fall back to Drive metadata (no revision).
      title: doc ? doc.title : file.name,
      modified: file.modifiedTime,
      revision: doc ? doc.revisionId : "",
      link: file.webViewLink ?? `https://docs.google.com/document/d/${file.id}/edit`,
      owner: file.owners?.[0]?.emailAddress ?? "unknown",
      layout: content.layout,
      commentsFile: sidecar.commentsFile,
      lossy: lossyToTemplateItems(doc ? tallyDocument(doc) : emptyLossy()),
      conflict: hasRemoteFile,
      syncProblem: problems.length > 0 ? problems.join(" ") : undefined,
    });
    if (await writeCard(cardPath, cardContent)) {
      written.push(path.relative(boxRoot, cardPath));
      changed = true;
    }
    return { written, changed, docsApi: outcome };
  },

  async push(opts): Promise<PushResult> {
    const { file, cardPath, localDir, boxRoot, service, state } = opts;
    // A refusal describes this pass only; an earlier one must not linger.
    clearPushRefusal(state);
    const cardBasename = path.basename(cardPath, ".gdoc.card");
    return pushContent({ file, service, state, boxRoot, localDir, cardBasename });
  },
};

export { docsHandler };
