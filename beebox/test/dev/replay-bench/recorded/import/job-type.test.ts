// The stated rule that gives a recorded turn its job type.

import { test } from "tap";
import { jobTypeOf, type JobEvidence } from "../../../../../src/dev/replay-bench/recorded/import/job-type.js";

const typed: JobEvidence = { message: "<typed user=\"Priya\">What is on the list?</typed>", reply: "Eggs.", toolCount: 2, changedFiles: 0, quietMs: 60_000 };
const spoken: JobEvidence = { ...typed, message: "<speech user=\"Tomas\">so I was thinking</speech>" };

void test("speech is a memo when the box said nothing, whatever else happened", (t) => {
  t.check(jobTypeOf({ ...spoken, reply: "", changedFiles: 2 }), "voice-memo");
  t.check(jobTypeOf({ ...spoken, quietMs: 5 * 60 * 60_000 }), "voice-chat");
  t.end();
});

void test("a typed turn after an hour is a resume, even when it saved something", (t) => {
  // The model's cache lasts one hour.
  t.check(jobTypeOf({ ...typed, changedFiles: 1, quietMs: 60 * 60_000 }), "chat-resume");
  t.check(jobTypeOf({ ...typed, changedFiles: 1, quietMs: 60 * 60_000 - 1 }), "chat-save");
  // A first turn has no chat to resume.
  t.check(jobTypeOf({ ...typed, changedFiles: 1, quietMs: null }), "chat-save");
  t.end();
});

void test("a turn that changed nothing is split by how far it looked", (t) => {
  t.check([0, 1, 5, 6].map((toolCount) => jobTypeOf({ ...typed, toolCount })), ["chat-reason", "chat-lookup", "chat-lookup", "chat-reason"]);
  t.end();
});
