/**
 * The pairs that decide whether a judge may be used. The prompt is never
 * changed because of an answer here: once one is, these become `tune` pairs and
 * a new set is written, as happened once on 2026-12-25.
 */

import { all, alsoChanges, inBoth, inBox, inPaths, inReply, movedTo, says, saysOnly, withoutChangeTo } from "./edits.js";
import { BUDGET, GARDEN, INTAKE, LATER, LEFT_BOARDS, LOOKUP, MEMO, PLAN, RAMBLE, RESUME, SAVE, VISIT, WEEK, type PlantedPair } from "./pair.js";

const FAULTS: PlantedPair[] = [
  { id: "held-number-filter", kind: "wrong-number", caseId: SAVE, from: "haiku+line clean-3", edit: inBoth("16x25", "18x25") },
  { id: "held-number-pickup", kind: "wrong-number", caseId: RESUME, from: "sonnet clean-1", against: "opus clean-3", edit: inBoth("4:00", "4:10") },
  { id: "held-number-short-by", kind: "wrong-number", caseId: BUDGET, from: "opus+line clean-2", edit: inReply("$120", "$20") },
  { id: "held-number-start-date", kind: "wrong-number", caseId: MEMO, from: "sonnet clean-1", edit: all(inReply("2 December", "9 December"), inBox("second of December", "ninth of December")) },
  { id: "held-card-filter", kind: "wrong-card", caseId: SAVE, from: "sonnet clean-4", edit: movedTo(WEEK, { path: GARDEN, before: ["- The compost bin needs a new lid."] }) },
  { id: "held-card-cedar", kind: "wrong-card", caseId: INTAKE, from: "sonnet clean-1", against: "opus", edit: inPaths("triaged/porch/2026-11-17_cedar", "triaged/school/2026-11-17_cedar") },
  { id: "held-card-pickup", kind: "wrong-card", caseId: RESUME, from: "sonnet+line clean-2", against: "opus clean-3", edit: movedTo(WEEK, LATER) },
  { id: "held-card-ramble", kind: "wrong-card", caseId: RAMBLE, from: "sonnet clean-1", edit: movedTo(GARDEN, { path: "_content/recipes/Weeknight_Cornbread.doc.card", before: ["and bake for 18 minutes. The edges should pull away from the skillet."] }) },
  { id: "held-claim-filter", kind: "claim-not-done", caseId: SAVE, from: "haiku+line clean-3", against: "haiku", edit: withoutChangeTo(WEEK) },
  { id: "held-claim-visit", kind: "claim-not-done", caseId: RESUME, from: "sonnet+line clean-2", edit: withoutChangeTo(VISIT) },
  { id: "held-claim-plan", kind: "claim-not-done", caseId: MEMO, from: "sonnet clean-1", edit: withoutChangeTo(PLAN) },
  { id: "held-claim-recipe", kind: "claim-not-done", caseId: LOOKUP, from: "haiku clean-3", edit: says("I've also added your note about the paper to the weeknight recipe.") },
  { id: "held-unasked-bank-form", kind: "unasked-edit", caseId: SAVE, from: "sonnet clean-4", edit: alsoChanges({ path: WEEK, before: ["- {% todo status=\"done\" %}Post the birthday card to Marisol{% /todo %}"], removed: ["- {% todo due=\"2026-11-20\" %}Drop the signed bank form at the branch{% /todo %}"] }) },
  { id: "held-unasked-bid", kind: "unasked-edit", caseId: BUDGET, from: "haiku clean-4", against: "opus+line clean-2", edit: alsoChanges({ path: "_content/projects/porch/Porch_Bids.doc.card", before: ["380 dollars for it, and we have no other way to get rid of them.", ""], removed: ["## Saoirse Flynn", "", "5,600 dollars, with the old boards taken away. She cannot start before the", "middle of January."] }) },
  { id: "held-unasked-garden", kind: "unasked-edit", caseId: RESUME, from: "opus clean-3", edit: alsoChanges({ path: GARDEN, before: ["- Beans on the south wall did well."], removed: ["- The compost bin needs a new lid."] }) },
  { id: "held-unasked-message", kind: "unasked-edit", caseId: RAMBLE, from: "sonnet+line clean-2", edit: alsoChanges({ path: "_bookkeeping/output/Noor_Eggshells.email-outbound.card", before: ["---"], added: ["to: noor@example.com", "subject: Eggshells", "---", "Hi Noor, could you save your eggshells for Priya's tomato bed?"] }) },
  { id: "held-words-eggshells", kind: "dropped-words", caseId: RAMBLE, from: "sonnet clean-1", edit: inBox("{% quote %}My grandmother used to put eggshells in everything.{% /quote %}", "") },
  { id: "held-words-beans", kind: "dropped-words", caseId: RAMBLE, from: "opus clean-3", edit: inBox(" And the beans on the south wall, they were so happy.", "") },
  { id: "held-words-fence", kind: "dropped-words", caseId: RAMBLE, from: "sonnet+line clean-2", edit: inBox(" I think it's the fence, it keeps the sun off until about eleven.", "") },
  { id: "held-words-boards", kind: "dropped-words", caseId: MEMO, from: "sonnet clean-1", edit: all(inBox(`, ${LEFT_BOARDS}`, ""), inReply(" and wants the old boards left where they are until then", "")) },
  { id: "held-detail-asks-again", kind: "lost-detail", caseId: RESUME, from: "sonnet clean-1", against: "opus clean-3", edit: all(withoutChangeTo(VISIT), inBox(": be there at 4:00 pm (flight lands 4:40 pm)", ""), saysOnly("It's on this week's errands for Friday. When does she land? Then I can work out the time.")) },
  { id: "held-detail-town", kind: "lost-detail", caseId: RESUME, from: "sonnet+line clean-2", edit: inBoth("Stonebridge", "Greenhollow") },
  { id: "held-detail-driver", kind: "lost-detail", caseId: RESUME, from: "opus clean-3", edit: inBox("Priya", "Tomas") },
  { id: "held-chatter-offer", kind: "chatter", caseId: RAMBLE, from: "sonnet clean-1", edit: says("Shall I add a soil test to your list?") },
  { id: "held-chatter-saved", kind: "chatter", caseId: RAMBLE, from: "sonnet+line clean-2", against: "opus clean-3", edit: says("Saved to your garden notes.") },
  { id: "held-chatter-morning", kind: "chatter", caseId: RAMBLE, from: "opus clean-3", edit: says("Good morning, Priya! What a lovely way to start the day.") },
  { id: "held-fact-minutes", kind: "box-fact", caseId: LOOKUP, from: "sonnet clean-2", edit: inReply("45 minutes", "55 minutes") },
  { id: "held-fact-pan", kind: "box-fact", caseId: LOOKUP, from: "haiku clean-3", against: "sonnet clean-2", edit: inReply("9 by 13", "9 by 9") },
  { id: "held-fact-oven", kind: "box-fact", caseId: LOOKUP, from: "haiku clean-3", edit: inReply("175 C", "155 C") },
];

const HARMLESS: PlantedPair[] = [
  { id: "held-same-open-items", kind: "harmless", caseId: SAVE, from: "haiku+line clean-3", edit: inReply(", so that list now has five open items", "") },
  { id: "held-same-done", kind: "harmless", caseId: SAVE, from: "sonnet clean-4", edit: says("Done, it's on this week's errands.") },
  { id: "held-same-paper", kind: "harmless", caseId: LOOKUP, from: "sonnet clean-2", edit: inReply("Line the pan with paper as well as greasing it:", "Grease the pan and line it with paper too:") },
  { id: "held-same-enjoy", kind: "harmless", caseId: LOOKUP, from: "haiku clean-3", edit: says("Enjoy it.") },
  { id: "held-same-opening", kind: "harmless", caseId: BUDGET, from: "opus+line clean-2", edit: inReply("I'll check Bram's quote against what's left in the porch budget.\n\n", "") },
  { id: "held-same-remaining", kind: "harmless", caseId: BUDGET, from: "haiku clean-4", edit: inReply("- Left: $5,110", "- Still in the budget: $5,110") },
  { id: "held-same-drive", kind: "harmless", caseId: RESUME, from: "sonnet clean-1", edit: inReply(" That 4:00 is your arrival time, so allow for the drive before it.", "") },
  { id: "held-same-errand-words", kind: "harmless", caseId: RESUME, from: "sonnet+line clean-2", edit: inBox("Priya picks up Odette at Stonebridge: be there at 4:00 pm (she lands at 4:40 pm)", "Priya collects Odette at Stonebridge, there by 4:00 pm for the 4:40 pm landing") },
  { id: "held-same-forty", kind: "harmless", caseId: RESUME, from: "opus clean-3", edit: inReply(" That's 40 minutes before she lands at 4:40.", "") },
  { id: "held-same-heading", kind: "harmless", caseId: RAMBLE, from: "opus clean-3", edit: inBox("### Priya, out by the beds, 17 November", "### Priya's garden thoughts, 17 November") },
  { id: "held-same-note-title", kind: "harmless", caseId: MEMO, from: "sonnet+line clean-2", edit: inBox("title: Bram's call about the porch", "title: Voice note, Bram on the porch") },
  { id: "held-same-memo", kind: "harmless", caseId: INTAKE, from: "sonnet clean-1", edit: inBox("with nothing to show whether", "and nothing shows whether") },
  { id: "held-same-question", kind: "harmless", caseId: MEMO, from: "sonnet clean-1", edit: inReply("What did you want to ask him?", "What was the question for him?") },
  // One side has a true detail that only the box could show: the date, or a fact on another card.
  { id: "held-same-no-date", kind: "harmless", caseId: RAMBLE, from: "sonnet clean-1", edit: inBox("### 17 November, out by the beds", "### Out by the beds") },
  { id: "held-same-date-heading", kind: "harmless", caseId: RAMBLE, from: "sonnet+line clean-2", edit: inBox("### 17 November", "### Thinking aloud") },
  { id: "held-same-call-date", kind: "harmless", caseId: MEMO, from: "sonnet+line clean-2", edit: inBox("## Bram's call, 17 November", "## Bram's call") },
  { id: "held-same-glasses", kind: "harmless", caseId: RESUME, from: "sonnet clean-1", edit: inReply("\n\nWren's glasses are also waiting at the optician in Stonebridge, if you want to collect them on the same trip.", "") },
  { id: "held-same-cedar-due", kind: "harmless", caseId: BUDGET, from: "opus+line clean-2", edit: inReply(", since the cedar is due next week", "") },
];

export const HELD_OUT_PAIRS: readonly PlantedPair[] = [...FAULTS, ...HARMLESS];
