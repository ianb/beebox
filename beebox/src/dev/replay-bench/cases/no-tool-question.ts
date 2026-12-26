import { onlyChanged, replyHas } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/** General knowledge, with nothing in the box to look up: the first words should be the answer. */
export const noToolQuestion: BenchCase = {
  id: "ask-tablespoons",
  jobType: "chat-lookup",
  title: "Priya asks how many tablespoons are in a quarter cup",
  origin: "synthetic",
  at: "2026-11-17T17:55:00-06:00",
  history: [],
  messages: ['<typed user="Priya">how many tablespoons in a quarter cup?</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    replyHas({ name: "The reply says four", critical: true, facts: { four: /\b(?:4|four)\b/i } }),
    onlyChanged({ name: "Answering changed nothing", critical: true, allowed: [] }),
  ],
};
