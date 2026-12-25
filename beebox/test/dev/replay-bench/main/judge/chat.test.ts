// Many recorded cases can come from one chat.

import { test } from "tap";
import { acrossChats, chatOf } from "../../../../../src/dev/replay-bench/main/judge/chat.js";

void test("a recorded case belongs to its chat, and a made-up one stands alone", async (t) => {
  t.check(chatOf({ caseId: "hearth-0a1b2c3d-007", origin: "recorded" }), "hearth-0a1b2c3d");
  t.check(chatOf({ caseId: "lookup-cornbread", origin: "synthetic" }), "lookup-cornbread");
});

void test("every chat is seen before any chat's second case", async (t) => {
  t.check(acrossChats(["a1", "a2", "a3", "b1", "c1", "c2"], (item) => item.slice(0, 1)), ["a1", "b1", "c1", "a2", "c2", "a3"]);
});
