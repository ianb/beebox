// # What `bbx chat open` tells the agent
//
// One line per server answer. Only a confirmed open is success; every other
// line says the card may not be on screen and to link it in the reply.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { openOutcomeLine } from "../../../../src/cli/commands/chat/open.js";

void test("each server answer becomes one line for the agent", async (t) => {
  t.check({
    beside: openOutcomeLine(200, { shown: "/_content/A.doc.card#steps", placement: "beside-chat", channel: "web-desktop", why: "the steps you asked for" }),
    front: openOutcomeLine(200, { shown: "/_content/A.doc.card", placement: "foreground", channel: "ios-native", why: "the exercise" }),
    full: openOutcomeLine(200, { shown: "/_content/A.doc.card?full=1", placement: "full-screen", channel: "web-desktop", why: "the board" }),
    noClient: openOutcomeLine(504, { error: "no-client" }),
    timeout: openOutcomeLine(504, { error: "timeout" }),
    failed: openOutcomeLine(502, { error: "failed", reason: "workspace not ready" }),
    refused: openOutcomeLine(422, { error: "not-found", message: "no card at /_content/B.doc.card" }),
    unknown: openOutcomeLine(500, "oops"),
  }, {
    beside: { ok: true, line: "shown beside the chat: /_content/A.doc.card#steps (web-desktop)\nwhy: the steps you asked for" },
    front: { ok: true, line: "shown in front of the chat: /_content/A.doc.card (ios-native)\nwhy: the exercise" },
    full: { ok: true, line: "shown full screen: /_content/A.doc.card?full=1 (web-desktop)\nwhy: the board" },
    noClient: { ok: false, line: "no-client: no screen is showing this conversation; link the card in your reply instead" },
    timeout: { ok: false, line: "timeout: a screen saw the request but did not confirm; it may be open; link the card in your reply instead" },
    failed: { ok: false, line: "failed: workspace not ready; link the card in your reply instead" },
    refused: { ok: false, line: "not-found: no card at /_content/B.doc.card" },
    unknown: { ok: false, line: "error: server returned 500" },
  });
});
