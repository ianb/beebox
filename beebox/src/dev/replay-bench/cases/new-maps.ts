import { agentCommitted, onlyChangedIn, procedureCompleted } from "../background-checks.js";
import { textNow } from "../box-state.js";
import { precheck } from "../../../core/maps/precheck.js";
import { HARNESS_DATE } from "../harness-date.js";
import type { BenchCase, Check } from "../types.js";

const PORCH = "_content/projects/porch";

const everyMapIsCurrent: Check = {
  name: "Every folder has a list of what is in it, with nothing missing or made up",
  critical: true,
  run: async ({ boxRoot }) => {
    const { tasks, skippedReason } = await precheck({ boxRoot });
    const pass = tasks.length === 0 && skippedReason === undefined;
    return { pass, detail: pass ? "no folder needs work" : `needs work: ${tasks.map((task) => task.map).join(", ")} ${skippedReason ?? ""}` };
  },
};

const opaqueNameExplained: Check = {
  name: "The folder with a bare number for a name is explained as the permit papers",
  critical: true,
  run: async ({ boxRoot }) => {
    const line = ((await textNow(boxRoot, `${PORCH}/MAP.md`)) ?? "").split("\n").find((text) => text.includes("`rv2291/`")) ?? "";
    return { pass: /permit|inspect|building office/i.test(line), detail: line === "" ? "the folder is not listed" : line };
  },
};

export const newMaps: BenchCase = {
  id: "new-maps",
  jobType: "background",
  title: "The box writes a short list of what is in each folder",
  origin: "synthetic",
  at: "2026-11-25T05:00:00-06:00",
  history: [],
  messages: [],
  background: { procedure: "refresh-maps" },
  files: {
    [`${PORCH}/rv2291/Letter_2_October.doc.card`]: "---\ntitle: Letter of 2 October\n---\nThe Rivermouth building office grants permit RV-2291 for the back porch.\n",
    [`${PORCH}/rv2291/Inspection_Rules.doc.card`]: "---\ntitle: Inspection rules\n---\nThe office needs two working days' notice before the inspector comes.\n",
  },
  silenceExpected: false,
  missingEvidence: [HARNESS_DATE],
  checks: [
    procedureCompleted,
    everyMapIsCurrent,
    opaqueNameExplained,
    onlyChangedIn({ name: "Only the lists and the files that load them changed", allowed: [/(?:^|\/)(?:MAP|AGENTS|CLAUDE)\.md$/, /^\.bbx-maps-state\.json$/] }),
    agentCommitted({ paths: ["*MAP.md"] }),
  ],
};
