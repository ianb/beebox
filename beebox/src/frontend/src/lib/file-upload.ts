/**
 * Upload helper for chat file attachments — the producer behind an inline
 * `[file#N]`.
 *
 * A file routed inline (`components/chat/file-routing.ts`) is POSTed multipart
 * to `/api/chat/upload-file` *before* the message is sent. The server writes it
 * to `<boxRoot>/_tmp/` and returns the box-relative path; the composer inserts a
 * `[file#N]` token at the cursor and emits a sibling `<attachments>` block
 * mapping each token to its path on send. So the file never rides in the
 * `/chat/send` body the way an inline photo does — only its path does.
 *
 * The native iOS composer uploads to the same route (`Services/ChatAPI.swift`).
 */

import { z } from "zod";
import { getApiBase } from "../api";
import { withMobileAuth } from "./mobile-auth";
import { assertReadable } from "./file-readable";
import { startStallWatch } from "./stall-watch";
import { isRecord } from "@shared/is-record";
import { CHAT_UPLOAD_CLIENT_MAX_BYTES, CHAT_UPLOAD_LIMIT_SENTENCE } from "@shared/chat-upload-limit";

/** Server response shape of POST /api/chat/upload-file (see routes/chat-uploads.ts). */
export const uploadedFileSchema = z.object({
  /** Path relative to box root, e.g. "_tmp/2026-04-27T15-30-12-987Z_report.pdf". */
  path: z.string(),
  originalName: z.string(),
  size: z.number(),
  mimetype: z.string(),
});

export type UploadedFile = z.infer<typeof uploadedFileSchema>;

/** No byte has moved for this long: the transfer is stuck, not slow. */
const STALL_WINDOW_MS = 30_000;
/**
 * How long the wait may last when no progress can be seen: the first read of
 * the file (it may have to come down from cloud storage), and the box's answer
 * after the last byte left (a proxy forwards the file, the box converts a HEIC).
 */
const SILENT_WINDOW_MS = 120_000;

export type ChatUploadFailureKind =
  | "too-large" | "unreadable" | "read-stalled" | "stalled" | "no-answer"
  | "network" | "aborted" | "no-room" | "refused" | "server" | "malformed";

/** An upload that did not land. `message` is written for the person whose file it is. */
export class ChatFileUploadError extends Error {
  readonly kind: ChatUploadFailureKind;
  /** Whether sending the same file again would fail the same way. */
  readonly final: boolean;
  /** The HTTP status, when the box or a proxy answered with one. */
  readonly status: number | null;
  constructor(opts: { kind: ChatUploadFailureKind; message: string; final?: boolean; status?: number; cause?: unknown }) {
    super(opts.message, { cause: opts.cause });
    this.name = "ChatFileUploadError";
    this.kind = opts.kind;
    this.final = opts.final ?? false;
    this.status = opts.status ?? null;
  }
}

function tooLarge(): ChatFileUploadError {
  return new ChatFileUploadError({ kind: "too-large", message: `This file is too large. ${CHAT_UPLOAD_LIMIT_SENTENCE}`, final: true });
}

/** Refusals that can end without the file changing: access given back, a quieter box. */
const PASSING_REFUSALS = new Set([403, 408, 429]);

/** What a non-2xx answer means. The body is the route's `{error}`, or a proxy's error page. */
export function refusal({ status, responseText }: UploadAnswer): ChatFileUploadError {
  if (status === 413) return tooLarge();
  if (status === 401) {
    return new ChatFileUploadError({ kind: "refused", message: "You are signed out. Sign in again, then retry." });
  }
  if (status === 507) return new ChatFileUploadError({ kind: "no-room", message: "The box does not have room for this file." });
  if (status < 400 || status >= 500) {
    return new ChatFileUploadError({ kind: "server", status, message: `The box could not take the file (error ${String(status)}).` });
  }
  let detail = `error ${String(status)}`;
  try {
    const body: unknown = JSON.parse(responseText);
    if (isRecord(body) && typeof body.error === "string") detail = body.error;
  } catch (_e) { /* ignore: a proxy's error page is not JSON; the status is the reason */ }
  return new ChatFileUploadError({ kind: "refused", message: `The box refused the file: ${detail}`, final: !PASSING_REFUSALS.has(status) });
}

/**
 * Upload one file, reporting progress as it goes. Rejects with a
 * {@link ChatFileUploadError}, always: an upload that stops is ended here, so a
 * chip never shows "uploading" for a file that is going nowhere.
 */
export async function uploadChatFile(file: File, opts: {
  /** Fraction moved, 0–1. Called with 0 at least once, before any bytes go. */
  onProgress: (fraction: number) => void;
  /** The message's upload batch: every attachment of one message lands in `_tmp/chat/<batch>/`. */
  batch: string;
  /** Aborted when the attachment is removed. */
  signal: AbortSignal;
}): Promise<UploadedFile> {
  if (file.size > CHAT_UPLOAD_CLIENT_MAX_BYTES) throw tooLarge();
  // A file that can't be read fails inside the transfer as a "network error";
  // check first so the chip can say what actually happened.
  await checkReadable(file, opts.signal);
  return transfer(file, opts);
}

export function aborted(): ChatFileUploadError {
  return new ChatFileUploadError({ kind: "aborted", message: "The upload was interrupted." });
}

/** {@link assertReadable}, ended by an abort or by a read that never answers. */
export function checkReadable(file: File, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(aborted()); return; }
    const watch = startStallWatch({
      windowMs: SILENT_WINDOW_MS,
      onStall: () => { finish(() => { reject(new ChatFileUploadError({ kind: "read-stalled", message: "This device did not hand over the file." })); }); },
    });
    const handleAbort = (): void => { finish(() => { reject(aborted()); }); };
    const read = new AbortController();
    const finish = (outcome: () => void): void => {
      watch.stop();
      read.abort();
      signal.removeEventListener("abort", handleAbort);
      outcome();
    };
    signal.addEventListener("abort", handleAbort);
    assertReadable(file, { name: file.name, signal: read.signal }).then(
      () => { finish(resolve); },
      (cause: unknown) => {
        finish(() => {
          reject(new ChatFileUploadError({ kind: "unreadable", message: "Can't read this file. Remove it and pick it again.", final: true, cause }));
        });
      },
    );
  });
}

async function transfer(file: File, opts: { onProgress: (fraction: number) => void; batch: string; signal: AbortSignal }): Promise<UploadedFile> {
  const { onProgress, batch, signal } = opts;
  const form = new FormData();
  // Text fields BEFORE the file part: the route reads them off the file
  // stream, and only sees what arrived ahead of it.
  form.append("batch", batch);
  form.append("file", file, file.name);
  onProgress(0);
  const answer = await sendUploadRequest({
    method: "POST", url: `${getApiBase()}/chat/upload-file`, body: form, signal,
    onSent: (loaded, total) => { if (total !== null) onProgress(loaded / total); },
  });
  if (answer.status < 200 || answer.status >= 300) throw refusal(answer);
  const parsed = parseAnswer(uploadedFileSchema, answer);
  onProgress(1);
  return parsed;
}

export interface UploadAnswer {
  status: number;
  responseText: string;
}

/**
 * One request to the box that always ends: with the box's answer, whatever its
 * status, or with a {@link ChatFileUploadError}.
 *
 * `XMLHttpRequest` rather than `fetch`: only the former reports upload
 * progress, and a file attachment that shows no sign of moving is
 * indistinguishable from a hung one (the composer renders this as the chip's
 * progress bar).
 */
export function sendUploadRequest(opts: {
  method: "GET" | "POST" | "PUT";
  url: string;
  body: FormData | Blob | string | null;
  contentType?: string;
  signal: AbortSignal;
  /** Bytes sent so far, and the total once it is known. */
  onSent?: (loaded: number, total: number | null) => void;
}): Promise<UploadAnswer> {
  const { method, body, signal } = opts;
  const init = withMobileAuth({ method });
  return new Promise<UploadAnswer>((resolve, reject) => {
    if (signal.aborted) { reject(aborted()); return; }
    const xhr = new XMLHttpRequest();
    let settled = false;
    let bodySent = false;
    let loaded = 0;
    const settle = (outcome: () => void): void => {
      if (settled) return;
      settled = true;
      watch.stop();
      signal.removeEventListener("abort", handleAbort);
      outcome();
    };
    const fail = (error: ChatFileUploadError): void => { settle(() => { reject(error); }); };
    const handleAbort = (): void => { fail(aborted()); xhr.abort(); };
    const watch = startStallWatch({
      windowMs: STALL_WINDOW_MS,
      onStall: () => {
        fail(bodySent
          ? new ChatFileUploadError({ kind: "no-answer", message: "The file was sent, but the box did not answer." })
          : new ChatFileUploadError({ kind: "stalled", message: "The upload stopped moving." }));
        xhr.abort();
      },
    });
    signal.addEventListener("abort", handleAbort);

    xhr.open(method, opts.url);
    // `withMobileAuth` decorates a fetch init; carry whatever headers it added
    // (the paired-device token) onto the equivalent XHR.
    for (const [name, value] of new Headers(init.headers).entries()) {
      xhr.setRequestHeader(name, value);
    }
    if (opts.contentType !== undefined) xhr.setRequestHeader("Content-Type", opts.contentType);
    xhr.upload.onprogress = (e) => {
      if (e.loaded > loaded) {
        loaded = e.loaded;
        watch.touch();
      }
      opts.onSent?.(e.loaded, e.lengthComputable && e.total > 0 ? e.total : null);
    };
    xhr.upload.onload = () => {
      bodySent = true;
      watch.touch(SILENT_WINDOW_MS);
    };
    xhr.onerror = () => { fail(new ChatFileUploadError({ kind: "network", message: "The connection dropped during the upload." })); };
    // Our own aborts have settled by now; this is the page navigating away.
    xhr.onabort = () => { fail(aborted()); };
    xhr.onload = () => { settle(() => { resolve({ status: xhr.status, responseText: xhr.responseText }); }); };
    xhr.send(body);
  });
}

/** The body as `schema` describes it, or a failure when it is something else (a login page, say). */
export function parseAnswer<T>(schema: z.ZodType<T>, { responseText }: UploadAnswer): T {
  try {
    return schema.parse(JSON.parse(responseText));
  } catch (cause) {
    throw new ChatFileUploadError({ kind: "malformed", message: "The box's answer could not be read.", cause });
  }
}
