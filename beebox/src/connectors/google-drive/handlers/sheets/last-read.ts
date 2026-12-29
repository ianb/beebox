/**
 * Whether a spreadsheet needs reading again.
 *
 * The Sheets API allows 60 reads a minute, and one spreadsheet costs one read
 * plus two per tab, so a sync reads only what changed. `FileState.extra.lastRead`
 * holds a hash of what the last read was made from and when it was made.
 *
 * `modifiedTime` does not move when a formula such as `TODAY()` or
 * `IMPORTRANGE()` recalculates, so an unchanged spreadsheet is still read
 * again 6 to 12 hours later. The age is fixed per file by its Drive id, which
 * keeps spreadsheets read on one pass from all coming due on one later pass.
 */

import { z } from "zod";
import { contentHash } from "../../../../lib/content-hash.js";
import type { DriveComment, DriveFile } from "../../../../services/google-drive/core.js";
import type { FileState } from "../../types.js";

const MIN_AGE_MS = 6 * 60 * 60_000;
const SPREAD_MS = 6 * 60 * 60_000;
const LAST_READ = "lastRead";

const lastReadSchema = z.object({ key: z.string(), at: z.iso.datetime() });

/** What a read depends on: Drive's metadata, the comments, and the card as it is on disk. */
export function readKey(input: { file: DriveFile; comments: DriveComment[]; cardText: string }): string {
  const { file, comments, cardText } = input;
  return contentHash(JSON.stringify([
    file.name, file.modifiedTime, file.webViewLink ?? null, file.owners?.[0]?.emailAddress ?? null, comments, cardText,
  ]));
}

/** How long a read of this file stays good while nothing changes. */
export function maxReadAgeMs(driveId: string): number {
  let sum = 0;
  for (const char of driveId) sum = (sum * 31 + (char.codePointAt(0) ?? 0)) % 1009;
  return MIN_AGE_MS + Math.floor((sum / 1009) * SPREAD_MS);
}

export function isReadCurrent(state: FileState, opts: { key: string; driveId: string; now: Date }): boolean {
  const last = lastReadSchema.safeParse(state.extra[LAST_READ]);
  if (!last.success || last.data.key !== opts.key) return false;
  const age = opts.now.getTime() - Date.parse(last.data.at);
  return age >= 0 && age < maxReadAgeMs(opts.driveId);
}

export function recordRead(state: FileState, opts: { key: string; now: Date }): void {
  state.extra[LAST_READ] = { key: opts.key, at: opts.now.toISOString() };
}

/** The next pull must read: a push just changed the spreadsheet. */
export function forgetRead(state: FileState): void {
  delete state.extra[LAST_READ];
}
