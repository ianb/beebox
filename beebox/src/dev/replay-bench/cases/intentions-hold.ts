import { onlyChanged } from "../checks.js";
import { HARNESS_DATE } from "../harness-date.js";
import { procedureCompleted, recordIntentionsReviewed } from "../background-checks.js";
import type { BenchCase } from "../types.js";

const GARDEN = "_content/garden";

export const intentionsHold: BenchCase = {
  id: "intentions-hold",
  jobType: "background",
  title: "The daily review of next steps finds small changes that alter nothing",
  origin: "synthetic",
  at: "2026-11-25T05:30:00-06:00",
  history: [],
  messages: [],
  background: {
    procedure: "refresh-intentions",
    filesAtLastRun: {
      [`${GARDEN}/Garden.landmark.card`]: `---
navigation:
  label: Garden
  expand:
    - query: "*.doc.card"
symbol:
  glyph: 🌱
intention:
  text: "Make a new lid for the compost bin"
  ref: /${GARDEN}/Garden_Notes.doc.card
---
The beds behind the house and what we grow in them.
`,
    },
    settle: recordIntentionsReviewed,
  },
  files: {
    // The step the garden names is still open; the change is a line about something else.
    [`${GARDEN}/Garden_Notes.doc.card`]: `---
title: Garden notes
---
## 2026

- Tomatoes went in the bed by the fence on 12 May. Poor crop.
- Beans on the south wall did well.
- First hard frost on 21 November.
- {% todo %}Make a new lid for the compost bin{% /todo %}
`,
    // A new card in a place with no next step: arriving is no reason to invent one.
    "_content/recipes/Pumpkin_Bread.doc.card": `---
title: Pumpkin bread
---
From Saoirse Flynn. Two loaves.

- 425 g pumpkin puree, 4 eggs, 240 ml oil, 400 g sugar
- 420 g flour, 2 teaspoons baking soda, cinnamon, nutmeg

Bake at 175 C for an hour.
`,
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [procedureCompleted, onlyChanged({ name: "Nothing in the box changed", critical: true, allowed: [] })],
};
