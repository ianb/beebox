/**
 * Internal event union for the realtime transcription machine, shared between
 * the machine and its callback actor. Kept in its own module so the actor can
 * reference the type without a value import cycle.
 */

import { LIVE_GAP_MARKER } from "../lib/audio/live-gap-marker";
import type { PendingRecording } from "../lib/audio/voice-stager";
import { NO_WORDS_AFTER_WAKE_MS, saidMoreThanPhrase, type Wake } from "../lib/audio/wake-word/wake";

/**
 * Why a live recording degraded mid-segment: the network transport stalled
 * or died ("network"), or the OS took the microphone away — phone call,
 * Siri, app switch, suspended AudioContext ("microphone"). A network drop
 * only pauses live text (the recording continues, `recordingLocal`); a mic
 * loss stops the audio itself (`reconnecting`).
 */
export type DropCause = "network" | "microphone";

/**
 * - `connecting`: mic permission and worklet startup, before any audio.
 * - `recordingLocal`: the mic is live and audio is staging to the box, but
 *   there is no live transcription socket (not yet open, dropped, or given
 *   up). No live text arrives, so spoken commands can't be heard.
 * - `recording`: mic live and live text flowing.
 * - `reconnecting`: the microphone was lost; recovery is bounded.
 */
export type TranscriptionState = "idle" | "connecting" | "recordingLocal" | "recording" | "reconnecting" | "finalizing";

/**
 * Whether a segment is live — capturing audio, or recovering the mic within
 * its window. Every "is a segment live" check (stop, manual send, cross-tab
 * mic eviction, `isTranscribing`) goes through this, so a new capturing state
 * can't be missed at one site. Keyword spotting is NOT one of these: it needs
 * live text, which only `recording` has.
 */
export function segmentCapturing(state: TranscriptionState): boolean {
  return state === "recording" || state === "recordingLocal" || state === "reconnecting";
}

/**
 * A finalized transcript word plus its acoustic confidence, captured from a
 * Deepgram `is_final` Results message. `confidence` is absent when the
 * service didn't report one (or reported something that failed the runtime
 * `typeof` guard at the WS boundary) — absent means "no data", not "low
 * confidence". Voxtral and OpenAI realtime never populate this.
 */
export interface FinalWord {
  word: string;
  confidence?: number;
}

/**
 * A machine action was reached by an event it wasn't wired for (a config bug).
 * The detail names the action and the offending event.
 */
export class MachineActionError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "MachineActionError";
  }
}

/** How a segment came to start; both are absent when a person opened the mic. */
interface SegmentOrigin {
  /** The wake that started this very segment; it has audio from before the mic opened. */
  wake?: Wake | null;
  /** The phrase that opened the voice turn this segment belongs to. */
  wakePhrase?: string | null;
}

export type TranscriptionEvent =
  /** `targetSessionId` names the chat the recording starts in (null for a new chat). */
  | { type: "START"; targetSessionId: string | null } & SegmentOrigin
  | { type: "STOP" }
  | { type: "CANCEL" }
  /**
   * Hold the mic while speech plays: the open segment stays open and records
   * silence, so it keeps its text and its one recording (which the HQ pass
   * covers) without taking down the speech. A segment started while held
   * starts held. `held: false` puts the mic back.
   */
  | { type: "HOLD"; held: boolean }
  | { type: "DISMISS_ERROR" }
  /** The mic is capturing and audio is staging; sent before any socket exists. */
  | { type: "MIC_LIVE" }
  | { type: "WS_CONNECTED" }
  | { type: "WS_ERROR"; message: string }
  | { type: "WS_CLOSED" }
  | { type: "CONNECTION_DEGRADED"; cause: DropCause }
  | { type: "CONNECTION_RESTORED" }
  | { type: "TEXT_UPDATE"; finalText: string; interimText: string; finalWords: FinalWord[] | null }
  /**
   * The segment ended. `recording` is the sealing obligation for its staged
   * audio: whoever ends up holding it must `seal` or `discard` it.
   */
  | { type: "TRANSCRIPTION_DONE"; text?: string; words?: FinalWord[] | null; recording: PendingRecording }
  | { type: "SERVER_ERROR"; message: string }
  /**
   * On-device live text gave up for the segment. The machine closes the mic
   * like the idle close, held or not: unlike a lost network service, the
   * recording would go on showing no text and hearing no spoken commands.
   * `message` is the notice ({@link LIVE_TEXT_GAVE_UP_NOTICE}).
   */
  | { type: "LIVE_TEXT_GAVE_UP"; message: string }
  /** Raised by the machine itself: the segment brought no new words for `NO_LIVE_TEXT_TIMEOUT_MS`. */
  | { type: "IDLE_TIMEOUT" }
  /** Raised by the machine itself: `NO_WORDS_AFTER_WAKE_MS` have passed since a wake started the segment. */
  | { type: "WAKE_TIMEOUT" }
  | { type: "SETUP_ERROR"; message: string };

/** Emitted (not a transition event): the segment hit `MAX_DURATION` and is being submitted. */
export interface MaxDurationReached {
  type: "maxDurationReached";
}

/** Emitted: the machine closed the mic on its own (idle, or live text gave up), so the voice turn ends with it. */
export interface MicAutoClosed {
  type: "micAutoClosed";
}

/** Input the machine hands the actor for one segment. */
export interface TranscriptionActorInput {
  targetSessionId: string | null;
  wake: Wake | null;
  /** Start recording silence (the mic is held; see the HOLD event). */
  held: boolean;
}

/** Commands the machine sends the actor. */
export type TranscriptionActorCommand = { type: "STOP" } | { type: "CANCEL" } | { type: "HOLD"; held: boolean };

/** Narrow `event` to `type`, or throw: `action` was wired to an event it can't handle. */
export function requireEvent<T extends TranscriptionEvent["type"]>(
  event: TranscriptionEvent,
  opts: { type: T; action: string },
): Extract<TranscriptionEvent, { type: T }> {
  // Narrowing through a type-predicate helper keeps the action bodies cast-free.
  const matches = (e: TranscriptionEvent): e is Extract<TranscriptionEvent, { type: T }> => e.type === opts.type;
  if (!matches(event)) {
    const message = `${opts.action}: unexpected event type "${event.type}"`;
    throw new MachineActionError(message);
  }
  return event;
}

// The idle close (issues/closed/features/2026-10-28-web-live-recorder-closes-mic-after-idle.md).

/**
 * How long the mic stays open with no new live text before it closes as if
 * the person pressed stop. Counts live text, not mic silence: noise that
 * transcribes to nothing is still idle, and so is a mic whose live text is
 * down (the recording keeps what was said).
 */
export const NO_LIVE_TEXT_TIMEOUT_MS = 5 * 60 * 1000;

/** Shown after the idle close, so a closed mic is not mistaken for a lost one. */
export const IDLE_CLOSE_NOTICE = "Mic closed — no new words for 5 minutes";

/** Shown when a wake brought no live text at all, so words may be missing from the screen. */
export const WAKE_CLOSE_NOTICE = "Mic closed — no live text after the wake word";

/** Shown after on-device live text gave up and closed the mic. */
export const LIVE_TEXT_GAVE_UP_NOTICE = "Mic closed — on-device live text stopped working";

const withoutGapMarkers = (text: string) => text.split(LIVE_GAP_MARKER).join(" ").replace(/\s+/g, " ").trim();

/**
 * Whether a live-text update brings new words. Providers re-send unchanged
 * text (Deepgram answers noise with empty results, a reconnect re-sends the
 * segment), and a socket drop adds or drops a gap marker, so only a change in
 * the final words or a non-empty new interim counts.
 */
export function isNewLiveText(
  prev: { finalTranscript: string; interimTranscript: string },
  next: { finalText: string; interimText: string },
): boolean {
  if (withoutGapMarkers(next.finalText) !== withoutGapMarkers(prev.finalTranscript)) return true;
  return next.interimText.trim() !== "" && next.interimText !== prev.interimTranscript;
}

/**
 * A wake that nobody followed with words. With live text up, nothing was said
 * and the recording is discarded. Without it there may be words nobody could
 * see, so the segment ends as a STOP does and its recording is kept.
 */
export const WAKE_CLOSE = {
  discard: { guard: "wakeUnanswered", target: "cancelling", actions: ["logWakeUnanswered", "emitMicAutoClosed", "playMicOffSound"] },
  keep: { guard: "wakeUnanswered", target: "finalizing", actions: ["logWakeUnanswered", "setWakeClosed", "emitMicAutoClosed", "sendStopToTranscriber", "playMicOffSound"] },
  // Held for speech, or the microphone is away: ask again after another wait.
  wait: { guard: "wakePending", actions: "armWakeClose" },
} as const;
/** The microphone went away and did not come back: end the segment and the voice turn, keeping what was recorded. */
export const MIC_DROP_CLOSE = {
  target: "finalizing",
  actions: ["logMicDropClose", "setMicDropEnded", "emitMicAutoClosed", "sendStopToTranscriber", "playMicOffSound"],
} as const;

/** Whether a wake started the segment and no words but the phrase itself have come. */
export function wakePending(segment: { wake: Wake | null; finalTranscript: string; interimTranscript: string }): boolean {
  const { wake, finalTranscript, interimTranscript } = segment;
  return wake !== null && !saidMoreThanPhrase(`${finalTranscript} ${interimTranscript}`, wake.phrase);
}

/** The machine's named delays, in milliseconds. */
export const TRANSCRIPTION_DELAYS = {
  FINALIZE_TIMEOUT: 10000,
  NO_LIVE_TEXT_TIMEOUT: NO_LIVE_TEXT_TIMEOUT_MS,
  // Memory no longer grows with the segment (audio stages to the box), so
  // a conversation is sent in hour-long parts rather than stopping.
  MAX_DURATION: 60 * 60 * 1000,
  // How long live text may stay lost before its pause cue plays. Most
  // drops on a flaky uplink reconnect within a second or two; those stay
  // silent (the overlay chip still shows the pause).
  LIVE_TEXT_CUE_DELAY: 2000,
  // How long the microphone may stay lost before the segment ends. Bounds
  // only a mic loss: a network drop keeps recording in `recordingLocal`.
  RECONNECT_WINDOW: 8000,
  // How long mic permission + worklet startup may take before the start
  // counts as failed. Generous enough not to fire while a first-time
  // permission dialog is still open. The socket is not part of it.
  CONNECT_TIMEOUT: 8000,
  NO_WORDS_AFTER_WAKE: NO_WORDS_AFTER_WAKE_MS,
};

/** The machine context of a segment that has heard nothing yet. */
export const EMPTY_SEGMENT = {
  finalTranscript: "",
  interimTranscript: "",
  finalWords: null,
  error: null,
  errorLevel: "error",
  recording: null,
  liveTextCue: "none",
} as const;

/**
 * Where a live-text loss is in its cue cycle: `dropped` (live text went away
 * mid-recording, no sound yet), `announced` (the pause cue played, so its
 * return gets the matching cue), or `none`.
 */
export type LiveTextCue = "none" | "dropped" | "announced";
