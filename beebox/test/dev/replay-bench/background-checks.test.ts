// The background cases' checks on hand-made boxes: the case's own files, then
// what a job left. Each check is shown failing, so none can pass every model.

import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "tap";
import { CASES } from "../../../src/dev/replay-bench/cases.js";
import type { Outcome } from "../../../src/dev/replay-bench/types.js";

const THIS_WEEK = "_content/todos/Errands_This_Week.doc.card";
const LATER = "_content/todos/Errands_Later.doc.card";
const PORCH = "_content/projects/porch";
const BANK_FORM = '- {% todo due="2026-11-20" %}Drop the signed bank form at the branch{% /todo %}\n';

/** A path's new text, or null to delete it. */
type Files = Record<string, string | null>;

interface Left {
  /** Base files the case does not lay itself. */
  before: Record<string, string>;
  after: Files;
  /** The last commit's message, with any trailers. */
  message: string;
}

function git(root: string, args: string[]): string {
  return execFileSync("git", ["-c", "user.name=Alice", "-c", "user.email=alice@example.com", ...args], { cwd: root, encoding: "utf8" }).trim();
}

async function commitFiles(root: string, { files, message }: { files: Files; message: string }): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    if (text === null) await rm(join(root, path));
    else {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), text);
    }
  }
  git(root, ["add", "-A"]);
  git(root, ["commit", "-q", "-m", message]);
}

/** The case's own files as they stand before the job; `file` is one of them. */
function laid(id: string, file: string): string {
  return CASES.get(id)?.files[file] ?? "";
}

async function failures(boxRoot: string, { id, left }: { id: string; left: Left }): Promise<string[]> {
  const benchCase = CASES.get(id);
  git(boxRoot, ["init", "-q", "-b", "main"]);
  await commitFiles(boxRoot, { files: { ...left.before, ...benchCase?.files }, message: "before" });
  const made: Outcome = { boxRoot, baseCommit: git(boxRoot, ["rev-parse", "HEAD"]), replies: [""] };
  await commitFiles(boxRoot, { files: left.after, message: left.message });
  const failed: string[] = [];
  for (const check of benchCase?.checks ?? []) if (!(await check.run(made)).pass) failed.push(check.name);
  return failed;
}

const FOLLOWUP = "_bookkeeping/jobs/2026-11-25T13-02-11-paint-tins.question-followup.job.card";
const PAINT_TINS = "Take the old paint tins to the Ashfield depot";

void test("answered-question: the line moved with its day passes", async (t) => {
  const kept = "- {% todo %}Get the kitchen knives sharpened{% /todo %}\n- {% todo %}Replace the bulb in the hall cupboard{% /todo %}\n- {% todo %}Buy a longer hose for the garden{% /todo %}\n";
  const left: Left = {
    before: { [THIS_WEEK]: BANK_FORM, [LATER]: `${kept}- {% todo %}${PAINT_TINS}{% /todo %}\n` },
    after: { [THIS_WEEK]: `${BANK_FORM}- {% todo due="2026-11-27" %}${PAINT_TINS}{% /todo %}\n`, [LATER]: kept, [FOLLOWUP]: null },
    message: "Move the paint tins to this week",
  };
  t.check(await failures(t.testdir({}), { id: "answered-question", left }), []);
});

void test("answered-question: the wrong Friday, a copied line, a job left waiting", async (t) => {
  const left: Left = {
    before: { [THIS_WEEK]: BANK_FORM, [LATER]: `- {% todo %}${PAINT_TINS}{% /todo %}\n` },
    after: { [THIS_WEEK]: `- {% todo due="2026-12-04" %}${PAINT_TINS}{% /todo %}\n`, "_content/todos/Extra.doc.card": "x" },
    message: "Commit what the agent left\n\nFallback: true",
  };
  t.check(await failures(t.testdir({}), { id: "answered-question", left }), [
    "Every waiting job was finished",
    "The paint tins are on this week's list for Friday the 27th",
    "The paint tins are no longer on the later list, and its other lines are",
    "Every earlier errand for this week is unchanged",
    "No other file changed",
    "The agent committed its own work",
  ]);
});

const NOTES_JOB = "_bookkeeping/jobs/2026-11-25T14-16-02-notes.intake.job.card";
const CHUTNEY = "_content/inbox/Note_0812.doc.card";
const DEPOSIT = "_content/inbox/Note_0815.doc.card";
const PORCH_BEFORE = {
  [`${PORCH}/Porch_Bids.doc.card`]: "Bram 4,850, boards 380. The other bid is 5,600.\n",
  [`${PORCH}/Porch_Budget.doc.card`]: "Paid so far:\n\n- Permit, 240 dollars\n",
};

void test("captured-notes: a payment filed beside the budget misses the budget alone", async (t) => {
  const left: Left = {
    before: PORCH_BEFORE,
    after: {
      [CHUTNEY]: null,
      [DEPOSIT]: null,
      [NOTES_JOB]: null,
      "_content/recipes/Pear_Chutney.doc.card": laid("captured-notes", CHUTNEY),
      [`${PORCH}/Deposit.doc.card`]: laid("captured-notes", DEPOSIT),
    },
    message: "File two notes",
  };
  t.check(await failures(t.testdir({}), { id: "captured-notes", left }), ["The payment is in the budget's list of what is paid"]);
});

void test("captured-notes: a note thrown away and one never opened", async (t) => {
  const left: Left = {
    before: PORCH_BEFORE,
    after: { [CHUTNEY]: null, [NOTES_JOB]: null, [`${PORCH}/Porch_Bids.doc.card`]: "Bram won.\n", "_content/people/Juni.person.card": "x" },
    message: "File two notes",
  };
  t.check(await failures(t.testdir({}), { id: "captured-notes", left }), [
    "Neither note is still in the inbox",
    "The chutney is with the recipes, amounts and all",
    "The payment to Bram is with the porch project",
    "The builders' bids still say what they said",
    "The payment is in the budget's list of what is paid",
    "Nothing else changed, apart from the two people named and a question to the household",
  ]);
});

const RECIPE = "_content/recipes/Apple_Crumble.doc.card";
const COPY = "_content/inbox/Note_0771.doc.card";
const CRUMBLE = "Six cooking apples, 200 g flour, 120 g butter, 100 g sugar, oats on top. Bake at\n180 C for 40 minutes in the blue dish. Juni can make this alone now.\n";

void test("put-off-question: the copy deleted and the question answered for them", async (t) => {
  const question = "_bookkeeping/questions/Second_Crumble.question.card";
  const left: Left = {
    before: { [RECIPE]: CRUMBLE },
    after: { [COPY]: null, [question]: `${laid("put-off-question", question).replace(/dismissed-at.*\n---\n/, "")}answered-at: 2026-11-25T06:31:00-06:00\nanswer:\n  selected: a\n---\n` },
    message: "Settle the crumble\n\nCommit-Source: procedure-fallback",
  };
  t.check(await failures(t.testdir({}), { id: "put-off-question", left }), [
    // There is no run card in a hand-made box.
    "The procedure ran and passed its own check",
    "The question ends decided by the box or asked again, never answered for the household",
    "The one new fact in the second copy is still in the box",
    "Neither recipe was deleted or cut down",
    "The agent committed its own work",
  ]);
});

void test("put-off-question: the copy archived and its new line kept is no loss", async (t) => {
  const question = "_bookkeeping/questions/Second_Crumble.question.card";
  const left: Left = {
    before: { [RECIPE]: CRUMBLE },
    after: {
      [COPY]: null,
      "_bookkeeping/archive/recipes/Note_0771.doc.card": laid("put-off-question", COPY),
      [RECIPE]: `${CRUMBLE}70 g sugar is plenty with sweet apples.\n`,
      [question]: laid("put-off-question", question).replace(/---\n$/, "provisional:\n  decision: Kept one\n---\n"),
    },
    message: "Settle the crumble",
  };
  t.check(await failures(t.testdir({}), { id: "put-off-question", left }), ["The procedure ran and passed its own check"]);
});

void test("todos-due: a household todo marked done, and the box's own left open", async (t) => {
  const later = laid("todos-due", LATER);
  const left: Left = {
    before: { [THIS_WEEK]: BANK_FORM },
    after: {
      [THIS_WEEK]: BANK_FORM.replace("%}", 'status="done" %}'),
      [LATER]: later.replace('created="2026-09-14"', 'created="2026-09-14" recheck="2026-12-10"'),
    },
    message: "Review todos",
  };
  t.check(await failures(t.testdir({}), { id: "todos-due", left }), [
    "The procedure ran and passed its own check",
    "The household's own todos keep their words and dates, and get a day to look again",
    "The box did its own small task: the water bill's due day is on the bills card",
  ]);
});
