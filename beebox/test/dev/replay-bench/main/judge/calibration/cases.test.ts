// The planted pairs against the frozen outcomes they edit. No model is asked.

import { test } from "tap";
import { loadFrozenCases, plantedQuestion } from "../../../../../../src/dev/replay-bench/main/judge/calibration/cases.js";
import { HELD_OUT_PAIRS } from "../../../../../../src/dev/replay-bench/main/judge/calibration/held-out.js";
import { FAULT_KINDS } from "../../../../../../src/dev/replay-bench/main/judge/calibration/pair.js";
import { TUNE_PAIRS } from "../../../../../../src/dev/replay-bench/main/judge/calibration/tune.js";
import { shownOutcome } from "../../../../../../src/dev/replay-bench/main/judge/evidence.js";

const PLANTED_PAIRS = [...TUNE_PAIRS, ...HELD_OUT_PAIRS];

void test("every planted pair differs in what a judge is shown", async (t) => {
  // Equal sides are never sent to a judge, so such a pair would score as an answer nobody gave.
  const cases = await loadFrozenCases();
  const equal = PLANTED_PAIRS.filter((pair) => {
    const { reference, candidate } = plantedQuestion(pair, cases);
    return shownOutcome(reference) === shownOutcome(candidate);
  });
  t.check(equal.map(({ id }) => id), []);
});

void test("each half tests every kind of fault, and no pair is in both", async (t) => {
  const missing = [TUNE_PAIRS, HELD_OUT_PAIRS].flatMap((half) => FAULT_KINDS.filter((kind) => !half.some((pair) => pair.kind === kind)));
  t.check(missing, []);
  const ids = PLANTED_PAIRS.map(({ id }) => id);
  t.check(ids.filter((id, index) => ids.indexOf(id) !== index), []);
});
