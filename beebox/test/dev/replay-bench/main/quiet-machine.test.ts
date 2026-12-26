// A timed run waits for a quiet machine, and says so when it does not get one.

import { test } from "tap";
import { createQuietWait } from "../../../../src/dev/replay-bench/main/quiet-machine.js";

function machine(loads: number[]) {
  const said: string[] = [];
  let slept = 0;
  return {
    said, slept: () => slept,
    load: () => loads[Math.min(slept, loads.length - 1)] ?? 0,
    sleep: () => { slept += 1; return Promise.resolve(); },
    say: (text: string) => { said.push(text); },
  };
}

void test("the wait ends when the load falls under 8", async (t) => {
  const busy = machine([39, 12, 7.9]);
  t.check(await createQuietWait(60_000, busy)(), true);
  t.check(busy.said, ["waiting up to 60s for the load to fall under 8; it is 39.0"]);
});

void test("the allowance is spent once for all the runs", async (t) => {
  const busy = machine([39]);
  const ready = createQuietWait(10_000, busy);
  // Two looks 5 s apart use up 10 s; the second run does not wait again.
  t.check([await ready(), await ready(), busy.slept()], [false, false, 2]);
});
