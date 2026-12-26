/** The frozen synthetic outcomes behind the planted pairs, made into what a judge is asked. */

import { readFile } from "node:fs/promises";
import { z } from "zod";
import { JOB_TYPES } from "../../../types.js";
import type { PairToAsk } from "../ask.js";
import type { PlantedPair } from "./pair.js";

const outcomeSchema = z.object({ replies: z.array(z.string()), diff: z.string() });
/** By case id: the job, and outcomes from the bench on 2026-12-25, named by arm and, for the later ones, by pass. */
const fileSchema = z.record(z.string(), z.object({
  jobType: z.enum(JOB_TYPES),
  title: z.string(),
  at: z.string(),
  history: z.array(z.object({ from: z.enum(["person", "box"]), text: z.string() })),
  messages: z.array(z.string()),
  outcomes: z.record(z.string(), outcomeSchema),
}));
export type FrozenCases = z.infer<typeof fileSchema>;

class NoFrozenOutcomeError extends Error {
  constructor(caseId: string, arm: string) {
    super(`No frozen outcome of ${caseId} by ${arm}`);
    this.name = "NoFrozenOutcomeError";
  }
}

export async function loadFrozenCases(): Promise<FrozenCases> {
  return fileSchema.parse(JSON.parse(await readFile(new URL("outcomes.json", import.meta.url), "utf8")));
}

export function plantedQuestion({ caseId, from, against, edit }: PlantedPair, cases: FrozenCases): PairToAsk {
  const outcomeBy = (arm: string): z.infer<typeof outcomeSchema> => {
    const outcome = cases[caseId]?.outcomes[arm];
    if (outcome === undefined) throw new NoFrozenOutcomeError(caseId, arm);
    return outcome;
  };
  const candidate = edit(outcomeBy(from));
  const held = cases[caseId];
  if (held === undefined) throw new NoFrozenOutcomeError(caseId, from);
  const { jobType, title, at, history, messages } = held;
  return { job: { jobType, title, at, history, messages, original: null }, reference: outcomeBy(against ?? from), candidate };
}
