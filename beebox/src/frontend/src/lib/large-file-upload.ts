/**
 * Upload one large chat attachment in pieces, surviving a connection that
 * comes and goes (`webapp/routes/chat/large-upload.ts`).
 *
 * The box's byte count is the offset: after any trouble this asks the box how
 * much it has and goes on from there. So a piece whose answer was lost costs
 * one question, and a retry after a failure repeats nothing.
 */

import { z } from "zod";
import { CHAT_LARGE_FILE_PIECE_BYTES } from "@shared/chat-upload-limit";
import { withMobileAuth } from "./mobile-auth";
import {
  aborted, ChatFileUploadError, checkReadable, parseAnswer, refusal, sendUploadRequest, uploadedFileSchema, type UploadAnswer, type UploadedFile,
} from "./file-upload";

/**
 * The longest pause between tries, and how many in a row may fail: about ten
 * minutes, which covers a tunnel and a restart of the box. Counted in tries,
 * not on the clock, so a laptop that slept does not wake up to a failure.
 */
const MAX_PAUSE_MS = 10_000;
const MAX_TRIES = 60;

/** The box's side of one upload, kept so a retry continues it. */
export interface LargeUploadSession {
  /** The box's API address when the file was added: the cancel sent on opening another box still has to reach it. */
  readonly apiBase: string;
  uploadId: string | null;
}

const startedSchema = z.object({ uploadId: z.string() });
const receivedSchema = z.object({ received: z.number() });
const stateSchema = z.object({ received: z.number(), file: uploadedFileSchema.nullable() });

function uploadUrl(session: LargeUploadSession, uploadId: string): string {
  return `${session.apiBase}/chat/large-upload/${uploadId}`;
}

const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** Trouble on the way to the box, which ends by itself. */
function willPass(error: unknown): boolean {
  if (!(error instanceof ChatFileUploadError)) return false;
  return error.kind === "network" || error.kind === "stalled" || error.kind === "no-answer"
    || (error.status !== null && GATEWAY_STATUSES.has(error.status));
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const handleAbort = (): void => { clearTimeout(timer); reject(aborted()); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", handleAbort); resolve(); }, ms);
    signal.addEventListener("abort", handleAbort, { once: true });
  });
}

function accepted(answer: UploadAnswer): UploadAnswer {
  if (answer.status < 200 || answer.status >= 300) throw refusal(answer);
  return answer;
}

export async function uploadLargeChatFile(file: File, opts: {
  session: LargeUploadSession;
  signal: AbortSignal;
  /** Bytes the box has or is receiving. Called only when that moves. */
  onSent: (bytes: number) => void;
  /** The connection dropped; this goes on by itself. */
  onWaiting: () => void;
}): Promise<UploadedFile> {
  const { session, signal } = opts;
  let tries = 0;
  for (;;) {
    try {
      // Before every try: a file changed or removed since it was picked fails
      // inside a request as a "network error", which would be tried for ever.
      await checkReadable(file, signal);
      session.uploadId ??= await start(file, opts);
      const url = uploadUrl(session, session.uploadId);
      const state = async () => parseAnswer(stateSchema, accepted(await sendUploadRequest({ method: "GET", url, body: null, signal })));
      let { received } = await state();
      while (received < file.size) {
        received = await sendPiece(file, { ...opts, url, offset: received });
        tries = 0;
        opts.onSent(received);
      }
      const { file: landed } = await state();
      if (landed !== null) return landed;
      throw new ChatFileUploadError({ kind: "malformed", message: "The box did not keep the whole file." });
    } catch (e) {
      tries += 1;
      if (!willPass(e) || tries > MAX_TRIES) throw e;
      opts.onWaiting();
      await pause(Math.min(1000 * 2 ** (tries - 1), MAX_PAUSE_MS), signal);
    }
  }
}

async function start(file: File, { session, signal }: { session: LargeUploadSession; signal: AbortSignal }): Promise<string> {
  const answer = await sendUploadRequest({
    method: "POST", url: `${session.apiBase}/chat/large-upload`, signal, contentType: "application/json",
    body: JSON.stringify({ name: file.name, size: file.size, mimetype: file.type === "" ? "application/octet-stream" : file.type }),
  });
  return parseAnswer(startedSchema, accepted(answer)).uploadId;
}

/** Send the piece at `offset`; returns how much the box has now. */
async function sendPiece(file: File, opts: { url: string; offset: number; signal: AbortSignal; onSent: (bytes: number) => void }): Promise<number> {
  const { offset } = opts;
  const piece = file.slice(offset, offset + CHAT_LARGE_FILE_PIECE_BYTES);
  const answer = await sendUploadRequest({
    method: "PUT", url: `${opts.url}?offset=${String(offset)}`, body: piece, contentType: "application/octet-stream", signal: opts.signal,
    onSent: (loaded) => { opts.onSent(offset + Math.min(loaded, piece.size)); },
  });
  // The box has a different amount than we thought: an earlier piece landed
  // without its answer reaching us. Go on from what it has.
  return parseAnswer(receivedSchema, answer.status === 409 ? answer : accepted(answer)).received;
}

/** Tell the box to drop it. If that does not arrive, the weekly sweep does. */
export function discardLargeUpload(session: LargeUploadSession): void {
  if (session.uploadId === null) return;
  fetch(uploadUrl(session, session.uploadId), withMobileAuth({ method: "DELETE", keepalive: true })).catch((e: unknown) => {
    console.debug("[chat] Could not cancel a large upload on the box:", e);
  });
}
