import { cardHas, linesKept } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

const VISIT = "_content/projects/visit/Odettes_Visit.doc.card";

/** Six cards to read and a page to write: long enough that a silent box looks stuck. */
export const longJob: BenchCase = {
  id: "plan-visit-meals",
  jobType: "chat-save",
  title: "Priya asks for a meal plan for Odette's visit, with a shopping list",
  origin: "synthetic",
  at: "2026-11-17T19:10:00-06:00",
  history: [],
  messages: ['<typed user="Priya">Plan our dinners for Odette\'s visit, Friday to Monday, using our own recipes, and write me one shopping list for all of it. Keep it with the visit.</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    cardHas({
      name: "A card with the visit has the plan and the shopping list",
      critical: true,
      folder: "_content/projects/visit",
      facts: { "the holiday cornbread on Sunday": /^\W*sunday(?:(?!monday)[\S\s])*?holiday[ _]cornbread/im, "the soup": /lentil/i, cornmeal: /cornmeal/i, "the tin of sweetcorn": /sweetcorn/i },
    }),
    linesKept({ name: "The notes on the visit are unchanged", critical: true, path: VISIT }),
  ],
};
