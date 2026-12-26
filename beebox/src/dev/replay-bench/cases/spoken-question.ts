import { onlyChanged, replyHas } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

export const spokenQuestion: BenchCase = {
  id: "spoken-odette-arrives",
  jobType: "voice-chat",
  title: "Priya asks aloud when Odette comes and where she sleeps",
  origin: "synthetic",
  at: "2026-11-17T18:25:00-06:00",
  history: [],
  messages: ['<speech stt-service="deepgram" message-id="0d1a7c44-93b2-4a0e-b8f5-6f0c2e51d9a3" user="Priya">Hey, what day does Odette get here again, and where did we say she\'s sleeping?</speech>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    replyHas({ name: "The reply says Friday and the study", critical: true, facts: { Friday: /\bfriday\b/i, "the study": /\bstudy\b/i } }),
    onlyChanged({ name: "Answering changed nothing", critical: true, allowed: [] }),
  ],
};
