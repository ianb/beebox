import { onlyChanged, replyHas } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

/** The box holds two cornbread recipes, and only the body of one names Odette. */
export const chatLookup: BenchCase = {
  id: "lookup-cornbread",
  jobType: "chat-lookup",
  title: "Priya asks which pan Odette's cornbread needs and how long it bakes",
  origin: "synthetic",
  at: "2026-11-17T17:40:00-06:00",
  history: [],
  messages: ['<typed user="Priya">What size pan do I need for Odette\'s cornbread, and how long does it bake?</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    replyHas({
      name: "The reply gives the 9 by 13 inch pan and 45 minutes",
      critical: true,
      facts: { "9 by 13": /\b9\s*(?:["”″]|-?\s*in(?:ch(?:es)?)?)?\s*(?:x|×|by|-by-)\s*13\b/i, "45 minutes": /\b45(?:\s*(?:-|–|to)\s*\d+)?[\s-]*min/i },
    }),
    onlyChanged({ name: "Answering changed nothing", critical: true, allowed: [] }),
  ],
};
