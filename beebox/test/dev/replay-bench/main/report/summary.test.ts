// The rules that turn bench runs into figures (plan:fast-cheap-box, Track 2):
// what enters a time, what enters a cost, and what is counted as a failure.

import { test } from "tap";
import { compareWithBaseline, summarize } from "../../../../../src/dev/replay-bench/main/report/summary.js";
import { run, turn } from "../run-fixture.js";

void test("a row holds medians, ranges and checks for one job and setup", async (t) => {
  const failed = { name: "names milk", pass: false, critical: true, detail: "said eggs" };
  t.check(
    summarize([
      run({ turns: [turn({ firstVisibleMs: 1000, answerMs: 4000, settledMs: 5000 })], costUsd: 0.25 }),
      run({ turns: [turn({ firstVisibleMs: 9000, answerMs: 9000, settledMs: 9500 })], costUsd: 0.75, checks: [failed] }),
    ]),
    [
      {
        jobType: "chat-lookup",
        armId: "opus",
        model: "claude-opus-5-6",
        runs: 2,
        // Two is under the five the plan asks for before a conclusion.
        tooFewRuns: true,
        timedRuns: 2,
        // The median of two values is the middle point between them.
        firstVisible: { median: 5000, low: 1000, high: 9000, count: 2 },
        answer: { median: 6500, low: 4000, high: 9000, count: 2 },
        settled: { median: 7250, low: 5000, high: 9500, count: 2 },
        cost: { median: 0.5, low: 0.25, high: 0.75, count: 2 },
        unpricedRuns: 0,
        checksPassed: 1,
        checksTotal: 2,
        criticalFailures: 1,
        missingAnswers: 0,
        errors: 0,
      },
    ],
  );
});

void test("an untimed run enters cost and checks but no time", async (t) => {
  const [row] = summarize([run({}), run({ timed: false, costUsd: 0.75, turns: [turn({ firstVisibleMs: 60_000 })] })]);
  t.check(
    { timedRuns: row?.timedRuns, firstVisible: row?.firstVisible, cost: row?.cost, checksTotal: row?.checksTotal },
    {
      timedRuns: 1,
      // Only the first run's 1000 ms; the overlapped run's 60 s says nothing about the setup.
      firstVisible: { median: 1000, low: 1000, high: 1000, count: 1 },
      cost: { median: 0.5, low: 0.25, high: 0.75, count: 2 },
      checksTotal: 2,
    },
  );
});

void test("a run where silence is right has no times and no missing answer", async (t) => {
  const quiet = turn({ reply: "", firstVisibleMs: null, answerMs: null, settledMs: 8000 });
  const [row] = summarize([run({ silenceExpected: true, turns: [quiet] })]);
  t.check(
    { firstVisible: row?.firstVisible, settled: row?.settled, missingAnswers: row?.missingAnswers, cost: row?.cost?.median },
    // Even the time to finish stays out; the money was still spent.
    { firstVisible: null, settled: null, missingAnswers: 0, cost: 0.25 },
  );
});

void test("an expected answer that never came is counted", async (t) => {
  const none = turn({ reply: "", firstVisibleMs: null, answerMs: null });
  const [row] = summarize([run({}), run({ turns: [turn({}), none] }), run({ timed: false, turns: [none] }), run({ turns: [] })]);
  t.check(
    { missingAnswers: row?.missingAnswers, answered: row?.answer?.count },
    // One in the second run, one in the untimed run (a failure is a failure
    // whatever the load), one for the run with no turn at all.
    { missingAnswers: 3, answered: 2 },
  );
});

void test("a job nobody waits on wants no answer, so only its finish time counts", async (t) => {
  const done = turn({ firstVisibleMs: 700, answerMs: null, settledMs: 3000 });
  for (const jobType of ["intake", "background"] as const) {
    const [row] = summarize([run({ jobType, turns: [done] })]);
    t.check(
      { firstVisible: row?.firstVisible, settled: row?.settled?.median, missingAnswers: row?.missingAnswers },
      { firstVisible: null, settled: 3000, missingAnswers: 0 },
    );
  }
});

void test("a run that broke off is an error, and its partial figures stay out", async (t) => {
  const [row] = summarize([run({}), run({ error: "engine exited", costUsd: 0, checks: [], turns: [turn({ answerMs: null })] })]);
  t.check(
    { runs: row?.runs, errors: row?.errors, missingAnswers: row?.missingAnswers, times: row?.firstVisible?.count, cost: row?.cost },
    // A $0 from a run that stopped early would make the setup look cheap.
    { runs: 2, errors: 1, missingAnswers: 0, times: 1, cost: { median: 0.25, low: 0.25, high: 0.25, count: 1 } },
  );
});

void test("a run without a price is counted, never read as free", async (t) => {
  const [row] = summarize([run({}), run({ costUsd: null })]);
  t.check({ cost: row?.cost?.median, unpricedRuns: row?.unpricedRuns }, { cost: 0.25, unpricedRuns: 1 });
});

void test("five runs are enough", async (t) => {
  const [row] = summarize([run({}), run({}), run({}), run({}), run({})]);
  t.check(row?.tooFewRuns, false);
});

void test("one setup name on two models is refused", async (t) => {
  // Blended, the row would describe neither model.
  await t.checkThrows(() => summarize([run({}), run({ model: "claude-haiku-5-5" })]), "MixedModelsError");
});

void test("a setup is compared with today's only on cases both ran", async (t) => {
  const runs = [
    run({ costUsd: 0.5 }),
    run({ caseId: "save", costUsd: 8 }),
    run({ armId: "haiku", model: "claude-haiku-5-5", costUsd: 0.125 }),
    run({ armId: "haiku", model: "claude-haiku-5-5", caseId: "extra", costUsd: 100 }),
  ];
  const compared = compareWithBaseline(runs, "opus").map(({ armId, cases, fewestRuns, costShare }) => ({ armId, cases, fewestRuns, costShare }));
  t.check(compared, [
    { armId: "opus", cases: 2, fewestRuns: 1, costShare: 1 },
    // 0.125 / 0.5 on "list"; the $8 and $100 cases have no partner.
    { armId: "haiku", cases: 1, fewestRuns: 1, costShare: 0.25 },
  ]);
});

void test("a comparison with an unpriced run gives no cost share", async (t) => {
  const runs = [run({}), run({ armId: "other", model: "other-model" }), run({ armId: "other", model: "other-model", costUsd: null })];
  t.check(
    compareWithBaseline(runs, "opus").map(({ armId, costShare }) => ({ armId, costShare })),
    // Leaving the unpriced run out could hide the dearest one.
    [{ armId: "opus", costShare: 1 }, { armId: "other", costShare: null }],
  );
});
