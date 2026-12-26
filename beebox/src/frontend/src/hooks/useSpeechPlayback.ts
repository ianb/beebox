/**
 * Hook for TTS speech playback state management via XState.
 * Adapted from thinking-machine useSpeechPlayback.ts (no earcons).
 */

import { useEffect, useCallback, useRef, useMemo } from "react";
import { useMachine } from "@xstate/react";
import { speechPlaybackMachine } from "../machines/speechPlaybackMachine";
import type { SpeechSegmentState } from "../machines/speech-segment-states";
import { getTTSClient } from "../lib/audio/tts-client/client";
import { logSpeechEvent } from "../lib/audio/speech-test-log";
import type { SpeechSegment } from "../lib/audio/speech-parsing/parse";

interface PlaySegmentsOptions {
  messageId: string;
  segments: SpeechSegment[];
  /** Absolute index of segments[0] within the message. Default 0. */
  baseIndex?: number;
}

interface ReplayOptions {
  messageId: string;
  segments: SpeechSegment[];
  /** Index of the first segment to play. Default 0 (replay everything). */
  fromIndex?: number;
}

export interface SpeechPlayback {
  isPlaying: boolean;
  playingMessageId: string | null;
  /** Message whose segment states should remain visible after a failure. */
  statusMessageId: string | null;
  /** Absolute segment index → generation/playback/failure progress. */
  segmentStates: Record<number, SpeechSegmentState>;
  /** Absolute segment index → why it failed; read where `segmentStates` says "failed". */
  segmentFailures: Record<number, string>;
  /** Absolute index of the segment currently playing, or null when idle. */
  playingSegmentIndex: number | null;
  /** Segments still queued, including the one currently playing. */
  remainingCount: number;
  playSegments: (options: PlaySegmentsOptions) => Promise<void>;
  /** Fast-forward: end the current segment and advance to the next. */
  skip: () => void;
  /** Restart playback of a message's segments from a given index. */
  replay: (options: ReplayOptions) => void;
  stop: () => void;
  markAsPlayed: (messageId: string) => void;
  /** Another reply begins, or another chat shows: earlier automatic speech's failures no longer apply. */
  replyStarted: () => void;
}

export interface SpeechPlaybackOptions {
  onComplete?: () => void;
}

export function useSpeechPlayback(options?: SpeechPlaybackOptions): SpeechPlayback {
  const input = useMemo(() => ({ onComplete: options?.onComplete }), [options?.onComplete]);
  const [snapshot, send] = useMachine(speechPlaybackMachine, { input });
  const playedMessagesRef = useRef<Set<string>>(new Set());
  const ttsClient = getTTSClient();

  const isPlaying = snapshot.matches("playing");
  const { playingMessageId } = snapshot.context;
  const { statusMessageId, segmentStates, segmentFailures } = snapshot.context;
  const remainingCount = snapshot.context.queue.length;
  const head = snapshot.context.queue.at(0);
  const playingSegmentIndex = head !== undefined ? head.index : null;

  // Escape key stops playback
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape" && isPlaying) {
        e.preventDefault();
        send({ type: "STOP", ttsClient });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPlaying, ttsClient, send]);

  const playSegments = useCallback(
    async ({ messageId, segments, baseIndex }: PlaySegmentsOptions) => {
      if (playedMessagesRef.current.has(messageId)) return;
      playedMessagesRef.current.add(messageId);
      send({ type: "PLAY", messageId, segments, baseIndex: baseIndex === undefined ? 0 : baseIndex, ttsClient, requested: false });
    },
    [ttsClient, send]
  );

  const skip = useCallback(() => {
    ttsClient.skipCurrent();
  }, [ttsClient]);

  const replay = useCallback(
    ({ messageId, segments, fromIndex }: ReplayOptions) => {
      const start = fromIndex === undefined ? 0 : fromIndex;
      const slice = segments.slice(start);
      if (slice.length === 0) return;
      logSpeechEvent("replay", { fromIndex: start, count: slice.length });
      // Interrupt whatever is playing, then start the chosen slice fresh.
      // Bypasses the played-message dedupe in playSegments so replay always
      // works, even for a message we already auto-played once.
      send({ type: "STOP", ttsClient });
      send({ type: "PLAY", messageId, segments: slice, baseIndex: start, ttsClient, requested: true });
    },
    [ttsClient, send]
  );

  const stop = useCallback(() => {
    send({ type: "STOP", ttsClient });
  }, [ttsClient, send]);

  const markAsPlayed = useCallback((messageId: string) => {
    playedMessagesRef.current.add(messageId);
  }, []);

  const replyStarted = useCallback(() => {
    send({ type: "REPLY_STARTED" });
  }, [send]);

  // Stable object identity so consumers (and anything memoized on it, e.g. the
  // chat message list) don't re-render on unrelated parent renders. The inner
  // callbacks are already useCallback-stable; the scalars change only on actual
  // playback transitions.
  return useMemo(
    () => ({
      isPlaying,
      playingMessageId,
      statusMessageId,
      segmentStates,
      segmentFailures,
      playingSegmentIndex,
      remainingCount,
      playSegments,
      skip,
      replay,
      stop,
      markAsPlayed,
      replyStarted,
    }),
    [
      isPlaying,
      playingMessageId,
      statusMessageId,
      segmentStates,
      segmentFailures,
      playingSegmentIndex,
      remainingCount,
      playSegments,
      skip,
      replay,
      stop,
      markAsPlayed,
      replyStarted,
    ],
  );
}
