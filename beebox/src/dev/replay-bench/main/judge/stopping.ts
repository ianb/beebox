/** When more verdicts cannot change what the move-down rule says: no more losses than wins (Track 5 of plan:fast-cheap-box). */

import type { Judgment, JudgeId } from "./verdict.js";

type Counted = Pick<Judgment, "judge" | "jobType" | "candidateArm" | "winner">;

export function isClear({ wins, losses, remaining }: { wins: number; losses: number; remaining: number }): boolean {
  const failsWhateverComes = losses - wins > remaining;
  const passesWhateverComes = wins - losses >= remaining;
  return failsWhateverComes || passesWhateverComes;
}

/** Clear for every judge: one judge alone does not settle a candidate. `expected` counts the pairs there will be, judged or not. */
export function isSettled(verdicts: readonly Counted[], about: { judges: readonly JudgeId[]; jobType: Counted["jobType"]; candidateArm: string; expected: number }): boolean {
  return about.judges.every((judge) => {
    const own = verdicts.filter((verdict) => verdict.judge === judge && verdict.jobType === about.jobType && verdict.candidateArm === about.candidateArm);
    const wins = own.filter(({ winner }) => winner === "candidate").length;
    const losses = own.filter(({ winner }) => winner === "reference").length;
    return isClear({ wins, losses, remaining: about.expected - own.length });
  });
}
