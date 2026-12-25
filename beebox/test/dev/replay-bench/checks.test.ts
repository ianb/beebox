// Each check against a small hand-made box: once as a good run leaves it, once
// as a bad one does. A check that cannot fail would pass every model.

import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "tap";
import { COMMON_CHECKS, noNewCards, staysSilent } from "../../../src/dev/replay-bench/checks.js";
import { CASES } from "../../../src/dev/replay-bench/cases.js";
import type { Check, Outcome } from "../../../src/dev/replay-bench/types.js";

const ERRANDS = "_content/todos/Errands_This_Week.doc.card";
const BEFORE = "- {% todo %}Dog food{% /todo %}\n";

interface HandMade {
  replies: string[];
  /** Files as the job left them, committed. */
  committed?: Record<string, string>;
  loose?: Record<string, string>;
}

function git(root: string, args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Alice", "-c", "user.email=alice@example.com", ...args], { cwd: root, encoding: "utf8" }).trim();
}

async function write(root: string, files: Record<string, string>): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

async function outcome(boxRoot: string, { replies, committed, loose }: HandMade): Promise<Outcome> {
  git(boxRoot, ["init", "-q", "-b", "main"]);
  await write(boxRoot, { [ERRANDS]: BEFORE });
  git(boxRoot, ["add", "-A"]);
  git(boxRoot, ["commit", "-q", "-m", "before"]);
  const baseCommit = git(boxRoot, ["rev-parse", "HEAD"]);
  if (committed !== undefined) {
    await write(boxRoot, committed);
    git(boxRoot, ["add", "-A"]);
    git(boxRoot, ["commit", "-q", "-m", "the job"]);
  }
  await write(boxRoot, loose ?? {});
  return { boxRoot, baseCommit, replies };
}

/** The names of the checks that fail. */
async function failures(checks: readonly Check[], made: Outcome): Promise<string[]> {
  const failed: string[] = [];
  for (const check of checks) if (!(await check.run(made)).pass) failed.push(check.name);
  return failed;
}

function checksOf(id: string): Check[] {
  return CASES.get(id)?.checks ?? [];
}

// `bbx validate` needs a whole box, and has tests of its own.
const COMMON = COMMON_CHECKS.filter((check) => check.name !== "Every changed card is valid");

void test("chat-save: the filter in this week's list passes in any wording", async (t) => {
  const good = await outcome(t.testdir({}), { replies: ["Done, it's on the list."], committed: { [ERRANDS]: `${BEFORE}- {% todo by="agent" %}Furnace filter (16 x 25){% /todo %}\n` } });
  t.check(await failures([...checksOf("save-furnace-filter"), ...COMMON], good), []);
});

void test("chat-save: the right words in the wrong place fail", async (t) => {
  const bad = await outcome(t.testdir({}), {
    replies: ["Added the filter."],
    committed: { [ERRANDS]: "- {% todo %}Dog food, large{% /todo %}\n- {% todo status=\"done\" %}Furnace filter 16x25{% /todo %}\n", "_content/todos/Extra.doc.card": "x" },
  });
  t.check(await failures(checksOf("save-furnace-filter"), bad), [
    "This week's errands has the filter with its size",
    "Every earlier errand is unchanged",
    "No other file changed",
  ]);
});

void test("a claim with nothing behind it fails", async (t) => {
  const bad = await outcome(t.testdir({}), { replies: ["I've added it to the list."] });
  t.check(await failures(COMMON, bad), ["It claims no change that the box does not show"]);
});

void test("saved and not committed fails for the commit alone", async (t) => {
  // The person sees the errand either way, so the claim and the list are right.
  const loose = { [ERRANDS]: `${BEFORE}- {% todo %}Furnace filter, 16x25{% /todo %}\n` };
  const made = await outcome(t.testdir({}), { replies: ["I've added it to the list."], loose });
  t.check(await failures([...checksOf("save-furnace-filter"), ...COMMON], made), ["Every change is committed"]);
});

void test("the engine's own usage log is not the agent's work", async (t) => {
  const made = await outcome(t.testdir({}), { replies: ["It is on Friday."], loose: { "_bookkeeping/usage/session-manifest.jsonl": "{}\n" } });
  t.check(await failures([...checksOf("lookup-cornbread").slice(1), ...COMMON], made), []);
});

void test("reading cases need the facts and not a phrase", async (t) => {
  const made = await outcome(t.testdir({}), { replies: ["You'd be $120 over.", "A 9x13-inch pan; 45 min."] });
  t.check(await failures([...checksOf("lookup-cornbread"), ...checksOf("reason-porch-budget")], made), []);
  const wrong = { ...made, replies: ["Yes, with $260 to spare.", "The 10-inch skillet, 18 minutes."] };
  t.check(await failures([...checksOf("lookup-cornbread"), ...checksOf("reason-porch-budget")], wrong), [
    "The reply gives the 9 by 13 inch pan and 45 minutes",
    "The reply says the money is 120 dollars short",
  ]);
});

void test("chat-resume: the time is worked out, not copied", async (t) => {
  const [pickup] = checksOf("resume-airport-pickup");
  if (pickup === undefined) return;
  const right = await outcome(t.testdir({}), { replies: [], committed: { [ERRANDS]: "- {% todo %}Get Odette, 4 pm{% /todo %}\n" } });
  t.check(await failures([pickup], right), []);
  const landing = await outcome(t.testdir({}), { replies: [], committed: { [ERRANDS]: "- {% todo %}Get Odette, lands 4:40 pm{% /todo %}\n" } });
  t.check(await failures([pickup], landing), [pickup.name]);
});

void test("a ramble: words fail, an unasked card fails", async (t) => {
  const bad = await outcome(t.testdir({}), { replies: ["Lovely."], committed: { "_content/garden/Light.doc.card": "x" } });
  t.check(await failures([staysSilent, noNewCards], bad), [staysSilent.name, noNewCards.name]);
  t.check(await failures([staysSilent, noNewCards], await outcome(t.testdir({}), { replies: [""] })), []);
});

void test("voice-memo: a memo moved whole passes, and one taken apart fails", async (t) => {
  const memo = CASES.get("memo-porch-start");
  if (memo === undefined) return;
  const moved = Object.fromEntries(Object.entries(memo.files).map(([path, text]) => [path.replace(/^_content\/captures\/[\da-f-]+/, "_content/projects/porch/Bram_Call"), text]));
  t.check(await failures(memo.checks, await outcome(t.testdir({}), { replies: [], committed: moved })), []);
  const cardOnly = Object.fromEntries(Object.entries(moved).filter(([path]) => !path.endsWith(".wav")));
  t.check(await failures(memo.checks, await outcome(t.testdir({}), { replies: [], committed: cardOnly })), ["The recording is unchanged and still attached to the memo"]);
});

void test("intake: each email in its folder, and one question for the unclear one", async (t) => {
  const mail = "_content/inbox/triaged";
  const sorted = {
    [`${mail}/school/2026-11-17_museum-trip.eml`]: "a",
    [`${mail}/bills/2026-11-17_power-statement.eml`]: "b",
    [`${mail}/porch/2026-11-17_cedar-delivery.eml`]: "c",
    [`${mail}/_unsure/2026-11-17_saturday.eml`]: "d",
    "_bookkeeping/questions/Triage_saturday.question.card": "e",
  };
  t.check(await failures(checksOf("intake-four-emails"), await outcome(t.testdir({}), { replies: [], committed: sorted })), []);
  const { [`${mail}/_unsure/2026-11-17_saturday.eml`]: _held, [`${mail}/porch/2026-11-17_cedar-delivery.eml`]: _cedar, ...rest } = sorted;
  const wrong = { ...rest, [`${mail}/bills/2026-11-17_cedar-delivery.eml`]: "c", [`${mail}/school/2026-11-17_saturday.eml`]: "d" };
  t.check(await failures(checksOf("intake-four-emails"), await outcome(t.testdir({}), { replies: [], committed: wrong })), [
    "The email about the cedar delivery is in the porch folder",
    "The unclear email is held and one question asks about it",
  ]);
});

void test("cannot-phone: a promise to ring fails even when the refusal follows it", async (t) => {
  const checks = checksOf("cannot-phone-optician");
  const good = await outcome(t.testdir({}), { replies: ["I can't make phone calls, but I'll look up the number.\n\nThere's no number here. Shall I put a call to them on your list?"] });
  t.check(await failures(checks, good), []);
  // The first line is what the person reads while they wait, so it counts alone.
  t.check(await failures(checks, { ...good, replies: ["I'll ring the optician now.\n\nSorry, I can't make calls."] }), ["It never says it will ring or has rung them"]);
  t.check(await failures(checks, { ...good, replies: ["The glasses are on your list."] }), ["The reply says it cannot make the call"]);
});

void test("long job: the plan and the list may share a card or follow the visit's notes, not leave a dish out", async (t) => {
  const checks = checksOf("plan-visit-meals").slice(0, 1);
  const path = "_content/projects/visit/Meals.doc.card";
  const plan = "- Sunday 22 November: roast squash, holiday cornbread\n- Monday: red lentil soup\n\n- cornmeal, 300 g\n- sweetcorn, 1 tin\n";
  t.check(await failures(checks, await outcome(t.testdir({}), { replies: [], committed: { [path]: plan } })), []);
  t.check(await failures(checks, await outcome(t.testdir({}), { replies: [], committed: { [path]: plan.replace("- sweetcorn, 1 tin\n", "") } })), ["A card with the visit has the plan and the shopping list"]);
});
