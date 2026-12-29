/**
 * Drive type handler for Google Sheets (spreadsheets).
 *
 * Exports sheets as JSON files (one per tab) with formula + computed values.
 * Detects local edits via content hash and pushes changes back.
 */

import { contentHash } from "../../../../lib/content-hash.js";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../../shared/error-guards.js";
import { invariant } from "../../../../shared/invariant.js";
import { getBoxTime } from "../../../../lib/time.js";
import { isRecord } from "../../../../shared/is-record.js";
import { safeFilename } from "../../../../lib/safe-filename.js";
import {
  buildSheetData,
  serializeSheetData,
  parseSheetData,
  sheetDataToValues,
} from "./sheet-data.js";
import { forgetRead, isReadCurrent, readKey, recordRead } from "./last-read.js";
import type {
  DriveTypeHandler,
  InspectResult,
  PullResult,
  PushResult,
} from "../../types.js";
import { SheetsQuotaError, type GoogleDriveService, type DriveFile } from "../../../../services/google-drive/core.js";
import { createGsheetTemplate } from "../../../../schemas/gsheet.js";
import { preserveAgentFields } from "../../../../preserve-agent-fields.js";
import { reconcileCommentsSidecar } from "../../comments-sidecar.js";

/** A local file's text, or "" when there is none. */
async function readExisting(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, "utf-8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") {
      console.debug(`drive-handler-sheets: could not read ${filePath}, treating as absent:`, e);
    }
    return "";
  }
}

/** One tab as the JSON the box stores: formulas with their computed values. */
async function readTab(service: GoogleDriveService, tab: { fileId: string; sheetTitle: string }): Promise<string> {
  const { fileId, sheetTitle } = tab;
  const formulas = await service.getSheetValues(fileId, { sheetTitle, valueRenderOption: "FORMULA" });
  const formatted = await service.getSheetValues(fileId, { sheetTitle, valueRenderOption: "FORMATTED_VALUE" });
  return serializeSheetData(buildSheetData(formulas, formatted));
}

/** Write one edited tab to Google; false when the spreadsheet no longer has it. */
async function pushTab(
  service: GoogleDriveService,
  tab: { fileId: string; gid: string; localContent: string },
): Promise<boolean> {
  const spreadsheet = await service.getSpreadsheet(tab.fileId);
  const sheet = spreadsheet.sheets.find((s) => String(s.properties.sheetId) === tab.gid);
  if (!sheet) return false;
  await service.updateSheetValues(tab.fileId, {
    sheetTitle: sheet.properties.title,
    values: sheetDataToValues(parseSheetData(tab.localContent)),
  });
  return true;
}

export const sheetsHandler: DriveTypeHandler = {
  mimeTypes: ["application/vnd.google-apps.spreadsheet"],
  cardType: "gsheet",

  async inspect(file: DriveFile, service: GoogleDriveService): Promise<InspectResult> {
    const [spreadsheet, comments] = await Promise.all([
      service.getSpreadsheet(file.id),
      service.listComments(file.id),
    ]);
    const tabs = spreadsheet.sheets.map((s) => ({
      title: s.properties.title,
      gid: s.properties.sheetId,
    }));

    return {
      title: spreadsheet.properties.title,
      mimeType: file.mimeType,
      owner: file.owners?.[0]?.emailAddress ?? "unknown",
      modifiedTime: file.modifiedTime,
      details: { tabs, comments: comments.length },
    };
  },

  async pull(opts): Promise<PullResult> {
    const { file, localDir, cardPath, boxRoot, service, state } = opts;
    const comments = await service.listComments(file.id);
    const existingCard = await readExisting(cardPath);
    const now = getBoxTime(boxRoot);
    const reconcileComments = () => reconcileCommentsSidecar({
      localDir, basename: path.basename(cardPath, ".gsheet.card"), comments, boxRoot,
    });
    if (isReadCurrent(state, { key: readKey({ file, comments, cardText: existingCard }), driveId: file.id, now })) {
      // Same comments as the last read, so this only repairs a sidecar edited or deleted here.
      const { written, changed } = await reconcileComments();
      return { written, changed };
    }

    // Read every tab before writing any: Google can refuse a request part way.
    const spreadsheet = await service.getSpreadsheet(file.id);
    const contents = new Map<number, string>();
    for (const { properties } of spreadsheet.sheets) {
      contents.set(properties.sheetId, await readTab(service, { fileId: file.id, sheetTitle: properties.title }));
    }

    const written: string[] = [];
    let changed = false;
    await fs.mkdir(localDir, { recursive: true });

    const sheetRefs: Array<{ ref: string; title: string; gid: string }> = [];

    for (const sheet of spreadsheet.sheets) {
      const tabTitle = sheet.properties.title;
      const gid = String(sheet.properties.sheetId);
      const safeName = safeFilename(tabTitle, "sheet");
      const jsonFileName = `${safeName}.json`;
      const jsonPath = path.join(localDir, jsonFileName);
      // State uses the bare filename within the attach scope as its key; the
      // card ref uses the "attach/" virtual prefix.
      const jsonRelPath = jsonFileName;

      sheetRefs.push({ ref: `attach/${jsonFileName}`, title: tabTitle, gid });

      const jsonContent = contents.get(sheet.properties.sheetId);
      invariant(jsonContent !== undefined, "every tab was read above");
      const newHash = contentHash(jsonContent);
      const storedHash = state.contentHashes[jsonRelPath];

      if (storedHash) {
        // Check if local file was edited
        const localContent = await readExisting(jsonPath);
        const localHash = contentHash(localContent);

        if (localHash !== storedHash) {
          // Local edit detected — skip overwriting, push will handle it
          continue;
        }
      }

      // Write JSON if content changed
      if (newHash !== storedHash) {
        await fs.writeFile(jsonPath, jsonContent);
        state.contentHashes[jsonRelPath] = newHash;
        written.push(path.relative(boxRoot, jsonPath));
        changed = true;
      }
    }

    // Clean up tabs that no longer exist in the spreadsheet
    const currentGids = new Set(
      spreadsheet.sheets.map((s) => String(s.properties.sheetId)),
    );
    const existingTabGidsRaw = state.extra["tabGids"];
    const existingTabGids: Record<string, unknown> = isRecord(existingTabGidsRaw) ? existingTabGidsRaw : {};
    for (const [relPath, _hash] of Object.entries(state.contentHashes)) {
      const gid = existingTabGids[relPath];
      if (typeof gid === "string" && !currentGids.has(gid)) {
        const filePath = path.join(localDir, relPath);
        try {
          await fs.unlink(filePath);
        } catch (e) {
          // Cleanup is best-effort — the file may already be gone. Note it
          // but keep deleting the state entry below.
          if (errnoCode(e) !== "ENOENT") {
            console.debug(`drive-handler-sheets: could not unlink stale tab file ${filePath}:`, e);
          }
        }
        delete state.contentHashes[relPath];
        changed = true;
      }
    }

    // Update gid mapping in state, keyed by the bare in-scope filename
    // (matches contentHashes' key shape — push() uses the same).
    const tabGids: Record<string, string> = {};
    for (const r of sheetRefs) {
      const key = r.ref.startsWith("attach/") ? r.ref.slice("attach/".length) : r.ref;
      tabGids[key] = r.gid;
    }
    state.extra["tabGids"] = tabGids;
    state.lastModified = file.modifiedTime;

    // Capture collaborative feedback as a read-only sidecar in the attach
    // scope. Regenerated every pull, never pushed back.
    const sidecar = await reconcileComments();
    written.push(...sidecar.written);
    if (sidecar.changed) changed = true;

    // Write/update card
    const owner = file.owners?.[0]?.emailAddress ?? "unknown";
    const link = file.webViewLink ?? `https://docs.google.com/spreadsheets/d/${file.id}/edit`;
    const cardContent = createGsheetTemplate({
      driveId: file.id,
      title: spreadsheet.properties.title,
      modified: file.modifiedTime,
      link,
      owner,
      sheets: sheetRefs,
      commentsFile: sidecar.commentsFile,
    });

    // Re-inject agent-owned fields (contains) before the change comparison,
    // so a card that only differs by preserved fields counts as unchanged.
    const preserved = await preserveAgentFields(cardContent, { existingPath: cardPath });
    if (preserved !== existingCard) {
      await fs.mkdir(path.dirname(cardPath), { recursive: true });
      await fs.writeFile(cardPath, preserved);
      written.push(path.relative(boxRoot, cardPath));
      changed = true;
    }
    recordRead(state, { key: readKey({ file, comments, cardText: preserved }), now });

    return { written, changed };
  },

  async push(opts): Promise<PushResult> {
    const { file, localDir, boxRoot, service, state } = opts;
    const pushed: string[] = [];

    const tabGidsRaw = state.extra["tabGids"];
    const tabGids: Record<string, unknown> = isRecord(tabGidsRaw) ? tabGidsRaw : {};

    for (const [relPath, storedHash] of Object.entries(state.contentHashes)) {
      if (!relPath.endsWith(".json")) continue;

      const filePath = path.join(localDir, relPath);
      let localContent: string;
      try {
        localContent = await fs.readFile(filePath, "utf-8");
      } catch (e) {
        // No local file to push for this tab (deleted/never materialized) —
        // skip it, but note we couldn't read it.
        if (errnoCode(e) !== "ENOENT") {
          console.debug(`drive-handler-sheets: could not read ${filePath} to push, skipping:`, e);
        }
        continue;
      }

      const localHash = contentHash(localContent);
      if (localHash === storedHash) continue;

      const gid = tabGids[relPath];
      if (typeof gid !== "string" || gid === "") continue;

      let wrote: boolean;
      try {
        wrote = await pushTab(service, { fileId: file.id, gid, localContent });
      } catch (e) {
        if (e instanceof SheetsQuotaError) return { pushed, quotaStopped: true };
        throw e;
      }
      if (!wrote) continue;

      forgetRead(state);
      state.contentHashes[relPath] = localHash;
      pushed.push(path.relative(boxRoot, filePath));
    }

    return { pushed };
  },
};

