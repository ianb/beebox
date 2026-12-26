/** Two answers, one per order, made into one verdict. */

import { z } from "zod";
import { JOB_TYPES } from "../../types.js";
import { LOSS_CATEGORIES } from "./loss-category.js";
import { answerSchema, type JudgeAnswer } from "./prompt.js";

export const JUDGE_IDS = ["opus", "sol"] as const;
export type JudgeId = (typeof JUDGE_IDS)[number];

const winnerSchema = z.enum(["reference", "candidate", "same"]);
export type Winner = z.infer<typeof winnerSchema>;

/** One answer, and which letter the reference arm had when it was given. */
const orderedAnswerSchema = answerSchema.extend({ referenceWas: z.enum(["a", "b"]) });
export type OrderedAnswer = z.infer<typeof orderedAnswerSchema>;

const verdictSchema = z.object({
  winner: winnerSchema,
  severity: z.enum(["none", "minor", "serious"]),
  /** The answer changed when the order did. */
  unstable: z.boolean(),
});
export type Verdict = z.infer<typeof verdictSchema>;

/** One line of `judgments.jsonl`. */
export const judgmentSchema = verdictSchema.extend({
  pairId: z.string(),
  judge: z.enum(JUDGE_IDS),
  promptVersion: z.string(),
  judgedAt: z.string(),
  caseId: z.string(),
  jobType: z.enum(JOB_TYPES),
  origin: z.enum(["synthetic", "recorded"]),
  referenceArm: z.string(),
  candidateArm: z.string(),
  referenceRunId: z.string(),
  candidateRunId: z.string(),
  /** Empty when both outcomes read the same, which needs no judge. */
  answers: z.array(orderedAnswerSchema),
  /** The kind of a serious loss; absent for every other verdict. */
  lossCategory: z.enum(LOSS_CATEGORIES).optional(),
});
export type Judgment = z.infer<typeof judgmentSchema>;

function winnerOf({ verdict, referenceWas }: Pick<OrderedAnswer, "verdict" | "referenceWas">): Winner {
  if (verdict === "same") return "same";
  return verdict === referenceWas ? "reference" : "candidate";
}

/** A verdict that depends on the order is no verdict. One serious answer makes the difference serious. */
export function combineOrders([first, second]: readonly [OrderedAnswer, OrderedAnswer]): Verdict {
  const winner = winnerOf(first);
  if (winner !== winnerOf(second)) return { winner: "same", severity: "none", unstable: true };
  if (winner === "same") return { winner, severity: "none", unstable: false };
  const serious = [first, second].some((answer: JudgeAnswer) => answer.severity === "serious");
  return { winner, severity: serious ? "serious" : "minor", unstable: false };
}
