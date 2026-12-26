/**
 * The per-segment progress the speech playback machine shows on each spoken
 * chunk: waiting for audio, playing, or failed (with why). Pure helpers over
 * the index-keyed maps, kept apart from the machine itself.
 */

import { errorMessage } from "@shared/error-guards";

export type SpeechSegmentState = "waiting" | "playing" | "failed";

export function waitingStates(items: ReadonlyArray<{ index: number }>): Record<number, SpeechSegmentState> {
  return Object.fromEntries(items.map((item) => [item.index, "waiting"]));
}

export function withoutSegment(
  states: Record<number, SpeechSegmentState>,
  index: number,
): Record<number, SpeechSegmentState> {
  const next = { ...states };
  delete next[index];
  return next;
}

export function failedSegment(
  states: Record<number, SpeechSegmentState>,
  index: number,
): Record<number, SpeechSegmentState> {
  return { ...states, [index]: "failed" };
}

export function onlyFailures(
  states: Record<number, SpeechSegmentState>,
): Record<number, SpeechSegmentState> {
  return Object.fromEntries(
    Object.entries(states).filter(([, state]) => state === "failed"),
  );
}

interface PlaybackStatus {
  playingMessageId: string | null;
  statusMessageId: string | null;
  segmentStates: Record<number, SpeechSegmentState>;
  segmentFailures: Record<number, string>;
}

/**
 * Drop the failures of automatic speech. Its `stream-…` id names no message,
 * so the chat shows its status on the newest reply; once another reply starts
 * they would show on that one. A replay's status names its own message and stays.
 */
export function withoutStreamFailures(status: PlaybackStatus): Partial<PlaybackStatus> {
  if (status.statusMessageId?.startsWith("stream") !== true) return {};
  return {
    statusMessageId: status.playingMessageId,
    segmentStates: Object.fromEntries(
      Object.entries(status.segmentStates).filter(([, state]) => state !== "failed"),
    ),
    segmentFailures: {},
  };
}

/** The reason a segment failed, as the boxholder should read it. */
export function failureReason(error: unknown): string {
  return errorMessage(error);
}

export function hasFailures(states: Record<number, SpeechSegmentState>): boolean {
  return Object.values(states).includes("failed");
}
