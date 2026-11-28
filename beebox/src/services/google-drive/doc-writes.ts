/**
 * The Drive and Docs API writes a per-tab push needs (plan:gdoc-tabs,
 * Track 5): import Markdown into a scratch doc, delete it, and apply a
 * revision-conditional `documents.batchUpdate`.
 *
 * Writing one tab needs the Docs API: Drive's Markdown import replaces the
 * whole document. The `drive` scope the box already holds is enough for
 * `batchUpdate` (verified live 2026-11-26).
 */

import { HTTPError, type KyInstance } from "ky";
import type { DriveFile } from "./types.js";
import { validateResponse } from "../connector-response.js";
import { z } from "zod";

/** The app property that marks a scratch import doc. */
export const SCRATCH_PROPERTY = { key: "bbxScratch", value: "1" } as const;

/** Whether a Drive file is a scratch import doc. */
export function isScratchDocument(file: Pick<DriveFile, "appProperties">): boolean {
  return file.appProperties?.[SCRATCH_PROPERTY.key] === SCRATCH_PROPERTY.value;
}

/** The doc changed since the revision a batch was conditioned on; nothing was written. */
export class RevisionMismatchError extends Error {
  constructor(options: { fileId: string; requiredRevisionId: string }) {
    super(`Google Doc ${options.fileId} changed since revision ${options.requiredRevisionId}; the batch was not applied`);
    this.name = "RevisionMismatchError";
  }
}

const createdFileSchema = z.object({ id: z.string() });
const scratchListSchema = z.object({
  files: z.array(z.object({ id: z.string() })).optional(),
  nextPageToken: z.string().optional(),
});

export async function importMarkdownAsDocument(
  uploadApi: KyInstance,
  opts: { name: string; markdown: string },
): Promise<string> {
  const boundary = `bbx-${crypto.randomUUID()}`;
  const metadata = {
    name: opts.name,
    mimeType: "application/vnd.google-apps.document",
    appProperties: { [SCRATCH_PROPERTY.key]: SCRATCH_PROPERTY.value },
  };
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${opts.markdown}\r\n--${boundary}--`;
  const data: unknown = await uploadApi
    .post("files", {
      searchParams: { uploadType: "multipart", fields: "id" },
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    })
    .json();
  validateResponse(data, { schema: createdFileSchema, service: "drive", operation: "importMarkdownAsDocument" });
  return createdFileSchema.parse(data).id;
}

export async function listScratchDocuments(driveApi: KyInstance, before: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const searchParams: Record<string, string> = {
      q:
        `appProperties has { key='${SCRATCH_PROPERTY.key}' and value='${SCRATCH_PROPERTY.value}' } ` +
        `and modifiedTime < '${before}' and trashed = false`,
      fields: "nextPageToken,files(id)",
      pageSize: "100",
    };
    if (pageToken !== undefined) searchParams["pageToken"] = pageToken;
    const data: unknown = await driveApi.get("files", { searchParams }).json();
    validateResponse(data, { schema: scratchListSchema, service: "drive", operation: "listScratchDocuments" });
    const page = scratchListSchema.parse(data);
    ids.push(...(page.files ?? []).map((file) => file.id));
    pageToken = page.nextPageToken;
  } while (pageToken !== undefined);
  return ids;
}

export async function batchUpdateDocument(
  docsApi: KyInstance,
  opts: { fileId: string; requests: unknown[]; requiredRevisionId: string },
): Promise<void> {
  try {
    await docsApi.post(`documents/${encodeURIComponent(opts.fileId)}:batchUpdate`, {
      json: { requests: opts.requests, writeControl: { requiredRevisionId: opts.requiredRevisionId } },
    });
  } catch (e) {
    // A stale revision is a 400 INVALID_ARGUMENT whose message says so
    // ("The required revision ID '…' does not match the latest"), measured
    // live; any other 400 is a malformed request and stays an error.
    if (e instanceof HTTPError && e.response.status === 400) {
      const text = await e.response.clone().text();
      if (text.includes("does not match the latest")) {
        throw new RevisionMismatchError({ fileId: opts.fileId, requiredRevisionId: opts.requiredRevisionId });
      }
    }
    throw e;
  }
}
