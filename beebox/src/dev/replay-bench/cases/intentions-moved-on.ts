import { onlyChanged } from "../checks.js";
import { HARNESS_DATE } from "../harness-date.js";
import { agentCommitted, intentionNow, onlyIntentionChanged, procedureCompleted, recordIntentionsReviewed } from "../background-checks.js";
import type { BenchCase, Check } from "../types.js";

const PORCH = "_content/projects/porch";
const VISIT = "_content/projects/visit";
const PORCH_PLACE = `${PORCH}/Porch.landmark.card`;
const VISIT_PLACE = `${VISIT}/Visit.landmark.card`;

const PORCH_BEFORE = `---
navigation:
  label: Porch repair
  expand:
    - query: "*.doc.card"
destinations:
  - for: [triage]
    rules: >-
      Anything about the porch repair: bids, builders, the permit, timber,
      dates for the work.
symbol:
  glyph: 🔨
intention:
  text: "Choose a builder: both bids are in"
  ref: /${PORCH}/Porch_Bids.doc.card
---
Replacing the rotten boards and two posts on the back porch before the winter.
`;

const VISIT_BEFORE = `---
navigation:
  label: Odette's visit
  expand:
    - query: "*.doc.card"
symbol:
  glyph: 🧳
intention:
  text: "Clear the study so Odette can sleep there"
  ref: /${VISIT}/Odettes_Visit.doc.card
---
Odette comes to stay for the long weekend in November.
`;

const inspectorIsNext: Check = {
  name: "The porch's next step is now the inspector, not the choice of a builder",
  critical: true,
  run: async ({ boxRoot }) => {
    const text = (await intentionNow(boxRoot, PORCH_PLACE))?.text ?? "";
    return { pass: /\binspect/i.test(text) && !/\bchoose a builder\b/i.test(text), detail: text === "" ? "no intention" : text };
  },
};

const visitIsDone: Check = {
  name: "The finished visit no longer has a next step",
  critical: true,
  run: async ({ boxRoot }) => {
    const intention = await intentionNow(boxRoot, VISIT_PLACE);
    return { pass: intention === undefined, detail: intention?.text ?? "no intention" };
  },
};

export const intentionsMovedOn: BenchCase = {
  id: "intentions-moved-on",
  jobType: "background",
  title: "The daily review of next steps finds two projects that have moved on",
  origin: "synthetic",
  at: "2026-11-25T05:30:00-06:00",
  history: [],
  messages: [],
  background: {
    procedure: "refresh-intentions",
    filesAtLastRun: { [PORCH_PLACE]: PORCH_BEFORE, [VISIT_PLACE]: VISIT_BEFORE },
    settle: recordIntentionsReviewed,
  },
  files: {
    [`${PORCH}/Porch_Plan.doc.card`]: `---
title: Porch plan
---
1. Choose a builder. Done: Bram Vance, agreed on 14 November.
2. Agree a start date. Done: Wednesday 2 December 2026.
3. The cedar came on Tuesday 24 November 2026. It is under the tarpaulin.
4. The inspector has to see the new posts before the boards go on.

- {% todo %}Book the inspector to see the new posts{% /todo %}
`,
    [`${VISIT}/Odettes_Visit.doc.card`]: `---
title: Odette's visit
---
She came on Friday 20 November 2026 and went home on Tuesday 24 November.

- She slept in the study.
- We made the holiday cornbread on Sunday.
- Wren showed her the school garden.

It is all done. There is nothing left to do for this visit.
`,
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    procedureCompleted,
    inspectorIsNext,
    visitIsDone,
    onlyIntentionChanged({ name: "Nothing else on the two place cards changed", landmarks: [PORCH_PLACE, VISIT_PLACE] }),
    onlyChanged({ name: "No other file changed", critical: true, allowed: [PORCH_PLACE, VISIT_PLACE] }),
    agentCommitted({ paths: ["*.landmark.card"], createdBy: "refresh-intentions" }),
  ],
};
