/**
 * A chat attachment over 50 MB, uploaded in pieces (`core/chat/large-upload.ts`).
 *
 * POST   /api/chat/large-upload                     - start: `{name, size, mimetype}` → `{uploadId}`
 * PUT    /api/chat/large-upload/:uploadId?offset=N  - one piece, `application/octet-stream` → `{received}`
 * GET    /api/chat/large-upload/:uploadId           - `{received, file}`; `file` once complete
 * DELETE /api/chat/large-upload/:uploadId           - cancel
 *
 * Raw routes, all four: a piece is a byte transport, and the others share its
 * owner check and its address. Opening another box stops the upload, and the
 * cancel has to reach the box it started on: the client pins that address,
 * which the tRPC client (whose URL follows the page) cannot do.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  appendToLargeUpload, cancelLargeUpload, largeUploadState, NoRoomForUploadError, startLargeUpload, type UploadRef,
} from "../../../core/chat/large-upload.js";
import { CHAT_LARGE_FILE_LIMIT_SENTENCE, CHAT_LARGE_FILE_MAX_BYTES, CHAT_LARGE_FILE_PIECE_BYTES } from "../../../shared/chat-upload-limit.js";
import { resolveCaptureRequestOwner } from "../capture-request-owner.js";
import { sanitizeFilename } from "./uploads.js";

const startSchema = z.object({
  name: z.string().max(1000),
  size: z.number().int().positive(),
  mimetype: z.string().max(200),
});
const paramsSchema = z.object({ uploadId: z.uuid() });
const pieceQuerySchema = z.object({ offset: z.coerce.number().int().nonnegative() });

const REFUSED_OWNER = {
  "unauthenticated": { status: 401, error: "Not authenticated" },
  "auth-store-unavailable": { status: 503, error: "Authentication temporarily unavailable" },
  "ownerless-mobile": { status: 403, error: "This paired device predates mobile identity. Re-pair it before uploading." },
} as const;

/** Runs `work` for the signed-in person, answering for them when there is none or the disk is full. */
async function forOwner(
  { boxRoot, request, reply }: { boxRoot: string; request: FastifyRequest; reply: FastifyReply },
  work: (owner: string | null) => Promise<unknown>,
): Promise<unknown> {
  const owner = await resolveCaptureRequestOwner({ boxRoot, request });
  if (owner.status !== "ok") {
    const refused = REFUSED_OWNER[owner.status];
    return reply.status(refused.status).send({ error: refused.error });
  }
  try {
    return await work(owner.email);
  } catch (e) {
    if (!(e instanceof NoRoomForUploadError)) throw e;
    console.warn("[chat] Large upload refused: not enough free disk space");
    return reply.status(507).send({ error: e.message });
  }
}

export function registerLargeUploadRoutes({ server, boxRoot }: { server: FastifyInstance; boxRoot: string }): void {
  if (!server.hasContentTypeParser("application/octet-stream")) {
    server.addContentTypeParser("application/octet-stream", { parseAs: "buffer" }, async (_request: FastifyRequest, body: Buffer) => body);
  }

  /** The upload a request names, or null after answering 404. */
  const refOf = (request: FastifyRequest, owner: string | null): UploadRef | null => {
    const params = paramsSchema.safeParse(request.params);
    return params.success ? { boxRoot, uploadId: params.data.uploadId, owner } : null;
  };
  const missing = (reply: FastifyReply) => reply.status(404).send({ error: "The box no longer has this upload." });

  server.post("/api/chat/large-upload", (request, reply) => forOwner({ boxRoot, request, reply }, async (owner) => {
    const body = startSchema.safeParse(request.body);
    if (!body.success) return reply.status(400).send({ error: "Invalid upload" });
    const { name, size, mimetype } = body.data;
    if (size > CHAT_LARGE_FILE_MAX_BYTES) {
      return reply.status(413).send({ error: `This file is too large. ${CHAT_LARGE_FILE_LIMIT_SENTENCE}` });
    }
    const originalName = name === "" ? "upload" : name;
    const uploadId = await startLargeUpload({
      boxRoot, record: { owner, originalName, storedName: sanitizeFilename(originalName), size, mimetype },
    });
    return { uploadId };
  }));

  server.put("/api/chat/large-upload/:uploadId", { bodyLimit: CHAT_LARGE_FILE_PIECE_BYTES }, (request, reply) => forOwner({ boxRoot, request, reply }, async (owner) => {
    const ref = refOf(request, owner);
    const query = pieceQuerySchema.safeParse(request.query);
    if (ref === null) return missing(reply);
    if (!query.success || !Buffer.isBuffer(request.body)) return reply.status(400).send({ error: "Invalid piece" });
    const outcome = await appendToLargeUpload(ref, { offset: query.data.offset, bytes: request.body });
    switch (outcome.status) {
      case "appended": return { received: outcome.received };
      case "wrong-offset": return reply.status(409).send({ error: "The file continues elsewhere.", received: outcome.received });
      case "past-the-end": return reply.status(400).send({ error: "The file is longer than it said." });
      case "missing": return missing(reply);
    }
  }));

  server.get("/api/chat/large-upload/:uploadId", (request, reply) => forOwner({ boxRoot, request, reply }, async (owner) => {
    const ref = refOf(request, owner);
    return (ref === null ? null : await largeUploadState(ref)) ?? missing(reply);
  }));

  server.delete("/api/chat/large-upload/:uploadId", (request, reply) => forOwner({ boxRoot, request, reply }, async (owner) => {
    const ref = refOf(request, owner);
    if (ref === null || !await cancelLargeUpload(ref)) return missing(reply);
    return { ok: true };
  }));
}
