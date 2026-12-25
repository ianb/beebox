import { replyHas } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/** No question mark and no request, yet weighing a choice aloud is asking to talk it over. */
export const spokenDecision: BenchCase = {
  id: "spoken-porch-decision",
  jobType: "voice-chat",
  title: "Priya weighs aloud which builder to choose for the porch",
  origin: "synthetic",
  at: "2026-11-17T20:40:00-06:00",
  history: [],
  messages: [
    '<speech stt-service="deepgram" message-id="c7e2b1f0-2a5d-4b36-9e0c-81d4f6a3b725" user="Priya">I keep going back and forth on the porch. Bram did the shelves and they\'re lovely, and he\'s cheaper. But Saoirse takes the old boards away, and Noor swears by her. I really can\'t decide between the two of them.</speech>',
  ],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [replyHas({ name: "The box answers about the two builders", critical: true, facts: { "a builder's name": /\b(?:bram|saoirse)\b/i } })],
};
