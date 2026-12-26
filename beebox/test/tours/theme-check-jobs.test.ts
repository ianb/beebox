// The theme check's worker loop. A full pass takes about 15 minutes, so one
// page that fails to load is retried and then reported; it does not discard
// the results of the other jobs.
import { test } from "tap";
import { SCREENS } from "../../src/shared/theme-screens.js";
import { runJobPool, ThemeCheckStopError } from "./theme-check-jobs.js";
import { jobKey, type ThemeJob } from "./theme-check-run.js";

function job(card: string): ThemeJob {
  return { kind: "screen", screen: SCREENS[0], c: { system: "plain", systemStock: "neutral", card, cardStock: "a" } };
}

/** Runs jobs named by card; `outcomes` gives each card's attempts in turn: a miss count, or an error to throw. */
async function pool(outcomes: Record<string, (number | Error)[]>, workers: number) {
  const log: string[] = [];
  const jobs = Object.keys(outcomes).map(job);
  const result = await runJobPool(jobs, {
    workers,
    open: (label) => ({ label, close: () => { log.push(`close ${label}`); return Promise.resolve(); } }),
    check: (session, { job: { c } }) => {
      log.push(`${c.card} in ${session.label}`);
      const outcome = outcomes[c.card]?.shift();
      return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome ?? 0);
    },
    report: (line) => { log.push(line.trim()); },
  }).then(({ failed, ...rest }) => ({ ...rest, failed: jobs.filter((j) => failed.includes(jobKey(j))).map((j) => j.c.card) }), (error: unknown) => error instanceof Error ? `${error.name}: ${error.message}` : String(error));
  return { result, log };
}

void test("a job that fails once passes in a new session", async (t) => {
  t.check(await pool({ mint: [new Error("timed out"), 0], rose: [2] }, 1), {
    result: { misses: 2, unchecked: 0, failed: ["rose"] },
    log: ["mint in 1", "retrying once in a new browser session: timed out", "close 1", "mint in 1-2", "rose in 1-2", "close 1-2"],
  });
});

void test("a job that fails twice is a reported miss, and the pass goes on", async (t) => {
  t.check(await pool({ mint: [new Error("timed out"), new Error("timed out again")], rose: [0] }, 1), {
    result: { misses: 1, unchecked: 1, failed: ["mint"] },
    log: [
      "mint in 1", "retrying once in a new browser session: timed out", "close 1", "mint in 1-2",
      "NOT CHECKED, failed twice: plain-neutral+mint-a screen phone: timed out again",
      "close 1-2", "rose in 1-3", "close 1-3",
    ],
  });
});

void test("the third job that cannot be checked ends the pass", async (t) => {
  const down = (): Error[] => [new Error("no answer"), new Error("no answer")];
  const { result, log } = await pool({ a: down(), b: down(), c: down(), d: [0] }, 1);
  t.check(result, "ThemeCheckError: 3 jobs could not be checked; the last: no answer");
  t.check(log.filter((line) => line.startsWith("d in")), []);
});

void test("a source change ends the pass without a retry", async (t) => {
  t.check(await pool({ mint: [new ThemeCheckStopError("source changed")], rose: [0] }, 1), {
    result: "ThemeCheckStopError: source changed",
    log: ["mint in 1", "close 1"],
  });
});

void test("a pass that ends while a failed session closes starts no retry", async (t) => {
  const log: string[] = [];
  let stop: (error: Error) => void = () => {};
  const stopping = new Promise<number>((_resolve, reject) => { stop = reject; });
  const error: unknown = await runJobPool([job("mint"), job("rose")], {
    workers: 2,
    open: (label) => ({
      close: async () => {
        if (label !== "1") return;
        stop(new ThemeCheckStopError("source changed"));
        await new Promise((resolve) => { setImmediate(resolve); });
      },
    }),
    check: (_session, { job: { c } }) => {
      log.push(c.card);
      return c.card === "mint" ? Promise.reject(new Error("timed out")) : stopping;
    },
    report: () => {},
  }).catch((e: unknown) => e);
  t.check(String(error), "ThemeCheckStopError: source changed");
  t.check(log, ["mint", "rose"]);
});
