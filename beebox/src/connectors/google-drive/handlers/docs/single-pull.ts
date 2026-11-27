/**
 * Pull of a single-layout gdoc card: Drive's whole-doc Markdown export into
 * `<basename>.md`, never over an unpushed edit.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { contentHash } from "../../../../lib/content-hash.js";
import { errnoCode } from "../../../../shared/error-guards.js";
import type { DriveFile, GoogleDriveService } from "../../../../services/google-drive/core.js";
import type { FileState } from "../../types.js";

const MARKDOWN_MIME = "text/markdown";

export async function pullSingleLayout(input: {
  file: DriveFile;
  service: GoogleDriveService;
  state: FileState;
  boxRoot: string;
  localDir: string;
  cardBasename: string;
}): Promise<{ written: string[]; dirty: boolean }> {
  const { state, localDir, boxRoot } = input;
  const relPath = `${input.cardBasename}.md`;
  const mdPath = path.join(localDir, relPath);
  const markdown = await input.service.exportFile(input.file.id, MARKDOWN_MIME);
  const newHash = contentHash(markdown);
  const storedHash = state.contentHashes[relPath];

  if (storedHash === undefined) {
    // First pull.
    await fs.mkdir(localDir, { recursive: true });
    await fs.writeFile(mdPath, markdown);
    state.contentHashes[relPath] = newHash;
    return { written: [path.relative(boxRoot, mdPath)], dirty: false };
  }

  let localContent = "";
  try {
    localContent = await fs.readFile(mdPath, "utf-8");
  } catch (e) {
    // File missing — treat as no local edit; it is written below.
    if (errnoCode(e) !== "ENOENT") {
      console.debug(`[google-drive] No local markdown at ${mdPath}, treating as no local edit:`, e);
    }
  }
  const localHash = contentHash(localContent);
  if (localHash === storedHash && newHash !== storedHash) {
    // No local edit + remote changed → safe to overwrite.
    await fs.writeFile(mdPath, markdown);
    state.contentHashes[relPath] = newHash;
    return { written: [path.relative(boxRoot, mdPath)], dirty: false };
  }
  // A local edit (push handles it), or nothing changed.
  return { written: [], dirty: localHash !== storedHash };
}
