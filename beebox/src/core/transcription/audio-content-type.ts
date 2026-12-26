/**
 * Audio filename extension → the MIME type a transcription upload declares.
 * One table for every provider arm, so a recording is not read as two formats
 * depending on the route. `openrouter.ts` derives its format tokens from these
 * keys; `gemini.ts` adds the two extensions only it takes.
 */
export const AUDIO_CONTENT_TYPES = {
  webm: "audio/webm",
  mp3: "audio/mpeg",
  m4a: "audio/m4a",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
} as const;

const CONTENT_TYPE_BY_EXTENSION: ReadonlyMap<string, string> = new Map(Object.entries(AUDIO_CONTENT_TYPES));

/** The type for a lowercase extension; `audio/webm`, the browser recorder's format, for any other. */
export function audioContentType(ext: string | undefined): string {
  return CONTENT_TYPE_BY_EXTENSION.get(ext ?? "") ?? "audio/webm";
}
