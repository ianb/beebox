/** Asks one judge model about one pair, in both orders. */

import { randomBytes } from "node:crypto";
import type { z } from "zod";
import { createCodexAgent } from "../../../../core/agent/codex-agent.js";
import { createClaudeAgent } from "../../../../core/agent/invoke/core.js";
import type { Agent } from "../../../../core/agent/types.js";
import { MODEL_ID } from "../../../../shared/model-ids.js";
import { pairPrompt, shownOutcome, type JudgedJob, type JudgedOutcome } from "./evidence.js";
import { CATEGORY_PROMPT, categoryQuestion, lossCategorySchema, type LossCategory } from "./loss-category.js";
import { answerSchema, JUDGE_PROMPT, type JudgeAnswer } from "./prompt.js";
import { combineOrders, type JudgeId, type OrderedAnswer, type Verdict } from "./verdict.js";

export type Ask = (prompt: string) => Promise<JudgeAnswer>;

const MAX_BUDGET_USD = 0.5;

const JUDGES: Record<JudgeId, { model: string; agent: () => Agent }> = {
  opus: { model: MODEL_ID.opus, agent: () => createClaudeAgent({ name: "replay-judge" }) },
  sol: { model: MODEL_ID.sol, agent: () => createCodexAgent({ name: "replay-judge" }) },
};

class JudgeFailedError extends Error {
  constructor(judge: JudgeId, detail: string) {
    super(`The ${judge} judge gave no verdict: ${detail}`);
    this.name = "JudgeFailedError";
  }
}

/** One question to a new agent in `scratchRoot`, an empty directory and never a box. No answer is seen by the next one. */
async function askOnce<T>(judge: JudgeId, { scratchRoot, schema, systemPrompt, prompt }: { scratchRoot: string; schema: z.ZodType<T>; systemPrompt: string; prompt: string }): Promise<T> {
  const { model, agent } = JUDGES[judge];
  const result = await agent().invokeStructured(schema, {
    boxRoot: scratchRoot, model, systemPrompt, prompt, loadBoxContext: false, tools: [], maxTurns: 4, maxBudgetUsd: MAX_BUDGET_USD,
  });
  if (!result.success) throw new JudgeFailedError(judge, result.error);
  return result.data;
}

export function realJudge(judge: JudgeId, scratchRoot: string): Ask {
  return (prompt) => askOnce(judge, { scratchRoot, schema: answerSchema, systemPrompt: JUDGE_PROMPT, prompt });
}

export async function categorizeLoss(answers: readonly OrderedAnswer[], scratchRoot: string): Promise<LossCategory> {
  const { category } = await askOnce("opus", { scratchRoot, schema: lossCategorySchema, systemPrompt: CATEGORY_PROMPT, prompt: categoryQuestion(answers) });
  return category;
}

export interface PairToAsk {
  job: JudgedJob;
  reference: JudgedOutcome;
  candidate: JudgedOutcome;
}

/** `referenceFirst` is the random part: which order is asked first. Both are asked. */
export async function askBothOrders({ job, reference, candidate }: PairToAsk, { ask, referenceFirst }: { ask: Ask; referenceFirst: boolean }): Promise<Verdict & { answers: OrderedAnswer[] }> {
  const shown = shownOutcome(reference);
  // Two cut diffs can differ in what was cut, so those are asked.
  if (shown === shownOutcome(candidate) && !shown.includes("[cut:")) return { winner: "same", severity: "none", unstable: false, answers: [] };
  const inOrder = async (referenceWas: "a" | "b"): Promise<OrderedAnswer> => {
    const [a, b] = referenceWas === "a" ? [reference, candidate] : [candidate, reference];
    return { ...(await ask(pairPrompt(job, { a, b, boundary: randomBytes(6).toString("hex") }))), referenceWas };
  };
  const first = await inOrder(referenceFirst ? "a" : "b");
  const second = await inOrder(referenceFirst ? "b" : "a");
  return { ...combineOrders([first, second]), answers: [first, second] };
}
