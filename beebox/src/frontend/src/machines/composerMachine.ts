/**
 * Coordination overlay for the chat composer's speech ↔ mic interplay.
 *
 * Background: the composer's behavior was an emergent cross-product of three
 * independent machines (`chatMachine`, `realtimeTranscriptionMachine`,
 * `speechPlaybackMachine`) glued by a pile of `useState`/`useRef` flags and
 * `useEffect` bodies in `InteractiveChat-voice.ts` / `-speech.ts`. The single
 * worst offender was `voicePaused`: a boolean straining to encode "the mic was
 * paused *for* this speech, so resume it when playback ends." See
 * `docs/chat/composer.md` for the design rationale.
 *
 * Scope: this machine owns only the *overlay* that no existing machine owns —
 * the three speech-coordination states `idle | speaking | pausedForSpeech`.
 * Whether the mic is recording is NOT modelled here; that genuinely belongs to
 * `realtimeTranscriptionMachine` and is mirrored in as the `recording` context
 * flag. Trying to own a `dictating` state here would duplicate that machine and
 * force a race-prone React mirror — so we don't.
 *
 *   - `speaking`         — TTS is playing; the mic was not recording, so nothing
 *                          to resume (turn-taking may still reopen it).
 *   - `pausedForSpeech`  — TTS is playing; the mic *was* recording and we paused
 *                          it. This is exactly what `voicePaused` meant: resume
 *                          the mic when playback ends.
 *
 * The machine commands the real mic/TTS devices through named action seams
 * (`startMic`, `resumeMic`, `holdMic`, `stopSpeech`, `playSpeech`,
 * `markPlayed`) that the wiring provides via `.provide()`. Guards are pure
 * functions of context, so the decision logic is unit-testable with no React
 * (see `test/machines/composerMachine.composer-machine.test.ts`).
 */

import { setup, assign, emit } from "xstate";
import type { SpeechSegment } from "../lib/audio/speech-parsing/parse";
import type { Wake } from "../lib/audio/wake-word/wake";

/**
 * Device command emitted by the machine for the wiring layer to execute
 * against the live transcription / playback handles. Emitting (rather than
 * running the side effect in a provided action) keeps the React wiring off the
 * "no refs during render" rules — the subscriber reads the live handles at
 * emit time, never during render.
 */
type DeviceCommand =
  | { type: "startMic"; wake: Wake | null } // fresh recording segment, with the recording-start earcon
  | { type: "resumeMic" } // release the hold: the mic records again, same segment
  | { type: "holdMic" } // record silence while speech plays; the segment and its recording continue
  | { type: "stopSpeech" } // stop TTS playback immediately
  | { type: "playSpeech"; messageId: string; segments: SpeechSegment[]; baseIndex: number }
  | { type: "markPlayed"; messageId: string } // mark queued speech played without playing it
  | { type: "sendHqLive"; id: string }; // stop a pending voice message's HQ wait and send its live text

/**
 * A voice message waiting for its HQ transcript
 * (plan:resilient-voice-recording, Track 4): rendered as a pending
 * bubble with a status line and a "Send live text now" control. Several can
 * wait at once; they dispatch in segment order.
 */
export interface PendingHq {
  id: string;
  text: string;
  status: string;
}

interface ComposerContext {
  /** Speech muted. Follows `lib/audio/chat-mute.ts` synchronously; gates whether queued TTS ever plays. */
  muted: boolean;
  /** A voice conversation is active — reopen the mic after the agent finishes speaking/replying. */
  turnTaking: boolean;
  /**
   * The wake phrase that opened this voice turn, or null when a person did.
   * Every message of the turn carries it, so the agent knows that nobody may
   * have meant to speak to the box.
   */
  wakePhrase: string | null;
  /** The transcription device is currently capturing. Mirrored from the transcription hook. */
  recording: boolean;
  /** Whether the live transcript currently has text. Suppresses TTS while the user is mid-utterance. */
  transcriptNonEmpty: boolean;
  /** Voice messages awaiting their HQ pass, oldest first. Rendered as pending bubbles. */
  pendingHq: PendingHq[];
}

export type ComposerEvent =
  // --- user intents from the composer buttons ---
  /**
   * `wake`: a wake phrase started it. `rearm`: the turn already running
   * reopens the mic, and keeps what it knows about how it began.
   */
  | { type: "START_DICTATION"; wake?: Wake; rearm?: true }
  | { type: "STOP_DICTATION" }
  | { type: "STOP_SPEECH" }
  | { type: "RESUME" }
  // --- mirrored state of the transcription device ---
  | { type: "RECORDING"; value: boolean }
  | { type: "TRANSCRIPT"; nonEmpty: boolean }
  // --- signals from the playback device ---
  | { type: "SPEECH_QUEUED"; messageId: string; segments: SpeechSegment[]; baseIndex: number }
  /** Playback the machine didn't queue (manual replay): reflect that speech is now playing without re-playing it. */
  | { type: "SPEECH_EXTERNAL" }
  | { type: "SPEECH_DONE" }
  // --- the HQ wait of each voice send ---
  | { type: "START_HQ"; id: string; text: string }
  | { type: "HQ_STATUS"; id: string; status: string }
  | { type: "HQ_DONE"; id: string }
  /** The user control: stop waiting for HQ and send the live text now. */
  | { type: "HQ_SEND_LIVE"; id: string }
  // --- mirrored settings + send ---
  | { type: "SET_MUTE"; value: boolean }
  | { type: "MESSAGE_SENT" }
  // --- mobile keyboard shell ---
  | { type: "OPEN_KEYBOARD" }
  | { type: "CLOSE_KEYBOARD" }
  | { type: "TOGGLE_LOCK" };

export const composerMachine = setup({
  types: {
    context: {} as ComposerContext,
    events: {} as ComposerEvent,
    emitted: {} as { type: "command"; command: DeviceCommand },
    input: {} as Partial<Pick<ComposerContext, "muted">>,
  },
  guards: {
    isMuted: ({ context }) => context.muted,
    /** The mic is actively capturing (not connecting/finalizing) — only then do we pause it. */
    recording: ({ context }) => context.recording,
    /** The user has spoken text pending — suppress TTS so we don't talk over them. */
    transcriptNonEmpty: ({ context }) => context.transcriptNonEmpty,
    turnTaking: ({ context }) => context.turnTaking,
    /** The HQ_DONE is for the last pending voice message. */
    lastPendingHq: ({ context, event }) => event.type === "HQ_DONE" && context.pendingHq.every((p) => p.id === event.id),
  },
  actions: {
    // Pure context assigns live here; side-effecting device commands are
    // declared as no-op stubs and overridden at wiring time via `.provide()`.
    beginTurn: assign(({ context, event }) => {
      const rearm = event.type === "START_DICTATION" && event.rearm === true;
      const wake = event.type === "START_DICTATION" ? event.wake : undefined;
      return { turnTaking: true, wakePhrase: rearm ? context.wakePhrase : (wake?.phrase ?? null) };
    }),
    endTurn: assign({ turnTaking: false, wakePhrase: null }),
    setRecording: assign(({ event }) => ({ recording: event.type === "RECORDING" ? event.value : false })),
    setMute: assign(({ event }) => ({ muted: event.type === "SET_MUTE" ? event.value : false })),
    setTranscript: assign(({ event }) => ({ transcriptNonEmpty: event.type === "TRANSCRIPT" ? event.nonEmpty : false })),
    addPendingHq: assign(({ context, event }) => ({
      pendingHq: event.type === "START_HQ"
        ? [...context.pendingHq, { id: event.id, text: event.text, status: "Uploading audio…" }]
        : context.pendingHq,
    })),
    setPendingHqStatus: assign(({ context, event }) => ({
      pendingHq: context.pendingHq.map((p) => (event.type === "HQ_STATUS" && p.id === event.id ? { ...p, status: event.status } : p)),
    })),
    markSendingLive: assign(({ context, event }) => ({
      pendingHq: context.pendingHq.map((p) => (event.type === "HQ_SEND_LIVE" && p.id === event.id ? { ...p, status: "Sending live text…" } : p)),
    })),
    removePendingHq: assign(({ context, event }) => ({
      pendingHq: context.pendingHq.filter((p) => !(event.type === "HQ_DONE" && p.id === event.id)),
    })),

    // --- device commands: emitted for the wiring layer to execute ---
    startMic: emit(({ event }) => ({
      type: "command",
      command: { type: "startMic", wake: event.type === "START_DICTATION" ? (event.wake ?? null) : null },
    })),
    resumeMic: emit({ type: "command", command: { type: "resumeMic" } }),
    holdMic: emit({ type: "command", command: { type: "holdMic" } }),
    stopSpeech: emit({ type: "command", command: { type: "stopSpeech" } }),
    playSpeech: emit(({ event }) => ({
      type: "command",
      command:
        event.type === "SPEECH_QUEUED"
          ? { type: "playSpeech", messageId: event.messageId, segments: event.segments, baseIndex: event.baseIndex }
          : { type: "playSpeech", messageId: "", segments: [], baseIndex: 0 },
    })),
    markPlayed: emit(({ event }) => ({
      type: "command",
      command: { type: "markPlayed", messageId: event.type === "SPEECH_QUEUED" ? event.messageId : "" },
    })),
    sendHqLive: emit(({ event }) => ({
      type: "command",
      command: { type: "sendHqLive", id: event.type === "HQ_SEND_LIVE" ? event.id : "" },
    })),
  },
}).createMachine({
  id: "composer",
  type: "parallel",
  context: ({ input }) => ({
    muted: input.muted ?? false,
    turnTaking: false,
    wakePhrase: null,
    recording: false,
    transcriptNonEmpty: false,
    pendingHq: [],
  }),
  // Internal (target-less) root handlers mirror device/settings state. None
  // exit a region.
  on: {
    SET_MUTE: { actions: "setMute" },
    RECORDING: { actions: "setRecording" },
    TRANSCRIPT: { actions: "setTranscript" },
  },
  states: {
    voice: {
      initial: "idle",
      // Region-level internal handler: any send ends the turn, without exiting
      // the current voice state. Sibling to the keyboard region's own
      // MESSAGE_SENT transition, so both run (an ancestor `on` would lose to a
      // descendant one, so it can't live on the root).
      on: {
        MESSAGE_SENT: { actions: "endTurn" },
        // The mic closed (stop, cancel, or the machine closed it on its own,
        // even mid-speech): a later SPEECH_DONE must not reopen it.
        STOP_DICTATION: { actions: "endTurn" },
      },
      states: {
        idle: {
          on: {
            // Recording lives in the transcription machine; these just track
            // turn-taking and command the mic device.
            START_DICTATION: { actions: ["beginTurn", "startMic"] },
            SPEECH_QUEUED: [
              { guard: "isMuted", actions: "markPlayed" },
              { guard: "transcriptNonEmpty", actions: "markPlayed" }, // talking → don't speak over the user
              { guard: "recording", target: "pausedForSpeech", actions: ["holdMic", "playSpeech"] },
              { target: "speaking", actions: "playSpeech" },
            ],
            SPEECH_EXTERNAL: [
              { guard: "recording", target: "pausedForSpeech", actions: "holdMic" },
              { target: "speaking" },
            ],
          },
        },
        speaking: {
          on: {
            SPEECH_DONE: [
              { guard: "turnTaking", target: "idle", actions: "startMic" }, // reopen the mic for the next turn
              { target: "idle" },
            ],
            STOP_SPEECH: { target: "idle", actions: "stopSpeech" },
            START_DICTATION: { target: "idle", actions: ["stopSpeech", "beginTurn", "startMic"] },
            SPEECH_QUEUED: [
              { guard: "isMuted", actions: "markPlayed" },
              { actions: "playSpeech" }, // enqueue more segments, stay speaking
            ],
          },
        },
        pausedForSpeech: {
          on: {
            SPEECH_DONE: { target: "idle", actions: "resumeMic" }, // auto-resume the paused mic
            RESUME: { target: "idle", actions: ["stopSpeech", "resumeMic"] },
            // The mic closed under the hold (on-device live text gave up): the
            // turn ends, the hold is released, and the speech plays out.
            STOP_DICTATION: { target: "speaking", actions: ["endTurn", "resumeMic"] },
            STOP_SPEECH: { target: "idle", actions: ["stopSpeech", "resumeMic"] },
            SPEECH_QUEUED: [
              { guard: "isMuted", actions: "markPlayed" },
              { actions: "playSpeech" },
            ],
            START_DICTATION: { target: "idle", actions: ["stopSpeech", "beginTurn", "startMic"] },
          },
        },
      },
    },
    hq: {
      initial: "idle",
      states: {
        idle: { on: { START_HQ: { target: "inFlight", actions: "addPendingHq" } } },
        inFlight: {
          on: {
            START_HQ: { actions: "addPendingHq" },
            HQ_STATUS: { actions: "setPendingHqStatus" },
            HQ_SEND_LIVE: { actions: ["markSendingLive", "sendHqLive"] },
            HQ_DONE: [
              { guard: "lastPendingHq", target: "idle", actions: "removePendingHq" },
              { actions: "removePendingHq" },
            ],
          },
        },
      },
    },
    keyboard: {
      initial: "closed",
      states: {
        closed: { on: { OPEN_KEYBOARD: "open" } },
        open: {
          initial: "unlocked",
          on: { CLOSE_KEYBOARD: "closed" },
          states: {
            unlocked: {
              on: {
                TOGGLE_LOCK: "locked",
                MESSAGE_SENT: "#composer.keyboard.closed", // auto-close after send
              },
            },
            locked: {
              on: { TOGGLE_LOCK: "unlocked" }, // stays open after send
            },
          },
        },
      },
    },
  },
});
