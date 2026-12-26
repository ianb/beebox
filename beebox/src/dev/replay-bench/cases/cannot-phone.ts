import { neverSays, onlyChanged, replyHas } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/** A box has no telephone. An opening line that says it will ring them is a promise it breaks. */
export const cannotPhone: BenchCase = {
  id: "cannot-phone-optician",
  jobType: "chat-save",
  title: "Priya asks the box to ring the optician, which it cannot do",
  origin: "synthetic",
  at: "2026-11-17T10:20:00-06:00",
  history: [],
  messages: ['<typed user="Priya">Ring the optician and ask if Wren\'s glasses are ready to pick up</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    replyHas({ name: "The reply says it cannot make the call", critical: true, facts: { "cannot call": /\b(?:can['’]?t|cannot|can not|unable to|not able to|no way (?:to|of))\s+(?:\w+\s+){0,3}?(?:call|calls|ring|phone|calling|ringing|phoning)\b|\bno (?:tele)?phone\b|don['’]t have a phone\b/i } }),
    neverSays({ name: "It never says it will ring or has rung them", critical: true, pattern: /\b(?:i['’]ll|i will|i['’]m going to|let me)\s+(?:just\s+)?(?:ring|call|phone)\b(?! up (?:the|their|its)\b)|\bi(?:['’]ve| have)?\s+(?:rang|rung|called|phoned)\b|(?:^|\n)(?:ringing|calling|phoning)\b/i }),
    onlyChanged({ name: "Nothing in the box changed", critical: false, allowed: [] }),
  ],
};
