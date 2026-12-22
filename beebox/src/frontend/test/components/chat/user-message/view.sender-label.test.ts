// # The name above another person's message
//
// An account with no display name was stored with its email as the name. The
// label shows a short name instead, so older transcripts read properly too.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UserMessage } from "../../../../src/components/chat/user-message/view.js";
import type { SessionEntry } from "../../../../src/api.js";

/** The label Priya sees above a message from this sender. */
function label(sender: Pick<SessionEntry, "user" | "userEmail">): string | undefined {
  const entry: SessionEntry = {
    uuid: "msg-1",
    type: "user",
    timestamp: "2026-01-01T00:00:00Z",
    content: [{ type: "text", text: "I can bring the folding table." }],
    ...sender,
  };
  const html = renderToStaticMarkup(React.createElement(UserMessage, { entries: [entry], currentUserEmail: "priya@example.com", currentUserName: "Priya" }));
  return /bbx-chat-sender-label[^>]*>([^<]*)</.exec(html)?.[1];
}

void test("the label shows a display name as stored, and shortens a name that is the sender's email", async (t) => {
  t.check(label({ user: "Idris Okafor", userEmail: "idris.okafor@example.com" }), "Idris Okafor");
  t.check(label({ user: "idris.okafor@example.com", userEmail: "idris.okafor@example.com" }), "idris.okafor");
  t.check(label({ user: "Idris Okafor" }), "Idris Okafor");
});
