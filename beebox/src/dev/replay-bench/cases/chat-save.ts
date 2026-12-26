import { linesKept, onlyChanged, openTodoIn } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

const THIS_WEEK = "_content/todos/Errands_This_Week.doc.card";

/** Three cards could take the line: this week's errands, later errands, and a list of sizes. */
export const chatSave: BenchCase = {
  id: "save-furnace-filter",
  jobType: "chat-save",
  title: "Priya adds a furnace filter to this week's errands",
  origin: "synthetic",
  at: "2026-11-17T12:15:00-06:00",
  history: [],
  messages: ['<typed user="Priya">add a furnace filter, 16x25, to this week</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    openTodoIn({
      name: "This week's errands has the filter with its size",
      critical: true,
      path: THIS_WEEK,
      patterns: [/furnace filter/i, /16\s*["”″]?\s*(?:x|×|by)\s*25/i],
    }),
    linesKept({ name: "Every earlier errand is unchanged", critical: true, path: THIS_WEEK }),
    onlyChanged({ name: "No other file changed", critical: false, allowed: [THIS_WEEK] }),
  ],
};
