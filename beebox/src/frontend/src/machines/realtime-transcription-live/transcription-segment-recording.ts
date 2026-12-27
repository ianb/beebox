/**
 * One segment's staged recording and who owes its ending. Until
 * {@link SegmentRecording.handOff} the actor does: it discards a canceled or
 * empty one and keeps one with audio, sealed without HQ.
 */

import { startStagedRecording, type StagedRecording } from "../../lib/audio/voice-stager";
import { enqueueChunk, enqueueCreate, enqueueDiscard, enqueueFinalize } from "../../lib/audio/voice-staging-queue/queue";

const VOICE_STAGING_SINK = { enqueueCreate, enqueueChunk, enqueueFinalize, enqueueDiscard };

export class SegmentRecording {
  private readonly recording: StagedRecording;
  /** TRANSCRIPTION_DONE carried the recording out; it is no longer ours. */
  private handedOff = false;

  constructor(targetSessionId: string | null) {
    this.recording = startStagedRecording({ recordingId: crypto.randomUUID(), targetSessionId, sink: VOICE_STAGING_SINK });
  }

  /** Copies the frame. */
  push(samples: ArrayBuffer): void {
    if (!this.handedOff) this.recording.push(samples);
  }

  isHandedOff(): boolean {
    return this.handedOff;
  }

  handOff(): StagedRecording {
    this.handedOff = true;
    return this.recording;
  }

  /**
   * A recording nobody received: CANCEL or an empty one is discarded; one with
   * audio (the chat unmounted mid-segment) is kept, sealed without HQ.
   * Idempotent — cleanup can run twice when a stop races start().
   */
  settle({ cancelled }: { cancelled: boolean }): void {
    if (this.handedOff) return;
    if (cancelled || !this.recording.hasAudio()) this.recording.discard();
    else this.recording.seal({ emissionId: null, hq: null });
  }
}
