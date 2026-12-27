/**
 * Choose between streaming and buffered playback from the server's own
 * `Content-Type`.
 *
 * The TTS backends disagree about container: OpenAI returns `audio/mpeg`,
 * while Gemini returns raw PCM that the server wraps as `audio/wav`
 * (`services/tts.ts`). MediaSource plays the first and supports no WAV type at
 * all — and appending WAV to a source buffer opened as `audio/mpeg` does not
 * fail at `addSourceBuffer`. The element errors later with
 * MEDIA_ERR_SRC_NOT_SUPPORTED, so the utterance is simply lost.
 *
 * A blob plays either one, so anything unstreamable is buffered whole instead.
 */
import { playAudioBlob, type Playback } from "../context";
import { playAudioStream } from "./stream-playback";

/** The media type from a `Content-Type` header, keeping only the `codecs`
 *  parameter — the one `MediaSource.isTypeSupported` accepts. */
export function mediaTypeOf(header: string | null): string | null {
  if (header === null) return null;
  const parts = header.split(";").map((part) => part.trim()).filter((part) => part !== "");
  const essence = parts[0];
  if (essence === undefined) return null;
  const codecs = parts.slice(1).find((part) => part.toLowerCase().startsWith("codecs="));
  return codecs === undefined ? essence : `${essence}; ${codecs}`;
}

export interface AudioPlayback {
  stop: () => void;
  finished: Promise<void>;
  /** The complete audio, or `null` when the download did not finish. */
  buffer: Promise<ArrayBuffer | null>;
}

/** Play a response body, streaming when its type allows and buffering when not. */
export function playAudioResponse(
  body: ReadableStream<Uint8Array>,
  opts: { contentType: string | null; label: string; onPlaying?: (() => void) | undefined },
): AudioPlayback {
  const { contentType, ...playOpts } = opts;
  if (contentType !== null && MediaSource.isTypeSupported(contentType)) {
    return playAudioStream(body, { ...playOpts, mimeType: contentType });
  }
  // Stop before the download ends cancels it, as the streaming path does.
  const download = new AbortController();
  const downloaded = new Response(
    body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal: download.signal }),
  ).arrayBuffer();
  const stopped = new Promise<void>((resolve) => {
    download.signal.addEventListener("abort", () => { resolve(); }, { once: true });
  });
  let playing: Playback | null = null;
  const played = downloaded.then(async (full) => {
    // Stop can land after the last byte and before this runs.
    if (download.signal.aborted) return;
    playing = playAudioBlob(full, {
      ...playOpts,
      ...(contentType === null ? {} : { mimeType: contentType }),
    });
    await playing.finished;
  });
  return {
    stop: () => {
      if (playing === null) download.abort();
      else playing.stop();
    },
    finished: Promise.race([played, stopped]),
    buffer: downloaded.then((full) => full, () => null),
  };
}
