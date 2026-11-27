/**
 * Reading a Google Doc's Docs API structure, with the failure diagnosed.
 *
 * Pull degrades when the Docs API refuses (a missing scope, the API disabled
 * on the Cloud project, an outage): it keeps syncing the Drive export with
 * no revision tracking and no lossy details. Push treats the same failure as
 * a reason to refuse, because without the structure it cannot tell how many
 * tabs the doc has. Inspect makes it an explicit error.
 */

import type { DriveFile, DocumentStructure, GoogleDriveService } from "../../../../services/google-drive/core.js";
import {
  DocsApiUnavailableError,
  diagnoseDocsApiFailure,
  type DocsApiFailure,
} from "./api-failure.js";

export type DocumentRead =
  | { doc: DocumentStructure; outcome: { ok: true } }
  | { doc: null; outcome: { ok: false; failure: DocsApiFailure } };

/** `getDocument`, with a failure diagnosed and logged instead of thrown. */
export async function tryGetDocument(
  service: GoogleDriveService,
  opts: { fileId: string; fileName: string },
): Promise<DocumentRead> {
  try {
    return { doc: await service.getDocument(opts.fileId), outcome: { ok: true } };
  } catch (e) {
    const failure = await diagnoseDocsApiFailure(e);
    console.warn(
      `[google-drive] Could not fetch Docs API metadata for ${opts.fileName} ` +
        `(syncing without revision tracking or lossy details): ${failure.message}`,
    );
    return { doc: null, outcome: { ok: false, failure } };
  }
}

/** `getDocument` for `inspect()`: a failure is an explicit, diagnosed error. */
export async function requireDocument(service: GoogleDriveService, file: DriveFile): Promise<DocumentStructure> {
  try {
    return await service.getDocument(file.id);
  } catch (e) {
    throw new DocsApiUnavailableError({ fileName: file.name, failure: await diagnoseDocsApiFailure(e) });
  }
}
