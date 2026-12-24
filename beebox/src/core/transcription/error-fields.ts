/** The `transcription-error:` frontmatter entry a failed transcription leaves on an audio card. */

import { isRecord } from "../../shared/is-record.js";
import { errorMessage } from "../../shared/error-guards.js";
import type { TranscriptionError } from "./dispatch/core.js";

interface TranscriptionErrorFields {
  permanent: boolean;
  code?: string;
  "attempted-at": string;
  message: string;
}

/** Structural shape of a `TranscriptionError`: permanent flag plus a message. */
interface TranscriptionErrorLike {
  permanent: boolean;
  code?: string;
  message: string;
}

function isTranscriptionErrorShape(error: unknown): error is TranscriptionError {
  return error instanceof Error && isRecord(error) && typeof error.permanent === "boolean";
}

/**
 * The entry for a failed attempt. A `TranscriptionError` carries whether
 * retrying can help; any other error is treated as retryable.
 */
export function transcriptionErrorFields(error: unknown, attemptedAt: string): TranscriptionErrorFields {
  const transcriptionError: TranscriptionErrorLike = isTranscriptionErrorShape(error)
    ? error
    : { permanent: false, message: errorMessage(error) };
  return {
    permanent: transcriptionError.permanent,
    ...(transcriptionError.code !== undefined && { code: transcriptionError.code }),
    "attempted-at": attemptedAt,
    message: transcriptionError.message,
  };
}
