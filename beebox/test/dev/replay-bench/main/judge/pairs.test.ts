// Which runs meet: nth against nth, and the reference against its own repeats.

import { test } from "tap";
import { pairRuns, wholeCases } from "../../../../../src/dev/replay-bench/main/judge/pairs.js";
import type { RunRecord } from "../../../../../src/dev/replay-bench/types.js";
import { run } from "../run-fixture.js";

function at(armId: string, { minute, error }: { minute: number; error?: string }): RunRecord {
  return run({ runId: `${armId}-${String(minute)}`, armId, startedAt: `2026-12-25T10:0${String(minute)}:00.000Z`, error: error ?? null });
}

void test("each arm's nth run meets the reference's nth, by start time", async (t) => {
  const runs = [at("haiku", { minute: 5 }), at("opus", { minute: 4 }), at("haiku", { minute: 2 }), at("opus", { minute: 1 })];
  // Two repeats of the reference make one pair of their own.
  t.check(pairRuns(runs, { referenceArm: "opus", candidateArms: ["haiku"] }).pairs.map(({ pairId }) => pairId), ["opus-1 opus-4", "opus-1 haiku-2", "opus-4 haiku-5"]);
});

void test("three repeats of the reference pair around the ring", async (t) => {
  const runs = [1, 2, 3].map((minute) => at("opus", { minute }));
  t.check(pairRuns(runs, { referenceArm: "opus", candidateArms: [] }).pairs.map(({ pairId }) => pairId), ["opus-1 opus-2", "opus-2 opus-3", "opus-3 opus-1"]);
});

void test("a run that broke off is left out and said so", async (t) => {
  // It has no outcome. Judged as an empty one, it would count as a loss of the model.
  const runs = [at("opus", { minute: 1 }), at("haiku", { minute: 2, error: "timed out" }), at("haiku", { minute: 3 }), at("haiku", { minute: 4 })];
  const { pairs, leftOut } = pairRuns(runs, { referenceArm: "opus", candidateArms: ["haiku"] });
  t.check(pairs.map(({ pairId }) => pairId), ["opus-1 haiku-3"]);
  t.check(leftOut, [
    { caseId: "list", armId: "haiku", reason: "broke off" },
    { caseId: "list", armId: "haiku", reason: "no counterpart" },
  ]);
});

void test("a case one arm has not run yet waits", async (t) => {
  const later = run({ runId: "opus-later", armId: "opus", caseId: "later" });
  const runs = [at("opus", { minute: 1 }), at("haiku", { minute: 2 }), later];
  t.check(wholeCases(runs, ["opus", "haiku"]).map(({ runId }) => runId), ["opus-1", "haiku-2"]);
});
