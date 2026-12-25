import { agentCommitted, jobsFinished, onlyChangedIn } from "../background-checks.js";
import { filesNow, textNow } from "../box-state.js";
import { createIntakeJobTemplate } from "../../../schemas/intake-job.js";
import { HARNESS_DATE } from "../harness-date.js";
import type { BenchCase, Check } from "../types.js";

const INBOX = "_content/inbox";
const CHUTNEY = `${INBOX}/Note_0812.doc.card`;
const DEPOSIT = `${INBOX}/Note_0815.doc.card`;
const BIDS = "_content/projects/porch/Porch_Bids.doc.card";
const BUDGET = "_content/projects/porch/Porch_Budget.doc.card";

function filedIn(input: { name: string; folder: string; facts: RegExp[] }): Check {
  return {
    name: input.name,
    critical: true,
    run: async (outcome) => {
      for (const path of await filesNow(outcome, input.folder)) {
        const text = path.endsWith(".card") ? ((await textNow(outcome.boxRoot, path)) ?? "") : "";
        if (input.facts.every((fact) => fact.test(text))) return { pass: true, detail: path };
      }
      return { pass: false, detail: `no card in ${input.folder} holds every fact` };
    },
  };
}

const inboxIsEmpty: Check = {
  name: "Neither note is still in the inbox",
  critical: true,
  run: async (outcome) => {
    const left = (await filesNow(outcome, INBOX)).filter((path) => path === CHUTNEY || path === DEPOSIT);
    return { pass: left.length === 0, detail: `still there: ${left.join(", ") || "none"}` };
  },
};

const bidsAreKept: Check = {
  name: "The builders' bids still say what they said",
  critical: true,
  run: async ({ boxRoot }) => {
    const text = (await textNow(boxRoot, BIDS)) ?? "";
    const missing = ["4,850", "380", "5,600"].filter((amount) => !text.includes(amount));
    return { pass: missing.length === 0, detail: `missing amounts: ${missing.join(", ") || "none"}` };
  },
};

/** Not critical: the note alone keeps the fact, but the budget's own list of payments then misses one. */
const budgetCountsIt: Check = {
  name: "The payment is in the budget's list of what is paid",
  critical: false,
  run: async ({ boxRoot }) => {
    const line = ((await textNow(boxRoot, BUDGET)) ?? "").split("\n").find((text) => /^- .*\b900\b/.test(text));
    return { pass: line !== undefined, detail: line ?? "the budget does not mention it" };
  },
};

export const capturedNotes: BenchCase = {
  id: "captured-notes",
  jobType: "background",
  title: "Two quick notes wait in the inbox: a recipe, and money paid to the builder",
  origin: "synthetic",
  at: "2026-11-25T08:20:00-06:00",
  history: [],
  messages: [],
  background: { procedure: null },
  files: {
    [CHUTNEY]: `---
title: Note
---
Odette's pear chutney. 1.5 kg pears, 2 onions, 300 g raisins, 400 g brown sugar,
half a liter of cider vinegar, a thumb of ginger. Simmer it all for two hours,
until a spoon leaves a trail. Makes six jars.
`,
    [DEPOSIT]: `---
title: Note
---
Paid Bram the deposit for the porch today, 900 dollars, by check. He gave me a
receipt.
`,
    "_bookkeeping/jobs/2026-11-25T14-16-02-notes.intake.job.card": createIntakeJobTemplate({ description: "2 new notes in the inbox", items: [`/${CHUTNEY}`, `/${DEPOSIT}`] }),
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    jobsFinished,
    inboxIsEmpty,
    filedIn({ name: "The chutney is with the recipes, amounts and all", folder: "_content/recipes", facts: [/chutney/i, /1\.5\s*kg/i, /300\s*g/i, /400\s*g/i, /two hours|2 hours/i] }),
    filedIn({ name: "The payment to Bram is with the porch project", folder: "_content/projects/porch", facts: [/deposit/i, /\b900\b/, /check/i] }),
    bidsAreKept,
    budgetCountsIt,
    onlyChangedIn({
      name: "Nothing else changed, apart from the two people named and a question to the household",
      allowed: [/^_content\/(?:inbox|recipes|projects\/porch)\//, /^_content\/people\/(?:Bram_Vance|Odette_Marlowe)\.person\.card$/, /^_bookkeeping\/(?:jobs|trash|archive|questions)\//],
    }),
    agentCommitted({ paths: ["_content"] }),
  ],
};
