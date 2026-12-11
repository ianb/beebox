// Which schedule cards a build added and how a step ticks them: a card that
// runs `bbx source run` reads a source, every other added card is a watch, a
// card with `at:` is one-time, and cards that existed before are never ticked.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { classifyAddedSchedules, schedulesToTick } from "../../../../src/dev/build-eval/cli/schedules.js";

const card = (name: string, fields: string): { name: string; text: string } => ({ name, text: `---\n${fields}\n---\nbody\n` });

const after = [
  card("source-larkspur", "cron: \"*/5 * * * *\"\nruns: bbx source run larkspur"),
  card("two-nights", "cron: \"2-59/5 * * * *\"\nruns: bbx trick larkspur-two-nights"),
  card("alder-new", "runs: >-\n  bbx source watch Alder --kind added --each --or-skip --\n  sh -c 'bbx notify x'"),
  card("ended", "at: 2027-08-01T09:00:00-05:00\nonce: true\nnotify:\n  title: done"),
  card("chat-review", "runs: bbx source run old-one"),
  card("broken", "runs: [unclosed"),
];

void test("classifies only the added cards, in name order", (t) => {
  t.check(classifyAddedSchedules({ before: new Set(["chat-review"]), after }), [
    { name: "alder-new", group: "watches", oneTime: false },
    { name: "broken", group: "watches", oneTime: false },
    { name: "ended", group: "watches", oneTime: true },
    { name: "source-larkspur", group: "sources", oneTime: false },
    { name: "two-nights", group: "watches", oneTime: false },
  ]);
  t.end();
});

void test("all ticks sources before watches", (t) => {
  const added = classifyAddedSchedules({ before: new Set(), after: after.slice(0, 3) });
  t.check(schedulesToTick(added, "all").map((c) => c.name), ["source-larkspur", "alder-new", "two-nights"]);
  t.check(schedulesToTick(added, "sources").map((c) => c.name), ["source-larkspur"]);
  t.end();
});
