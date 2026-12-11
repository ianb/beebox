// Notices a step sent: intent lines after the mark taken before the step.
// Delivery lines and lines before the mark are not counted.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { lineCount, noticesAfter } from "../../../../src/dev/build-eval/cli/notices.js";

const intent = (title: string): string => JSON.stringify({ kind: "intent", title, body: "b", loudness: "loud", source: "schedule:w" });
const delivery = JSON.stringify({ kind: "delivery", id: "x", channel: "apns" });

void test("only intent lines after the mark", (t) => {
  const before = `${intent("old")}\n${delivery}\n`;
  const after = `${before}${intent("Site A08 is free")}\n${delivery}\n`;
  const mark = lineCount(before);
  t.check(mark, 2);
  t.check(noticesAfter(after, mark), [{ title: "Site A08 is free", body: "b", loudness: "loud", source: "schedule:w" }]);
  t.check(noticesAfter("", 0), []);
  t.end();
});
