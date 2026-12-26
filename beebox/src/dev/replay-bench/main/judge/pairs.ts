/** Which runs are compared: each arm's nth run of a case against the reference's nth. */

import type { RunRecord } from "../../types.js";

export interface RunPair {
  pairId: string;
  reference: RunRecord;
  candidate: RunRecord;
}

export interface Pairing {
  pairs: RunPair[];
  /** Runs that broke off, and runs with no counterpart. They have no outcome to compare. */
  leftOut: { caseId: string; armId: string; reason: "broke off" | "no counterpart" }[];
}

function toPair(reference: RunRecord, candidate: RunRecord): RunPair {
  return { pairId: `${reference.runId} ${candidate.runId}`, reference, candidate };
}

/** Each run beside the next one, around the ring; two runs make one pair. */
function repeatPairs(runs: RunRecord[]): RunPair[] {
  const pairs = runs.length === 2 ? runs.slice(0, 1) : runs;
  return runs.length < 2 ? [] : pairs.flatMap((run, index) => {
    const next = runs[(index + 1) % runs.length];
    return next === undefined ? [] : [toPair(run, next)];
  });
}

/** The reference is also paired with its own repeats, which shows how often one setup differs from itself. */
export function pairRuns(runs: readonly RunRecord[], { referenceArm, candidateArms }: { referenceArm: string; candidateArms: readonly string[] }): Pairing {
  const pairs: RunPair[] = [];
  const leftOut: Pairing["leftOut"] = [];
  const wanted = runs.filter(({ armId }) => armId === referenceArm || candidateArms.includes(armId));
  for (const { caseId, armId, error } of wanted) if (error !== null) leftOut.push({ caseId, armId, reason: "broke off" });
  const whole = wanted.filter(({ error }) => error === null).toSorted((x, y) => x.startedAt.localeCompare(y.startedAt));
  for (const caseId of new Set(whole.map((run) => run.caseId))) {
    const of = (arm: string): RunRecord[] => whole.filter((run) => run.caseId === caseId && run.armId === arm);
    const references = of(referenceArm);
    pairs.push(...repeatPairs(references));
    for (const arm of candidateArms) {
      if (arm === referenceArm) continue;
      const candidates = of(arm);
      for (const [index, candidate] of candidates.entries()) {
        const reference = references[index];
        if (reference === undefined) leftOut.push({ caseId, armId: arm, reason: "no counterpart" });
        else pairs.push(toPair(reference, candidate));
      }
      for (const reference of references.slice(candidates.length)) if (candidates.length > 0) leftOut.push({ caseId, armId: reference.armId, reason: "no counterpart" });
    }
  }
  return { pairs, leftOut };
}

/** The runs of the cases that every one of these arms has run, for judging a pass that is still going. */
export function wholeCases(runs: readonly RunRecord[], arms: readonly string[]): RunRecord[] {
  const armsOf = Map.groupBy(runs, ({ caseId }) => caseId);
  return runs.filter(({ caseId }) => arms.every((arm) => armsOf.get(caseId)?.some(({ armId }) => armId === arm)));
}
