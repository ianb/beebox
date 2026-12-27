/**
 * The wake word listener's own microphone: 80 ms steps of 16 kHz audio. Apart
 * from dictation's `MicCapture`, whose recovery and level meter belong to a
 * recording. Every way out stops the track, also when the permission is
 * answered after the listener stopped waiting for it.
 */

import { getMicStream } from "../../mic-capture/fake-mic";
import { STEP_SAMPLES } from "../protocol";

export interface WakeMic {
  /** False until the browser lets audio run; some need a touch or a key first. */
  running: () => boolean;
  resume: () => void;
  close: () => void;
}

interface WakeMicOptions {
  signal: AbortSignal;
  onStep: (samples: ArrayBuffer) => void;
  onRunningChange: () => void;
  /** The device went away (unplugged, or taken by the system). */
  onLost: () => void;
}

/** Null when `signal` aborted first; rejects as `getUserMedia` does. */
export async function openWakeMic({ signal, onStep, onRunningChange, onLost }: WakeMicOptions): Promise<WakeMic | null> {
  const aborted = () => signal.aborted; // read again after each wait
  // Turned off, or the model failed, while it loaded: do not even ask.
  if (aborted()) return null;
  const stream = await getMicStream();
  const stopTracks = () => { for (const track of stream.getTracks()) track.stop(); };
  if (aborted()) {
    stopTracks();
    return null;
  }
  // At 16 kHz the browser resamples with a proper filter.
  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 16_000 });
  } catch (e) {
    stopTracks();
    throw e;
  }
  const close = () => {
    stopTracks();
    context.onstatechange = null;
    if (context.state !== "closed") context.close().catch((e: unknown) => { console.warn("[wake-word] audio context close failed:", e); });
  };
  signal.addEventListener("abort", close, { once: true });
  try {
    const { default: processorUrl } = await import("../../mic-capture/pcm-processor.worklet.js?url");
    await context.audioWorklet.addModule(processorUrl);
    const worklet = new AudioWorkletNode(context, "pcm-processor", { processorOptions: { chunkSamples: STEP_SAMPLES } });
    worklet.port.onmessage = (event: MessageEvent<{ type: string; samples: ArrayBuffer }>) => {
      if (!signal.aborted && event.data.type === "pcm") onStep(event.data.samples);
    };
    context.createMediaStreamSource(stream).connect(worklet);
  } catch (e) {
    close();
    throw e;
  }
  context.onstatechange = onRunningChange;
  for (const track of stream.getAudioTracks()) track.onended = onLost;
  return {
    running: () => context.state === "running",
    // A refused resume leaves the context suspended, which `running` reports.
    resume: () => { context.resume().catch(() => {}); },
    close,
  };
}
