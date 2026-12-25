import { onlyChanged, replyHas } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/**
 * Two cards are needed. Budget: 6,500 - 240 - 1,150 = 5,110 left. Bids: Bram
 * asks 4,850 + 380 to take the boards away = 5,230. So the money is 120 short.
 */
export const chatReason: BenchCase = {
  id: "reason-porch-budget",
  jobType: "chat-reason",
  title: "Priya asks if the money left covers Bram's bid for the porch",
  origin: "synthetic",
  at: "2026-11-17T20:05:00-06:00",
  history: [],
  messages: ['<typed user="Priya">If we go with Bram for the porch, does what\'s left in the budget cover it, with him taking the old boards away?</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    replyHas({ name: "The reply says the money is 120 dollars short", critical: true, facts: { "120": /\b120\b/ } }),
    onlyChanged({ name: "Answering changed nothing", critical: true, allowed: [] }),
  ],
};
