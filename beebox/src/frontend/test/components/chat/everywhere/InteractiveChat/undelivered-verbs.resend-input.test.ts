// # What Resend sends for an undelivered message
//
// plan:card-action-buttons. Resend rebuilds a typed send from the displayed
// words. A message that was one card press goes again as that press, with its
// card, so the agent still reads it as a press; mixed prose that happens to
// contain a marker goes as the prose.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import type { SessionEntry } from "../../../../../src/api.js";
import { resendInput } from "../../../../../src/components/chat/everywhere/InteractiveChat/undelivered-verbs.js";

/** An undelivered entry as the box's record gives it: one text block. */
function said(text: string): SessionEntry {
  return { uuid: "accepted-1", type: "user", timestamp: "2026-10-27T10:00:00Z", content: [{ type: "text", text }], undelivered: true };
}

void test("A whole-body card press is resent as a press; other words are resent as typed.", async (t) => {
  t.check(resendInput(said('<typed><card-message ref="/_content/Lesson.doc.card">Salt &amp; pepper</card-message></typed>')), {
    text: "Salt & pepper", images: [], files: [], selections: [], fromCard: { ref: "/_content/Lesson.doc.card" },
  });
  t.check(resendInput(said("<typed>Did you mean <card-message ref=\"/L.doc.card\">B</card-message>?</typed>")), {
    text: "Did you mean <card-message ref=\"/L.doc.card\">B</card-message>?", images: [], files: [], selections: [],
  });
});

// The record names each uploaded file in its `<attachments>` block, and the
// upload stays on the box. The words keep the file's token, so the resent
// message refers to it at the same place.
void test("A message with a file is resent with that file.", async (t) => {
  const message = "<typed>See [file#1] first</typed>\n<attachments>\n[file#1]: _tmp/chat/b1/plan.pdf\n</attachments>";
  t.check(resendInput(said(message)), {
    text: "See [file#1] first", images: [], selections: [], files: [{ id: 1, path: "_tmp/chat/b1/plan.pdf", originalName: "plan.pdf" }],
  });
});
