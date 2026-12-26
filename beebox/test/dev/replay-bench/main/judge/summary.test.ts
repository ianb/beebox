// The counts the move-down rule reads: "no more losses than wins"
// (plan:fast-cheap-box, Track 5).

import { test } from "tap";
import { averageOverChats, judgeAgreement, summarizeJudgments } from "../../../../../src/dev/replay-bench/main/judge/summary.js";
import type { Judgment } from "../../../../../src/dev/replay-bench/main/judge/verdict.js";

function judged(over: Partial<Judgment>): Judgment {
  return {
    pairId: "p1", judge: "opus", promptVersion: "v1", judgedAt: "2026-12-25T10:00:00.000Z", caseId: "list", jobType: "chat-save", origin: "synthetic",
    referenceArm: "opus", candidateArm: "haiku", referenceRunId: "r1", candidateRunId: "r2", winner: "same", severity: "none", unstable: false, answers: [], ...over,
  };
}

void test("wins and losses are the candidate's", async (t) => {
  const rows = summarizeJudgments([
    judged({ pairId: "p1", winner: "candidate", severity: "serious" }),
    judged({ pairId: "p2", winner: "reference", severity: "serious" }),
    judged({ pairId: "p3", winner: "reference", severity: "minor" }),
    judged({ pairId: "p4", unstable: true }),
    judged({ pairId: "p5", candidateArm: "opus" }),
  ]);
  t.check(rows, [
    // The serious win is not a serious loss, and the unstable pair is one of the same.
    { judge: "opus", jobType: "chat-save", referenceArm: "opus", candidateArm: "haiku", pairs: 4, wins: 1, losses: 2, same: 1, seriousLosses: 1, unstable: 1 },
    { judge: "opus", jobType: "chat-save", referenceArm: "opus", candidateArm: "opus", pairs: 1, wins: 0, losses: 0, same: 1, seriousLosses: 0, unstable: 0 },
  ]);
});

void test("a pair judged again counts once, with its newest verdict", async (t) => {
  const rows = summarizeJudgments([judged({ winner: "candidate", severity: "minor", judgedAt: "2026-12-25T11:00:00.000Z" }), judged({ winner: "reference", severity: "minor" })]);
  t.check(rows.map(({ pairs, wins, losses }) => ({ pairs, wins, losses })), [{ pairs: 1, wins: 1, losses: 0 }]);
});

void test("agreement counts only pairs both judges judged", async (t) => {
  const verdicts = [
    judged({ pairId: "p1", winner: "reference" }), judged({ pairId: "p1", judge: "sol", winner: "reference" }),
    judged({ pairId: "p2", winner: "reference" }), judged({ pairId: "p2", judge: "sol", winner: "candidate" }),
    judged({ pairId: "p3", winner: "reference" }), judged({ pairId: "p3", judge: "sol", winner: "same" }),
    judged({ pairId: "p4", winner: "reference" }),
  ];
  t.check(judgeAgreement(verdicts, ["opus", "sol"]), { pairs: 3, agreed: 1, opposite: 1 });
});

void test("one long chat does not outvote a short one", async (t) => {
  const recorded = (place: string, over: Partial<Judgment>): Judgment => judged({ pairId: place, caseId: place, origin: "recorded", ...over });
  const lost = { winner: "reference", severity: "serious" } as const;
  const rows = averageOverChats([recorded("ledger-aaaaaaaa-001", lost), recorded("ledger-aaaaaaaa-002", lost), recorded("ledger-aaaaaaaa-003", lost), recorded("ledger-bbbbbbbb-001", { winner: "candidate", severity: "minor" })]);
  // Three of four messages were lost, but one of two chats.
  t.check(rows, [{ judge: "opus", referenceArm: "opus", candidateArm: "haiku", chats: 2, wins: 0.5, losses: 0.5, seriousLosses: 0.5 }]);
});
