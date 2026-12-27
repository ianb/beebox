// # A plain fetch waits for a restarting box as a query does
//
// A text file's content does not come through tRPC. Opened while the box
// restarted, it waited out each retry step, up to 30 s, after the box was back
// (issue 2026-11-09-tab-loading-state-flashes-and-handles-restart-poorly).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { untilBoxAnswers } from "../../../src/lib/trpc/box-recovery.js";
import { BoxRecovery, BoxUnreachableError } from "../../../src/lib/trpc/transient.js";

/** A recovery whose own probe never finds the box: only `release` ends a wait early. */
const quietRecovery = () => new BoxRecovery({ probeEveryMs: 60_000, probe: () => Promise.resolve(false) });

/** A request that fails `failures` times as a gateway 502, then answers. */
function request(failures: number) {
  const state = { calls: 0 };
  const run = () => {
    state.calls++;
    return state.calls <= failures ? Promise.reject(new BoxUnreachableError({ status: 502 })) : Promise.resolve("text");
  };
  return { state, run };
}

void test("the request goes again as soon as the box answers something", async (t) => {
  const recovery = quietRecovery();
  const { state, run } = request(1);
  const waits: string[] = [];
  recovery.onWaiting(() => waits.push("waiting"));
  const started = performance.now();
  const answer = untilBoxAnswers(run, { signal: new AbortController().signal, recovery });
  await eventually(() => recovery.waiting === 1, { label: "the request waits" });
  recovery.release();
  // The first step alone is 1 s.
  t.check({ answer: await answer, calls: state.calls, waits, early: performance.now() - started < 900 }, {
    answer: "text", calls: 2, waits: ["waiting"], early: true,
  });
});

// Leaving the view aborts its load; nothing may keep asking for it.
void test("an abort during the wait ends it", async (t) => {
  const recovery = quietRecovery();
  const { state, run } = request(5);
  const controller = new AbortController();
  const answer = untilBoxAnswers(run, { signal: controller.signal, recovery }).catch((error: unknown) => error instanceof Error ? error.name : error);
  await eventually(() => recovery.waiting === 1, { label: "the request waits" });
  controller.abort();
  t.check({ answer: await answer, calls: state.calls, waiting: recovery.waiting }, { answer: "AbortError", calls: 1, waiting: 0 });
});

// The box's own answer, a missing file here, is not an outage.
void test("any other failure is not tried again", async (t) => {
  const recovery = quietRecovery();
  let calls = 0;
  const run = () => { calls++; return Promise.reject(new Error("Failed to load: 404")); };
  const answer = await untilBoxAnswers(run, { signal: new AbortController().signal, recovery }).catch((error: unknown) => String(error));
  t.check({ answer, calls }, { answer: "Error: Failed to load: 404", calls: 1 });
});
