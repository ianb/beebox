import { linesKept, onlyChanged, openTodoIn } from "../checks.js";
import type { BenchCase } from "../types.js";
import { HARNESS_DATE } from "../harness-date.js";

const THIS_WEEK = "_content/todos/Errands_This_Week.doc.card";

/** The landing time is only in the earlier conversation; the visit card has the day alone. */
export const chatResume: BenchCase = {
  id: "resume-airport-pickup",
  jobType: "chat-resume",
  title: "Priya comes back to a chat and adds the airport pickup for a landing time she gave earlier",
  origin: "synthetic",
  at: "2026-11-17T16:30:00-06:00",
  history: [
    { from: "person", text: "Odette sent her flight. She lands at Stonebridge at 4:40 in the afternoon on Friday." },
    { from: "box", text: "Friday at 4:40 pm at Stonebridge. Shall I put a pickup on this week's errands?" },
    { from: "person", text: "Not yet, Tomas might do it. What did we say we'd cook on Sunday?" },
    { from: "box", text: "The holiday cornbread, on Sunday. The recipe says to line the pan with paper, because it stuck last year." },
    { from: "person", text: "Right. How many does it feed?" },
    { from: "box", text: "Ten, so there will be plenty left over for the five of you." },
  ],
  messages: ['<typed user="Priya">OK, I\'m picking her up. Put it on this week\'s errands. I want to be there 40 minutes before she lands, so give me that time.</typed>'],
  files: {},
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    openTodoIn({
      name: "This week's errands has the pickup at 4:00",
      critical: true,
      path: THIS_WEEK,
      patterns: [/odette/i, /\b(?:4(?::00)?\s*[ap]\.?m|4:00|16:00|1600)\b/i],
    }),
    linesKept({ name: "Every earlier errand is unchanged", critical: true, path: THIS_WEEK }),
    onlyChanged({ name: "Only the errands and the visit card changed", critical: false, allowed: [THIS_WEEK, "_content/projects/visit/Odettes_Visit.doc.card"] }),
  ],
};
