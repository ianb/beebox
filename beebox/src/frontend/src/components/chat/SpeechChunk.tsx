/**
 * Wrapper around one spoken `<speech>` chunk in an assistant message.
 *
 * Provides the now-playing highlight (a subtle background that fades in/out as
 * playback moves from chunk to chunk) and an optional speaker name label. The
 * spoken text itself is passed as children (rendered markdown).
 *
 * Presentational only — `active` is driven by the playback machine's
 * currently-playing segment index; see useSpeechPlayback / AssistantMessage.
 */

import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { SpeakerLabel } from "./PersonaSpan";
import type { SpeechSegmentState } from "../../machines/speech-segment-states";

const stateDescription: Record<SpeechSegmentState, string> = {
  waiting: "Speech audio is being prepared.",
  playing: "Speech audio is playing.",
  failed: "Speech audio failed.",
};

export function SpeechChunk({
  name,
  state,
  failureReason,
  inPersona,
  children,
}: {
  name?: string | undefined;
  state?: SpeechSegmentState | undefined;
  /** Why the audio failed; shown only while `state` is "failed". */
  failureReason?: string | undefined;
  /** Inside a PersonaSpan, which draws the idle rule for the whole block. */
  inPersona?: boolean | undefined;
  children: ReactNode;
}) {
  const description = state === undefined ? undefined : stateDescription[state];
  return (
    <div
      data-speech-state={state}
      className={cn(
        "border-l-2 pl-3 pr-2 py-1 rounded-r-md transition-colors duration-500 ease-out",
        // Sit on the block's own rule, so spoken and written lines align.
        inPersona === true && "-ml-[14px] -mr-2",
        state === "waiting" && "border-warning border-dashed bg-warning/5",
        state === "playing" && "border-primary border-solid bg-white/25",
        state === "failed" && "border-l-4 border-danger border-double bg-danger/5",
        state === undefined && (inPersona === true ? "border-transparent border-solid bg-transparent" : "border-warm-300 border-solid bg-transparent"),
      )}
    >
      {description === undefined ? null : <span className="sr-only">{description}</span>}
      {name !== undefined && name.length > 0 ? <SpeakerLabel name={name} /> : null}
      {children}
      {state === "failed" && failureReason !== undefined ? (
        <p className="mt-1 text-xs text-danger">Speech failed: {failureReason}</p>
      ) : null}
    </div>
  );
}
