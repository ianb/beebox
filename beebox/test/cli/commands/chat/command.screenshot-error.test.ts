// # nonJsonError
//
// A screenshot reply that is not JSON prints its status and the page's text,
// not HTML markup; a gateway error says not to ask the person again at once.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { nonJsonError } from "../../../../src/cli/commands/chat/command.js";

void test("An HTML gateway page becomes one line of text, with advice not to ask again", async (t) => {
  const body = "<html><head><title>502 Bad Gateway</title><style>body{color:red}</style></head><body><h1>Bad Gateway</h1></body></html>";
  t.check(nonJsonError({ status: 502, body }), "error: server returned 502 (502 Bad Gateway Bad Gateway). The request may already have reached the person; ask them in chat before requesting another screenshot.");
});

void test("Other statuses get no advice, and an empty body adds nothing", async (t) => {
  t.check(nonJsonError({ status: 500, body: "" }), "error: server returned 500.");
  t.check(nonJsonError({ status: 404, body: "x".repeat(300) }), `error: server returned 404 (${"x".repeat(200)}…).`);
});
