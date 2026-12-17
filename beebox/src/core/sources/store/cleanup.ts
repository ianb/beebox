/**
 * Deleting what nothing in a store refers to: saved files whose record is
 * gone from the store, and archives a rebaseline left. Runs after a run is
 * stored, under its lock. See plan:source-runs-and-readers (Track G).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../shared/error-guards.js";
import { StoredRecordSchema, type StoredRecord } from "../state.js";
import { readJsonl, STORE_FILES, StoreCorruptError } from "./core.js";

/** A file nothing names is kept this long: a run that failed after saving it may name it next time. */
const UNNAMED_FILE_MS = 7 * 86_400_000;
const ARCHIVE = /^archive-(\d{4}-\d{2}-\d{2})(?:-\d+)?$/;

async function entriesOf(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
}

/** The name `ctx.saveFile` stores each of these records' files under. */
function storedNames(records: readonly StoredRecord[]): string[] {
  return records.flatMap((record) => (record.files ?? []).map((file) => `${file.hash}${path.extname(file.name)}`));
}

export interface CleanupInput {
  records: readonly StoredRecord[];
  now: string;
  /** An archive is kept as long as a change-log line. */
  archiveMs: number;
}

export async function cleanStore(dir: string, { records, now, archiveMs }: CleanupInput): Promise<void> {
  const named = new Set(storedNames(records));
  let unreadable = false;
  for (const entry of await entriesOf(dir)) {
    const day = ARCHIVE.exec(entry)?.[1];
    if (day === undefined) continue;
    const archive = path.join(dir, entry);
    if (Date.parse(now) - Date.parse(day) > archiveMs) {
      await fs.rm(archive, { recursive: true });
      continue;
    }
    // An archive's records still name their files: it is there to go back to.
    try {
      for (const name of storedNames(await readJsonl(path.join(archive, STORE_FILES.records), StoredRecordSchema))) named.add(name);
    } catch (e) {
      if (!(e instanceof StoreCorruptError)) throw e;
      unreadable = true;
      console.warn(`No saved file was deleted: an archive may still name it. ${e.message}. Delete ${archive} if nobody needs it.`);
    }
  }
  if (unreadable) return;
  const filesDir = path.join(dir, STORE_FILES.files);
  for (const file of await entriesOf(filesDir)) {
    if (named.has(file)) continue;
    const { mtimeMs } = await fs.stat(path.join(filesDir, file));
    if (Date.parse(now) - mtimeMs > UNNAMED_FILE_MS) await fs.rm(path.join(filesDir, file));
  }
}
