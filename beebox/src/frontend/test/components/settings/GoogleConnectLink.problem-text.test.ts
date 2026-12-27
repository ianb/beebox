// # What Settings says when Google Calendar or Drive cannot load
//
// The server's refusals are written for the box agent: they name `box.json`,
// secret names and `bbx` commands. A newcomer read one in Settings and could
// not act on it (issues/closed/bugs/2026-09-21-calendar-setup-surfaces-raw-host-and-box-config.md).
// The two setup refusals get the page's own words; the exact words are a choice.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { googleProblemText } from "../../../src/components/settings/GoogleConnectLink.js";

test("a setup refusal is said in the page's words", (t) => {
  const message = 'No secret named "google-oauth-client-id" exists on this machine. It can be declared (bbx secrets declare ...)';
  t.check(googleProblemText({ message, data: { code: "PRECONDITION_FAILED" } }, "Calendar"), "This box is not connected to Google. Google services in Admin shows what is missing.");
  t.check(googleProblemText({ message: "Set `googleServices.drive: true`", data: { code: "FORBIDDEN" } }, "Drive"), "Drive is turned off for this box. Turn it on under Google services in Admin.");
  t.end();
});

// Setup is fine and the request failed, so the reason is the only useful thing to show.
test("a failure of Google itself keeps its message", (t) => {
  t.check(googleProblemText({ message: "Google Calendar API: quota exceeded", data: { code: "INTERNAL_SERVER_ERROR" } }, "Calendar"), "Google Calendar API: quota exceeded");
  t.end();
});
