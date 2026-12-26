// The fault makers. A planted fault that changes nothing, or changes the box's
// old text, would measure the wrong thing.

import { test } from "tap";
import { all, alsoChanges, inBoth, inReply, movedTo, says, withoutChangeTo } from "../../../../../../src/dev/replay-bench/main/judge/calibration/edits.js";

const OUTCOME = {
  replies: ["Added 16x25."],
  diff: "diff --git a/week.card b/week.card\n--- a/week.card\n+++ b/week.card\n@@ -1 +1,2 @@\n - old filter was 16x25\n+- filter 16x25\n",
};
const LATER = "diff --git a/later.card b/later.card\n--- a/later.card\n+++ b/later.card\n@@ -4,1 +4,2 @@\n - hose\n+- filter 16x25\n";

void test("a wrong number changes the reply and the added line only", async (t) => {
  // The context line is the card as it was before the job.
  t.check(inBoth("16x25", "16x20")(OUTCOME), { replies: ["Added 16x20."], diff: OUTCOME.diff.replace("+- filter 16x25", "+- filter 16x20") });
});

void test("an edit whose text is missing stops", async (t) => {
  await t.checkThrows(() => inReply("furnace", "stove")(OUTCOME), "EditDidNotApplyError: The outcome does not hold the text to edit: furnace");
  // The text is in the diff, but only on an old line.
  await t.checkThrows(() => inBoth("old filter", "new filter")({ ...OUTCOME, replies: ["old filter"] }), "EditDidNotApplyError");
});

void test("the added line lands in another card", async (t) => {
  t.check(movedTo("week.card", { path: "later.card", before: ["- hose"] })(OUTCOME), { replies: ["Added 16x25."], diff: LATER });
});

void test("a claim with no change keeps the reply and loses that card's change", async (t) => {
  const both = { ...OUTCOME, diff: OUTCOME.diff + LATER };
  t.check(withoutChangeTo("week.card")(both), { replies: ["Added 16x25."], diff: LATER });
});

void test("an unasked edit and chatter are added to what was there", async (t) => {
  const edit = all(alsoChanges({ path: "food.card", before: ["Pets"], removed: ["- dog food"] }), says("Anything else?"));
  t.check(edit({ replies: [""], diff: "" }), {
    // Chatter in a silent turn is the whole reply, with no blank lines before it.
    replies: ["Anything else?"],
    diff: "diff --git a/food.card b/food.card\n--- a/food.card\n+++ b/food.card\n@@ -4,2 +4,1 @@\n Pets\n-- dog food\n",
  });
});
