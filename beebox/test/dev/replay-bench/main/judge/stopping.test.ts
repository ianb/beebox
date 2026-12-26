// Judging stops only when the pairs still to come could not change "no more
// losses than wins" (plan:fast-cheap-box, Track 5).

import { test } from "tap";
import { isClear, isSettled } from "../../../../../src/dev/replay-bench/main/judge/stopping.js";

void test("a result is clear when every remaining pair could go the other way", async (t) => {
  // Five losses against four possible wins stay a loss; against five they could draw.
  t.check(isClear({ wins: 0, losses: 5, remaining: 4 }), true);
  t.check(isClear({ wins: 0, losses: 5, remaining: 5 }), false);
  // A draw is a pass, so a lead equal to the remaining pairs is enough.
  t.check(isClear({ wins: 3, losses: 0, remaining: 3 }), true);
  t.check(isClear({ wins: 3, losses: 0, remaining: 4 }), false);
});

void test("one judge that is still open keeps the candidate open", async (t) => {
  const loss = { jobType: "chat-save" as const, candidateArm: "haiku", winner: "reference" as const };
  const about = { judges: ["opus", "sol"] as const, jobType: "chat-save" as const, candidateArm: "haiku", expected: 3 };
  const opus = [1, 2].map(() => ({ ...loss, judge: "opus" as const }));
  t.check(isSettled([...opus, { ...loss, judge: "sol" }], about), false);
  t.check(isSettled([...opus, ...opus.map((verdict) => ({ ...verdict, judge: "sol" as const }))], about), true);
});
