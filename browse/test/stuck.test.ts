// # Telling "no answer" from other upstream failures
//
// A capture that gets no answer prints the display-asleep hint. Upstream 0.41.0
// reports a timed-out read itself, before this wrapper's ceiling fires, so its
// "os error 35" text counts as no answer too. Any other failure, such as a bad
// selector, is upstream's own message and passes through unchanged.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { AgentBrowserError } from "agent-browser-typed";
import { noAnswer, wedgedMessage } from "../src/stuck.ts";

const failure = (stderr: string, timedOut: boolean) => new AgentBrowserError({ code: 1, stderr, stdout: "", args: ["screenshot"], timedOut });

void test("Upstream's read timeout and the wrapper's own ceiling count as no answer; other failures do not", async (t) => {
  t.check([
    noAnswer(failure("✗ Failed to read: Resource temporarily unavailable (os error 35) (the command reached the daemon but no response came back; it may or may not have run, so it was not retried)", false)),
    noAnswer(failure("killed after 45000ms", true)),
    noAnswer(failure("✗ Element not found: #nope", false)),
    noAnswer(new Error("os error 35")),
  ], [true, true, false, false]);
});

// ## The recovery command names the session as the caller gave it
//
// A long `--session` name runs under a shortened one upstream, but the profile
// is derived from the given name, so a copied command must use that.
void test("The recovery command names the session as the caller gave it", async (t) => {
  const prior = { given: process.env["BROWSE_SESSION_NAME"], fitted: process.env["AGENT_BROWSER_SESSION"] };
  t.teardown(() => {
    for (const [key, value] of [["BROWSE_SESSION_NAME", prior.given], ["AGENT_BROWSER_SESSION", prior.fitted]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env["BROWSE_SESSION_NAME"] = "theme-check-74505-01c171d5-1";
  process.env["AGENT_BROWSER_SESSION"] = "theme-check-74505-21fef9bb";
  t.check(wedgedMessage().includes("`bin/browse --session theme-check-74505-01c171d5-1 close`"), true);
});
