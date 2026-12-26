/** The verdicts as text: counts, shares and kinds of loss, and never what was said. */

import { averageOverChats, judgeAgreement, summarizeJudgments } from "./summary.js";
import type { Judgment, JudgeId } from "./verdict.js";

function percent(share: number): string {
  return `${String(Math.round(share * 100))}%`;
}

function setup({ candidateArm, referenceArm }: { candidateArm: string; referenceArm: string }): string {
  return (candidateArm === referenceArm ? `${candidateArm} (repeat)` : candidateArm).padEnd(14);
}

function lossKinds(judgments: readonly Judgment[]): string[] {
  const counts = new Map<string, number>();
  for (const { judge, candidateArm, referenceArm, lossCategory } of judgments) {
    if (lossCategory === undefined) continue;
    const key = `${judge.padEnd(5)} ${setup({ candidateArm, referenceArm })} ${lossCategory}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].toSorted(([x], [y]) => x.localeCompare(y)).map(([key, count]) => `${key}: ${String(count)}`);
}

export function verdictReport(judgments: readonly Judgment[], judges: readonly JudgeId[]): string {
  const rows = summarizeJudgments(judgments).toSorted((x, y) => x.judge.localeCompare(y.judge) || x.jobType.localeCompare(y.jobType) || x.candidateArm.localeCompare(y.candidateArm));
  const lines = rows.map((row) => `${row.judge.padEnd(5)} ${row.jobType.padEnd(12)} ${setup(row)} pairs ${String(row.pairs).padStart(3)}  wins ${String(row.wins)}  losses ${String(row.losses)} (${String(row.seriousLosses)} serious)  same ${String(row.same)} (${String(row.unstable)} unstable)`);
  const chats = averageOverChats(judgments).map((row) => `${row.judge.padEnd(5)} ${setup(row)} ${String(row.chats)} chats: wins ${percent(row.wins)}  losses ${percent(row.losses)}  serious ${percent(row.seriousLosses)}`);
  const [one, other] = judges;
  const agreement = one === undefined || other === undefined ? null : judgeAgreement(judgments, [one, other]);
  return [
    ...lines, "Averaged over chats:", ...chats, "Serious losses by kind:", ...lossKinds(judgments),
    ...(agreement === null ? [] : [`agreement: ${String(agreement.agreed)}/${String(agreement.pairs)}, opposite ${String(agreement.opposite)}`]),
  ].join("\n");
}
