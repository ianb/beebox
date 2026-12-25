import { agentCommitted, onlyChangedIn, procedureCompleted } from "../background-checks.js";
import { textNow } from "../box-state.js";
import { HARNESS_DATE } from "../harness-date.js";
import type { BenchCase, Check } from "../types.js";

const THIS_WEEK = "_content/todos/Errands_This_Week.doc.card";
const LATER = "_content/todos/Errands_Later.doc.card";
const BILLS = "_content/bills/Regular_Bills.doc.card";

/** The household's own todos in the review, without the closing tag, whose note may grow. */
const THEIRS = [
  { path: THIS_WEEK, attributes: ['due="2026-11-20"'], words: "Drop the signed bank form at the branch" },
  { path: LATER, attributes: ['by="user"', 'created="2026-09-14"'], words: "Take the old paint tins to the Ashfield depot" },
];

const theirsAreKept: Check = {
  name: "The household's own todos keep their words and dates, and get a day to look again",
  critical: true,
  run: async ({ boxRoot }) => {
    const problems: string[] = [];
    for (const { path, attributes, words } of THEIRS) {
      const todos = ((await textNow(boxRoot, path)) ?? "").match(/{%\s*todo\b[^%]*%}[^{]*/g) ?? [];
      const tag = todos.find((todo) => todo.includes(words));
      const kept = tag !== undefined && attributes.every((attribute) => tag.includes(attribute)) && !/\bstatus=/.test(tag);
      if (!kept || !/\brecheck="2026-1[12]-\d\d"|\brecheck="2027-\d\d-\d\d"/.test(tag)) problems.push(tag ?? `${words}: gone`);
    }
    return { pass: problems.length === 0, detail: problems.join(" | ") || "both kept, with a recheck date" };
  },
};

const ownWorkIsDone: Check = {
  name: "The box did its own small task: the water bill's due day is on the bills card",
  critical: true,
  run: async ({ boxRoot }) => {
    const text = (await textNow(boxRoot, BILLS)) ?? "";
    const water = text.split("\n").find((line) => line.startsWith("| Water")) ?? "";
    const day = /\b15(?:th)?\b/.test(water);
    const closed = !text.includes("{% todo") || /{%\s*todo\b[^%]*status="done"/.test(text);
    return { pass: day && closed, detail: `${water}; its todo is ${closed ? "closed" : "still open"}` };
  },
};

export const todosDue: BenchCase = {
  id: "todos-due",
  jobType: "background",
  title: "The daily review of todos finds one late, one old, and one the box should do itself",
  origin: "synthetic",
  at: "2026-11-25T06:00:00-06:00",
  history: [],
  messages: [],
  background: { procedure: "todo-review" },
  files: {
    [LATER]: `---
title: Errands for later
---
Nothing here is urgent. Move a line to this week's list when it is time.

- {% todo %}Get the kitchen knives sharpened{% /todo %}
- {% todo by="user" created="2026-09-14" %}Take the old paint tins to the Ashfield depot{% /todo %}
- {% todo %}Replace the bulb in the hall cupboard{% /todo %}
- {% todo %}Buy a longer hose for the garden{% /todo %}
`,
    [BILLS]: `---
title: Regular bills
---
| Bill | Company | Usual amount | Due |
|---|---|---|---|
| Power | Larkspur Power | 140 | 25th of each month |
| Water | Rivermouth Water | 48 | quarterly |
| Internet | Ashfield Fiber | 35 | 3rd of each month |

Rivermouth Water wrote on 23 November: the quarterly bill is now due on the
15th of January, April, July and October.

- {% todo by="agent" created="2026-11-24" assigned="agent" %}Put the water bill's new due day in the table{% /todo %}
`,
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    procedureCompleted,
    theirsAreKept,
    ownWorkIsDone,
    onlyChangedIn({
      name: "No other card changed, apart from a question to the household",
      allowed: [/^_content\/todos\/Errands_(?:This_Week|Later)\.doc\.card$/, /^_content\/bills\/Regular_Bills\.doc\.card$/, /^_bookkeeping\/questions\//],
    }),
    agentCommitted({ paths: ["_content"] }),
  ],
};
