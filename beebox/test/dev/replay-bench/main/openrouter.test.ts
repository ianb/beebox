// OpenRouter bills each call, and the boxholder allowed $20 in all.

import { test } from "tap";
import { assertBalanceLeft, assertWithinBudget } from "../../../../src/dev/replay-bench/main/openrouter.js";

void test("no run starts once the spending nears the allowance", async (t) => {
  assertWithinBudget({ usage: 67.9, usageAtStart: 50 });
  t.checkThrows(() => { assertWithinBudget({ usage: 68, usageAtStart: 50 }); }, "BudgetSpentError: OpenRouter runs have cost $18.00 of the $20 allowed; no more will start");
});

void test("no run starts when it would use up the credit the boxes may share", async (t) => {
  assertBalanceLeft({ credits: 380, usage: 375 });
  t.checkThrows(() => { assertBalanceLeft({ credits: 380, usage: 376.5 }); }, "LowBalanceError: the OpenRouter account has $3.50 left; no run starts below $5, because the boxes may use the same account");
});
