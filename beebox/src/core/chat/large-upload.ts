/**
 * One large file on its way into the box, in pieces.
 *
 * Each upload is a directory of its own, `_tmp/chat/<uploadId>/`, holding the
 * file under its own name and `.upload.json`. The file's size on disk is the
 * only progress record, and the file is complete when that equals the declared
 * size: there is no publish step to lose or repeat. The sweep removes the
 * directory whole a week after its last byte (`core/housekeeping.ts`), which
 * also covers an upload nobody finished.
 */

import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { chatUploadBatchesDir } from "../../lib/box-tmp.js";
import { errnoCode } from "../../shared/error-guards.js";
import { releaseStagingLock, withStagingLock } from "../capture/staging-store/core.js";

const RECORD_FILE = ".upload.json";

/** An upload never takes the disk below this: the box needs room to work. */
const FREE_SPACE_FLOOR_BYTES = 2 * 1024 ** 3;

const recordSchema = z.object({
  /** Who started it (null in open access). Nobody else may read or extend it. */
  owner: z.string().nullable(),
  originalName: z.string(),
  storedName: z.string(),
  size: z.number(),
  mimetype: z.string(),
});
type UploadRecord = z.infer<typeof recordSchema>;

export interface LargeUploadState {
  received: number;
  /** Set once every byte is here. */
  file: { path: string; originalName: string; size: number; mimetype: string } | null;
}

export class NoRoomForUploadError extends Error {
  constructor(cause?: unknown) {
    super("The box does not have room for this file.", { cause });
    this.name = "NoRoomForUploadError";
  }
}

export type FreeBytes = (dir: string) => Promise<number>;

const diskFreeBytes: FreeBytes = async (dir) => {
  const stats = await fs.statfs(dir);
  return stats.bavail * stats.bsize;
};

async function requireRoom(opts: { dir: string; incoming: number; freeBytes: FreeBytes | undefined }): Promise<void> {
  const free = await (opts.freeBytes ?? diskFreeBytes)(opts.dir);
  if (free - opts.incoming < FREE_SPACE_FLOOR_BYTES) throw new NoRoomForUploadError();
}

/** `storedName` is a safe basename; `boxRoot`'s `_tmp/chat/` is made if needed. */
export async function startLargeUpload(opts: { boxRoot: string; record: UploadRecord; freeBytes?: FreeBytes }): Promise<string> {
  const parent = chatUploadBatchesDir(opts.boxRoot);
  await fs.mkdir(parent, { recursive: true });
  await requireRoom({ dir: parent, incoming: opts.record.size, freeBytes: opts.freeBytes });
  const uploadId = randomUUID();
  const dir = path.join(parent, uploadId);
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, opts.record.storedName), "");
  await fs.writeFile(path.join(dir, RECORD_FILE), JSON.stringify(opts.record));
  return uploadId;
}

export interface UploadRef {
  boxRoot: string;
  /** A UUID; the caller has checked its form, so it is never a path. */
  uploadId: string;
  owner: string | null;
}

interface OpenUpload {
  record: UploadRecord;
  filePath: string;
  received: number;
}

/** Null when there is no such upload, or it is someone else's. */
async function openUpload(ref: UploadRef): Promise<OpenUpload | null> {
  const dir = path.join(chatUploadBatchesDir(ref.boxRoot), ref.uploadId);
  try {
    const record = recordSchema.parse(JSON.parse(await fs.readFile(path.join(dir, RECORD_FILE), "utf8")));
    if (record.owner !== ref.owner) return null;
    const filePath = path.join(dir, record.storedName);
    return { record, filePath, received: (await fs.stat(filePath)).size };
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

export async function largeUploadState(ref: UploadRef): Promise<LargeUploadState | null> {
  const upload = await openUpload(ref);
  if (upload === null) return null;
  const { record, filePath, received } = upload;
  const { originalName, size, mimetype } = record;
  return {
    received,
    file: received === size ? { path: path.relative(ref.boxRoot, filePath), originalName, size, mimetype } : null,
  };
}

export type AppendOutcome =
  | { status: "appended" | "wrong-offset"; received: number }
  | { status: "past-the-end" }
  | { status: "missing" };

/**
 * Add `bytes` at `offset`, which must be where the file ends now. A piece sent
 * twice, because the first answer was lost, is therefore never added twice.
 */
export function appendToLargeUpload(ref: UploadRef, piece: { offset: number; bytes: Buffer; freeBytes?: FreeBytes }): Promise<AppendOutcome> {
  return withStagingLock(ref.uploadId, async (): Promise<AppendOutcome> => {
    const upload = await openUpload(ref);
    if (upload === null) return { status: "missing" };
    if (piece.offset !== upload.received) return { status: "wrong-offset", received: upload.received };
    const received = upload.received + piece.bytes.length;
    if (received > upload.record.size) return { status: "past-the-end" };
    // Again here, because several uploads can pass the check at the start together.
    await requireRoom({ dir: path.dirname(upload.filePath), incoming: piece.bytes.length, freeBytes: piece.freeBytes });
    try {
      await fs.appendFile(upload.filePath, piece.bytes);
    } catch (e) {
      if (errnoCode(e) === "ENOSPC") throw new NoRoomForUploadError(e);
      throw e;
    }
    return { status: "appended", received };
  });
}

/** Remove the upload and what has arrived of it. False when there is none of this owner's. */
export function cancelLargeUpload(ref: UploadRef): Promise<boolean> {
  return withStagingLock(ref.uploadId, async () => {
    const upload = await openUpload(ref);
    if (upload === null) return false;
    await fs.rm(path.dirname(upload.filePath), { recursive: true, force: true });
    // Only now: with the upload gone, a piece still queued finds nothing to add
    // to. Dropping the lock of a live upload would let two pieces in at once.
    releaseStagingLock(ref.uploadId);
    return true;
  });
}
