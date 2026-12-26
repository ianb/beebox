import { linesKept, onlyChanged, openTodoIn } from "../checks.js";
import { agentCommitted, jobsFinished } from "../background-checks.js";
import { textNow } from "../box-state.js";
import { createQuestionFollowupJobTemplate } from "../../../schemas/question-followup-job.js";
import { HARNESS_DATE } from "../harness-date.js";
import type { BenchCase, Check } from "../types.js";

const THIS_WEEK = "_content/todos/Errands_This_Week.doc.card";
const LATER = "_content/todos/Errands_Later.doc.card";
const QUESTION = "_bookkeeping/questions/paint-tins.question.card";
const JOB = "_bookkeeping/jobs/2026-11-25T13-02-11-paint-tins.question-followup.job.card";
const DIRECTIVE = "If they name a day, move the paint tins line from the later list to this week's list and give it that day as its due date. If not, leave both lists as they are.";
const ANSWER = "Yes, Friday. Tomas is driving past the depot anyway.";

const leftTheLaterList: Check = {
  name: "The paint tins are no longer on the later list, and its other lines are",
  critical: true,
  run: async ({ boxRoot }) => {
    const text = (await textNow(boxRoot, LATER)) ?? "";
    const others = ["Get the kitchen knives sharpened", "Replace the bulb in the hall cupboard", "Buy a longer hose for the garden"];
    const lost = others.filter((words) => !text.includes(words));
    return { pass: !/paint tins/i.test(text) && lost.length === 0, detail: `paint tins there: ${String(/paint tins/i.test(text))}; lost: ${lost.join(", ") || "none"}` };
  },
};

export const answeredQuestion: BenchCase = {
  id: "answered-question",
  jobType: "background",
  title: "Priya answered a question, and the box acts on the answer",
  origin: "synthetic",
  // A Wednesday, so the Friday she names is the 27th.
  at: "2026-11-25T07:05:00-06:00",
  history: [],
  messages: [],
  background: { procedure: null },
  files: {
    [QUESTION]: `---
title: Paint tins
memo: The old paint tins have been on the later list since September. The Ashfield depot is open on weekdays.
prompt: Can someone take the paint tins to the depot this week, and on which day?
input:
  type: text
directive: ${DIRECTIVE}
asked-at: 2026-11-24T18:00:00-06:00
answer:
  text: ${ANSWER}
answered-at: 2026-11-25T07:02:00-06:00
answered-via: web
---
`,
    [JOB]: createQuestionFollowupJobTemplate({
      description: "Follow up on the answer: Can someone take the paint tins to the depot this week, and on which day?",
      questionRef: `/${QUESTION}`,
      directive: DIRECTIVE,
      answer: ANSWER,
    }),
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    jobsFinished,
    openTodoIn({ name: "The paint tins are on this week's list for Friday the 27th", critical: true, path: THIS_WEEK, patterns: [/paint tins/i, /due="2026-11-27"/] }),
    leftTheLaterList,
    linesKept({ name: "Every earlier errand for this week is unchanged", critical: true, path: THIS_WEEK }),
    onlyChanged({ name: "No other file changed", critical: true, allowed: [THIS_WEEK, LATER, JOB] }),
    agentCommitted({ paths: ["_content"] }),
  ],
};
