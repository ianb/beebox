/** Verdicts counted per judge, job type and candidate, and how far two judges agree. Pure. */

import type { JobType } from "../../types.js";
import { chatOf } from "./chat.js";
import type { Judgment, JudgeId } from "./verdict.js";

export interface VerdictSummary {
  judge: JudgeId;
  jobType: JobType;
  referenceArm: string;
  /** The same as `referenceArm` where two repeats of it were compared. */
  candidateArm: string;
  pairs: number;
  /** Pairs the candidate won; a `loss` is one the reference won. */
  wins: number;
  losses: number;
  same: number;
  seriousLosses: number;
  /** Among `same`: pairs whose answer changed with the order. */
  unstable: number;
}

/** The newest judgment of each pair by each judge, so judging a pair again replaces its verdict. */
function latest(judgments: readonly Judgment[]): Judgment[] {
  const kept = new Map<string, Judgment>();
  for (const judgment of judgments) {
    const key = `${judgment.judge} ${judgment.pairId}`;
    const held = kept.get(key);
    if (held === undefined || held.judgedAt <= judgment.judgedAt) kept.set(key, judgment);
  }
  return [...kept.values()];
}

export function summarizeJudgments(judgments: readonly Judgment[]): VerdictSummary[] {
  const rows = new Map<string, VerdictSummary>();
  for (const { judge, jobType, referenceArm, candidateArm, winner, severity, unstable } of latest(judgments)) {
    const key = [judge, jobType, referenceArm, candidateArm].join(" ");
    const row = rows.get(key) ?? { judge, jobType, referenceArm, candidateArm, pairs: 0, wins: 0, losses: 0, same: 0, seriousLosses: 0, unstable: 0 };
    rows.set(key, {
      ...row,
      pairs: row.pairs + 1,
      wins: row.wins + (winner === "candidate" ? 1 : 0),
      losses: row.losses + (winner === "reference" ? 1 : 0),
      same: row.same + (winner === "same" ? 1 : 0),
      seriousLosses: row.seriousLosses + (winner === "reference" && severity === "serious" ? 1 : 0),
      unstable: row.unstable + (unstable ? 1 : 0),
    });
  }
  return [...rows.values()];
}

export interface ChatAverage {
  judge: JudgeId;
  referenceArm: string;
  candidateArm: string;
  chats: number;
  /** Shares of a chat's pairs, averaged over the chats, so each chat counts once. */
  wins: number;
  losses: number;
  seriousLosses: number;
}

export function averageOverChats(judgments: readonly Judgment[]): ChatAverage[] {
  const setups = new Map<string, Judgment[]>();
  for (const judgment of latest(judgments)) {
    const key = [judgment.judge, judgment.referenceArm, judgment.candidateArm].join(" ");
    setups.set(key, [...(setups.get(key) ?? []), judgment]);
  }
  return [...setups.values()].flatMap((own) => {
    const [first] = own;
    if (first === undefined) return [];
    const chats = [...Map.groupBy(own, chatOf).values()];
    const mean = (counts: (judgment: Judgment) => boolean): number => chats.reduce((sum, chat) => sum + chat.filter(counts).length / chat.length, 0) / chats.length;
    return [{
      judge: first.judge, referenceArm: first.referenceArm, candidateArm: first.candidateArm, chats: chats.length,
      wins: mean(({ winner }) => winner === "candidate"),
      losses: mean(({ winner }) => winner === "reference"),
      seriousLosses: mean(({ winner, severity }) => winner === "reference" && severity === "serious"),
    }];
  });
}

export interface Agreement {
  /** Pairs both judges judged. */
  pairs: number;
  agreed: number;
  /** One judge preferred the side the other judged worse. */
  opposite: number;
}

export function judgeAgreement(verdicts: readonly Pick<Judgment, "judge" | "pairId" | "winner">[], [one, other]: readonly [JudgeId, JudgeId]): Agreement {
  const of = (judge: JudgeId): Map<string, Judgment["winner"]> => new Map(verdicts.filter((verdict) => verdict.judge === judge).map(({ pairId, winner }) => [pairId, winner]));
  const others = of(other);
  const result: Agreement = { pairs: 0, agreed: 0, opposite: 0 };
  for (const [pairId, winner] of of(one)) {
    const second = others.get(pairId);
    if (second === undefined) continue;
    result.pairs += 1;
    if (second === winner) result.agreed += 1;
    else if (second !== "same" && winner !== "same") result.opposite += 1;
  }
  return result;
}
