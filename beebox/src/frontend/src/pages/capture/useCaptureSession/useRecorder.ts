/** The capture page's one microphone recorder: open it, stop it, and never leave one running. */

import { useCallback, useEffect, useRef } from "react";
import { ChunkedRecorder, type ChunkCallback } from "../../../lib/audio/recorder";
import { openSavedOrDefault } from "./device-error";

/**
 * Capture-mode recorder timeslice. Shorter than the recorder's 20s default so a
 * crash loses at most ~5s of the in-flight audio tail (Track 5); each chunk is a
 * separate upload keyed by segment+index, so more frequent small uploads are fine.
 */
const CAPTURE_TIMESLICE_MS = 5_000;

interface Recorder {
  /**
   * Record from the saved microphone, or the default one when it is not
   * connected. Null when nothing records: another start is still opening, or
   * Done or leaving the page came while this one waited for permission.
   */
  start: (savedId: string | null, onChunk: ChunkCallback) => Promise<{ savedMissing: boolean } | null>;
  /** Stop, and wait for the last chunk to be handed over. */
  stop: () => Promise<void>;
  /** Whether a microphone that opens from now on may record. */
  allow: (yes: boolean) => void;
}

export function useRecorder(): Recorder {
  const recorderRef = useRef<ChunkedRecorder | null>(null);
  const openingRef = useRef(false);
  const allowedRef = useRef(true);

  const allow = useCallback((yes: boolean) => { allowedRef.current = yes; }, []);
  const stopNow = useCallback(() => {
    recorderRef.current?.stop();
    recorderRef.current = null;
  }, []);
  useEffect(() => {
    allow(true);
    return () => { allow(false); stopNow(); };
  }, [allow, stopNow]);

  const start = useCallback<Recorder["start"]>(async (savedId, onChunk) => {
    if (openingRef.current) return null;
    openingRef.current = true;
    let kept = false;
    try {
      const opened = await openSavedOrDefault(savedId, {
        kind: "microphone",
        open: async (deviceId) => {
          const recorder = new ChunkedRecorder({
            onChunk: (chunk) => { if (kept) onChunk(chunk); },
            deviceId: deviceId ?? undefined,
            timesliceMs: CAPTURE_TIMESLICE_MS,
          });
          await recorder.start();
          recorderRef.current = recorder;
        },
      });
      kept = allowedRef.current;
      if (kept) return opened;
      stopNow();
      return null;
    } finally {
      openingRef.current = false;
    }
  }, [stopNow]);

  const stop = useCallback(async () => {
    await recorderRef.current?.stopAsync();
    recorderRef.current = null;
  }, []);

  return { start, stop, allow };
}
