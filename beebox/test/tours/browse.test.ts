// # `BrowseSession.batch`: one process for several commands
//
// `bin/browse batch --json --bail` stops at the first failure and exits 1 with
// the entries on stdout. A failed run stays failed; the entries only name the
// command that failed (plan:theme-check-shared-browser-and-batch).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { BatchError, BrowseError, BrowseSession, parseBatch } from "./tour-lib/browse.js";

/** A session whose `bin/browse` call is replaced by a canned outcome. */
class CannedSession extends BrowseSession {
  private readonly canned: { code: number; stdout: string };
  constructor(canned: { code: number; stdout: string }) {
    super("canned");
    this.canned = canned;
  }
  override async run(args: readonly string[]): Promise<{ stdout: string; stderr: string }> {
    if (this.canned.code !== 0) throw new BrowseError({ args, stderr: "upstream stderr", stdout: this.canned.stdout, code: this.canned.code });
    return { stdout: this.canned.stdout, stderr: "" };
  }
}

async function outcome(session: BrowseSession): Promise<unknown> {
  try {
    return { entries: (await session.batch([["wait", "a"], ["wait", "b"]])).length };
  } catch (e) {
    return { error: e instanceof BatchError ? `BatchError ${String(e.index)}: ${e.message}` : e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
  }
}

const ok = { command: ["wait", "a"], error: null, result: null, success: true };
const failed = { command: ["wait", "b"], error: "Wait timed out after 25000ms", result: null, success: false };

// ## A failed command is named by its index, so the caller keeps its own message
void test("A failed command is named by its index, so the caller keeps its own message", async (t) => {
  t.check(await outcome(new CannedSession({ code: 1, stdout: JSON.stringify([ok, failed]) })), {
    error: "BatchError 1: bin/browse batch: command 2 (wait b) failed: Wait timed out after 25000ms",
  });
});

// ## A wrapper failure after upstream succeeded stays a failure
//
// `bin/browse` can exit 1 after every command ran (a worker that lost its
// shared browser): all-success entries must not turn that into a result.
void test("A wrapper failure after upstream succeeded stays a failure", async (t) => {
  t.check(await outcome(new CannedSession({ code: 1, stdout: JSON.stringify([ok, { ...ok, command: ["wait", "b"] }]) })), {
    error: "BrowseError: bin/browse batch --json --bail exited 1: upstream stderr",
  });
});

// ## Unreadable output keeps the original error
void test("Unreadable output keeps the original error", async (t) => {
  t.check(await outcome(new CannedSession({ code: 1, stdout: "✗ CDP WebSocket connect failed" })), {
    error: "BrowseError: bin/browse batch --json --bail exited 1: upstream stderr",
  });
});

// ## A successful batch returns every entry
void test("A successful batch returns every entry", async (t) => {
  t.check(await outcome(new CannedSession({ code: 0, stdout: JSON.stringify([ok, { ...ok, command: ["wait", "b"] }]) })), { entries: 2 });
  t.check(parseBatch('[{"success":"yes"}]'), null);
});

// ## A failed entry without its command or error keeps the original diagnostic
void test("A failed entry without its command or error keeps the original diagnostic", async (t) => {
  t.check(await outcome(new CannedSession({ code: 1, stdout: '[{"success":false}]' })), {
    error: "BrowseError: bin/browse batch --json --bail exited 1: upstream stderr",
  });
});
