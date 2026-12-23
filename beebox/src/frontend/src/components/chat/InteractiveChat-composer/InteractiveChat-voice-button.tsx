/**
 * The composer's trailing voice button — toggles recording on/off and resumes
 * after a TTS-induced pause, swapping its icon to reflect the current voice
 * state. Shared by the desktop and mobile button bars (InteractiveChat-composer).
 */

import { MicrophoneIcon } from "./icons";
import { unlockAudioContext } from "../../../lib/audio/context";

/** The round 56px frame of the composer's voice, attach and menu buttons (also used by `view.tsx`). */
export const CIRCLE_BTN = "flex items-center justify-center w-14 h-14 rounded-full flex-shrink-0";

export function VoiceToggleButton({
  voicePaused, isTranscribing, onStopForEdit, onUnpause, onVoice, includeControlId,
}: {
  voicePaused: boolean;
  isTranscribing: boolean;
  onStopForEdit: () => void;
  onUnpause: () => void;
  onVoice: () => void;
  includeControlId?: boolean;
}) {
  const hasControlId = includeControlId !== false;
  return (
    <button type="button"
      id={hasControlId ? "bbx-composer-mic" : undefined}
      // The state as data, so a theme styles the idle mic without keying on
      // a utility class (themes/*.css, `[data-mic="idle"]`).
      data-mic={voicePaused ? "paused" : isTranscribing ? "recording" : "idle"}
      // Three states, one address: the description tracks the same three the
      // `title` below does, so a scan reports what the mic does *now* rather
      // than a static catalogue entry.
      data-bbx-does={
        voicePaused
          ? "resumes dictation — recording is paused while the agent speaks; tap to stop the speech and pick the mic back up"
          : isTranscribing
            ? "stops recording and leaves the transcript in the composer to edit"
            : "starts dictation — speak, then tap again to stop and edit before sending"
      }
      onClick={() => {
        if (voicePaused) {
          onUnpause();
        } else if (isTranscribing) {
          // Stop and keep: the words go to the composer to edit, and the
          // recording gets its HQ pass (voice-edit.ts).
          onStopForEdit();
        } else {
          unlockAudioContext();
          onVoice();
        }
      }}
      className={`${CIRCLE_BTN} ${voicePaused ? "relative bg-primary/50 text-white animate-pulse" : isTranscribing ? "bg-danger text-white hover:bg-danger-dark active:opacity-80" : "bg-primary text-white hover:bg-primary-dark active:opacity-80"}`}
      title={voicePaused ? "Resume recording (stops speech)" : isTranscribing ? "Stop recording" : "Voice input"}
    >
      {voicePaused ? (
        // Mic (the action: tap to get the mic back) with a pause badge (the
        // state: it's paused while speech plays) — not a bare pause glyph,
        // which reads as "press to pause".
        <>
          <MicrophoneIcon className="w-7 h-7" />
          <span className="absolute bottom-0.5 right-0.5 flex items-center justify-center w-5 h-5 rounded-full bg-white text-primary">
            <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24">
              <rect x="7" y="5" width="3.5" height="14" rx="1" />
              <rect x="13.5" y="5" width="3.5" height="14" rx="1" />
            </svg>
          </span>
        </>
      ) : isTranscribing ? (
        <svg className="w-7 h-7" fill="currentColor" viewBox="0 0 24 24">
          <rect x="6" y="6" width="12" height="12" rx="2" />
        </svg>
      ) : (
        <MicrophoneIcon className="w-7 h-7" />
      )}
    </button>
  );
}
