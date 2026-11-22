// # `--browser-of`: a worker session in its host's browser
//
// A worker attaches once, to a host session of this worktree, and never
// re-attaches (plan:theme-check-shared-browser-and-batch).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createdTargetId, hoistBrowserOf, isLocalCdpUrl, workerState } from "../src/shared-browser.ts";

function refusal(fn: () => unknown): string {
  try {
    fn();
    return "(no error)";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

// ## The flag comes out of the arguments wherever it sits
void test("The flag comes out of the arguments wherever it sits", async (t) => {
  t.check(
    {
      before: hoistBrowserOf(["--browser-of", "host", "eval", "1"]),
      after: hoistBrowserOf(["eval", "1", "--browser-of", "host"]),
      absent: hoistBrowserOf(["eval", "1"]),
      twice: refusal(() => hoistBrowserOf(["--browser-of", "a", "--browser-of", "b", "eval"])),
      missing: refusal(() => hoistBrowserOf(["eval", "--browser-of"])),
      flagAsName: refusal(() => hoistBrowserOf(["--browser-of", "--no-wait", "open", "/"])),
    },
    {
      before: { args: ["eval", "1"], host: "host" },
      after: { args: ["eval", "1"], host: "host" },
      absent: { args: ["eval", "1"], host: null },
      twice: "--browser-of may only be specified once",
      missing: "--browser-of requires a session name",
      flagAsName: "--browser-of requires a session name",
    },
  );
});

// ## Only this machine's browser is joined
void test("Only this machine's browser is joined", async (t) => {
  t.check(
    {
      loopback: isLocalCdpUrl("ws://127.0.0.1:62618/devtools/browser/f9f68757-32a5-41a9-b0cc-7eaa77a4e182"),
      localhost: isLocalCdpUrl("ws://localhost:9222/devtools/browser/abc"),
      remote: isLocalCdpUrl("ws://10.0.0.5:9222/devtools/browser/abc"),
      lookalike: isLocalCdpUrl("ws://127.0.0.1.example.com:9222/devtools/browser/abc"),
      page: isLocalCdpUrl("ws://127.0.0.1:9222/devtools/page/abc"),
      empty: isLocalCdpUrl(""),
    },
    { loopback: true, localhost: true, remote: false, lookalike: false, page: false, empty: false },
  );
});

// ## A worker whose daemon exited has lost its browser; it never re-attaches
//
// A fresh tab would carry none of the caller's setup (the job's viewport) and
// could pass for the job's screen.
void test("A worker whose daemon exited has lost its browser; it never re-attaches", async (t) => {
  t.check(
    {
      fresh: workerState({ pid: null, alive: false }),
      running: workerState({ pid: 41, alive: true }),
      exited: workerState({ pid: 41, alive: false }),
    },
    { fresh: "never-started", running: "running", exited: "exited" },
  );
});

// ## The new window's target id comes from the reply to its own request
void test("The new window's target id comes from the reply to its own request", async (t) => {
  t.check(
    {
      reply: createdTargetId('{"id":1,"result":{"targetId":"ABC123"}}'),
      error: createdTargetId('{"id":1,"error":{"code":-32000,"message":"no"}}'),
      event: createdTargetId('{"method":"Target.targetCreated","params":{}}'),
      otherReply: createdTargetId('{"id":2,"result":{"targetId":"X"}}'),
      garbage: createdTargetId("not json"),
    },
    { reply: "ABC123", error: null, event: undefined, otherReply: undefined, garbage: undefined },
  );
});
