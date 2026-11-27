/**
 * The push half of a gdoc sync: find the edited content files and hand them
 * to the push for the card's layout, or refuse with the reason on the card.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../../shared/error-guards.js";
import type { DriveFile, GoogleDriveService } from "../../../../services/google-drive/core.js";
import type { FileState, PushResult } from "../../types.js";
import { hasParkedCopy } from "./pull-content.js";
import { pushSingleLayout } from "./single-push.js";
import { pushTabLayout } from "./tab-push.js";
import { recordPushRefusal } from "./sync-state.js";
import { isDirty, readTabFiles } from "./tab-state.js";

export interface PushContentInput {
  file: DriveFile;
  service: GoogleDriveService;
  state: FileState;
  boxRoot: string;
  localDir: string;
  cardBasename: string;
}

function refuse(input: PushContentInput, reason: string): PushResult {
  recordPushRefusal(input.state, reason);
  console.warn(`[google-drive] Not pushing ${input.file.name}: ${reason}`);
  return { pushed: [] };
}

async function readOptional(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, "utf-8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

export async function pushContent(input: PushContentInput): Promise<PushResult> {
  const { state, localDir, cardBasename } = input;
  const singleFile = `${cardBasename}.md`;
  const singleDirty = await isDirty({ state, localDir, relPath: singleFile });
  const tabFiles = readTabFiles(state);
  const dirtyTabFiles: string[] = [];
  for (const file of Object.keys(tabFiles)) {
    if (await isDirty({ state, localDir, relPath: file })) dirtyTabFiles.push(file);
  }
  if (!singleDirty && dirtyTabFiles.length === 0) return { pushed: [] };

  // An unresolved conflict waits for the person: merge, then delete the `.remote.md`.
  if (await hasParkedCopy(localDir)) {
    console.warn(`[google-drive] Skipping push for ${input.file.name}: unresolved conflict (a .remote.md exists)`);
    return { pushed: [] };
  }

  if (Object.keys(tabFiles).length > 0) {
    if (singleDirty) {
      return refuse(
        input,
        `This Google Doc has tabs, synced as one file per tab under tabs/. Move the edit in ${singleFile} ` +
          `into the matching file under tabs/, then delete ${singleFile}.`,
      );
    }
    const edits: Array<{ file: string; content: string }> = [];
    for (const file of dirtyTabFiles) {
      const content = await readOptional(path.join(localDir, file));
      if (content !== null) edits.push({ file, content });
    }
    return pushTabLayout({ ...input, tabFiles, edits });
  }

  const localContent = await readOptional(path.join(localDir, singleFile));
  if (localContent === null) return { pushed: [] };
  return pushSingleLayout({ ...input, localContent });
}
