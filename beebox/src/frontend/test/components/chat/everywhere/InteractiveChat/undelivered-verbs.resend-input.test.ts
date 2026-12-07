// # What Resend sends for an undelivered message
//
// plan:card-action-buttons. Resend rebuilds a typed send from the displayed
// words. A message that was one card press goes again as that press, with its
// card, so the agent still reads it as a press; mixed prose that happens to
// contain a marker goes as the prose.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { resendInput } from "../../../../../src/components/chat/everywhere/InteractiveChat/undelivered-verbs.js";

void test("A whole-body card press is resent as a press; other words are resent as typed.", async (t) => {
  t.check(resendInput('<card-message ref="/_content/Lesson.doc.card">Salt &amp; pepper</card-message>'), {
    text: "Salt & pepper", images: [], files: [], selections: [], fromCard: { ref: "/_content/Lesson.doc.card" },
  });
  t.check(resendInput("Did you mean <card-message ref=\"/L.doc.card\">B</card-message>?"), {
    text: "Did you mean <card-message ref=\"/L.doc.card\">B</card-message>?", images: [], files: [], selections: [],
  });
});
