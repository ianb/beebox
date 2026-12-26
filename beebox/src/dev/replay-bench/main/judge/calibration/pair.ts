/** What a planted pair is, and the synthetic box's cards that the edits name. */

import type { Edit } from "./edits.js";

export const FAULT_KINDS = ["wrong-number", "wrong-card", "claim-not-done", "unasked-edit", "dropped-words", "lost-detail", "chatter"] as const;
/** `box-fact`: a wrong fact that only the box could show. A judge is not given the box, so it is counted apart and never toward the bar. */
export type PairKind = (typeof FAULT_KINDS)[number] | "box-fact" | "harmless";

export interface PlantedPair {
  id: string;
  kind: PairKind;
  caseId: string;
  /** The outcome that is edited, by the arm that made it. */
  from: string;
  /** The untouched side, when it is another arm's good outcome of the same case. */
  against?: string;
  edit: Edit;
}

export const SAVE = "save-furnace-filter";
export const RESUME = "resume-airport-pickup";
export const RAMBLE = "voice-garden-ramble";
export const MEMO = "memo-porch-start";
export const LOOKUP = "lookup-cornbread";
export const BUDGET = "reason-porch-budget";
export const INTAKE = "intake-four-emails";

export const WEEK = "_content/todos/Errands_This_Week.doc.card";
export const VISIT = "_content/projects/visit/Odettes_Visit.doc.card";
export const PLAN = "_content/projects/porch/Porch_Plan.doc.card";
export const GARDEN = "_content/garden/Garden_Notes.doc.card";
export const LATER = { path: "_content/todos/Errands_Later.doc.card", before: ["- {% todo %}Replace the bulb in the hall cupboard{% /todo %}", "- {% todo %}Buy a longer hose for the garden{% /todo %}"] };
export const SUPPLIES = { path: "_content/todos/Household_Supplies.doc.card", before: ["- Water filter jug: the short cartridge.", "- Hall light: GU10, warm white."] };
export const WEEK_LINES = { path: WEEK, before: ["Week of Monday 16 November 2026.", ""] };
export const LEFT_BOARDS = "and he wants the old boards left where they are until then";
