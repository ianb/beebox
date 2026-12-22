/**
 * How large one file attached to a chat message may be.
 *
 * Mirrored in `deploy/nginx/beebox.conf` (`client_max_body_size`) and in the
 * iOS app (`ChatUploadLimits.maximumFileBytes`); see `docs/mobile-contract.md` §8.
 */
import { humanBytes } from "./human-bytes.js";

/** The largest file `POST /api/chat/upload-file` accepts. */
export const CHAT_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;

/**
 * The largest file the web composer sends. nginx applies the same 50 MB to the
 * whole request, so the multipart framing around the file (boundaries, the
 * file's name, the batch id) has to fit too.
 */
export const CHAT_UPLOAD_CLIENT_MAX_BYTES = CHAT_UPLOAD_MAX_BYTES - 16 * 1024;

/** The sentence that names the limit, wherever a file is refused for its size. */
export const CHAT_UPLOAD_LIMIT_SENTENCE = `The limit is ${humanBytes(CHAT_UPLOAD_MAX_BYTES)} per file.`;

/**
 * The largest file the web composer sends after asking. A file over
 * {@link CHAT_UPLOAD_CLIENT_MAX_BYTES} goes in pieces, so no single request
 * nears the limits above (`webapp/routes/chat/large-upload.ts`).
 */
export const CHAT_LARGE_FILE_MAX_BYTES = 1024 * 1024 * 1024;

/** The largest piece of such a file one request carries. */
export const CHAT_LARGE_FILE_PIECE_BYTES = 8 * 1024 * 1024;

export const CHAT_LARGE_FILE_LIMIT_SENTENCE = `The limit is ${humanBytes(CHAT_LARGE_FILE_MAX_BYTES)} per file.`;
