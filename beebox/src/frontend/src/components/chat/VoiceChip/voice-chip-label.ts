/**
 * Accessible-name builder for the voice chip trigger — a pure function so the
 * mute × speaker labels × hqInFlight state space is testable without React
 * (see src/frontend/test/components/chat/VoiceChip/view.voice-chip-face.test.ts).
 */

export interface VoiceChipState {
  muted: boolean;
  hqInFlight: boolean;
  diarizationEnabled: boolean;
}

/**
 * "Voice" plus what the two participants are doing, in words.
 *
 * The glyphs say it with participants, arrows, and output marks; the name says
 * it outright, because a relationship ("taking turns") and a channel ("answers
 * in text") do not survive being read as a list of toggle names. A screen
 * reader hears the sentence, not "mute on".
 */
export function voiceChipLabel({ muted, hqInFlight, diarizationEnabled }: VoiceChipState): string {
  const channel = muted ? "answers in text" : "answers aloud";
  const parts = ["taking turns", channel];
  if (diarizationEnabled) parts.push("speaker labels on");
  if (hqInFlight) parts.push("transcribing");
  return `Voice — ${parts.join(", ")}`;
}
