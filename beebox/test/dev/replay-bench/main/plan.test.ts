// What a command line will and will not run (plan:fast-cheap-box, Track 2).

import { test } from "tap";
import { planRuns } from "../../../../src/dev/replay-bench/main/plan.js";

void test("arms sit side by side within a case, and intake skips a chat wording", async (t) => {
  const { runs, skipped } = await planRuns(["--case", "save-furnace-filter,intake-four-emails", "--arm", "haiku,haiku-line", "--repeats", "2"], "now");
  const once = ["save-furnace-filter haiku", "save-furnace-filter haiku-line", "intake-four-emails haiku"];
  t.check(runs.map(({ benchCase, arm }) => `${benchCase.id} ${arm.id}`), [...once, ...once]);
  t.check(skipped, ["intake-four-emails on haiku-line: intake has no chat to change"]);
});

void test("a background case skips a chat wording too", async (t) => {
  const { runs, skipped } = await planRuns(["--case", "intentions-hold", "--arm", "haiku,haiku-line"], "now");
  t.check(runs.map(({ arm }) => arm.id), ["haiku"]);
  t.check(skipped, ["intentions-hold on haiku-line: background has no chat to change"]);
});

void test("only a mail case runs on an arm that files routine mail", async (t) => {
  const { runs, skipped } = await planRuns(["--case", "intake-four-emails,mail-receipt", "--arm", "opus+small,opus+jev"], "now");
  t.check(runs.map(({ benchCase, arm }) => `${benchCase.id} ${arm.id}`), ["mail-receipt opus+small", "mail-receipt opus+jev"]);
  t.check(skipped.map((line) => line.split(":")[0]), ["intake-four-emails on opus+small", "intake-four-emails on opus+jev"]);
});

void test("records go where the caller says, or under a name of their own", async (t) => {
  t.check((await planRuns(["--arm", "haiku", "--out", "/work/out"], "now")).out, "/work/out");
  t.checkText((await planRuns(["--arm", "haiku"], "now")).out, "«»/src/dev/reports/replay-bench/now");
});

void test("a misspelled arm is named, not ignored", async (t) => {
  await t.checkThrows(() => planRuns(["--arm", "opsu"], "now"), "UnknownNameError: no arm named opsu; there are: opus, opus-line, opus+low, opus+high, opus+small, opus+jev, sonnet, sonnet-line, sonnet+low, sonnet+high, sonnet+small, sonnet+jev, haiku, haiku-line, haiku+low, haiku+high, haiku+small, haiku+jev, sol, luna, deepseek, kimi, minimax, mistral, qwen");
});
