// # `run()`'s wall-clock ceiling
//
// agent-browser 0.27.0's `wait --fn` polls forever unless
// `AGENT_BROWSER_DEFAULT_TIMEOUT` is set, and an unbounded child hung
// `screenshot`, `snapshot`, and `open`. `timeoutMs` is the backstop under the
// settle wait: whatever the upstream binary does about timeouts, the wrapper
// cannot hang forever.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { AgentBrowserError, chooseLaunch, killsChildren, run, traceLabel } from "../src/runner.ts";

async function refused(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return "(no error)";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

// ## A child that ignores its own timeout is still killed
void test("A child that ignores its own timeout is still killed", async (t) => {
  const killed = await refused(async () => run(["--version"], { timeoutMs: 1 }));
  t.check(killed, "agent-browser exited -1: killed after 1ms");
});

// ## A kill by the ceiling is marked, so a caller can say upstream never answered
void test("A kill by the ceiling is marked, so a caller can say upstream never answered", async (t) => {
  const flag = await run(["--version"], { timeoutMs: 1 }).then(() => "(no error)", (e: unknown) => e instanceof AgentBrowserError ? e.timedOut : String(e));
  t.check(flag, true);
  t.check(new AgentBrowserError({ code: 1, stderr: "✗ boom", stdout: "", args: ["snapshot"] }).timedOut, false);
});

// ## A client ended by a signal says which signal and how long it ran
//
// A signal leaves no exit code and no output; the old report was an empty exit 1
// (2026-10-22 journey walks: every `snapshot` for a whole walk).
void test("A client ended by a signal says which signal and how long it ran", async (t) => {
  const killed = new AgentBrowserError({ code: -1, stderr: "", stdout: "", args: ["snapshot", "-i"], signal: "SIGTERM", elapsedMs: 62_400 });
  t.check(killed.message, "snapshot killed by SIGTERM after 62 s");
  t.check(killed.signal, "SIGTERM");
  t.check(killed.report, "snapshot killed by SIGTERM after 62 s");
});

// ## An exit with no output says upstream gave none
void test("An exit with no output says upstream gave none", async (t) => {
  const silent = new AgentBrowserError({ code: 1, stderr: "", stdout: "  ", args: ["snapshot"] });
  t.check(silent.report, "agent-browser exited 1: upstream gave no output");
});

// # Which program runs the client
//
// The `agent-browser.js` shim costs a Node start per call (plan:browse-per-command-cost).
// On macOS the native file runs directly when it is executable; every other case
// keeps the shim, which repairs the execute bit and handles Linux and Windows.

const BIN = "/pkg/agent-browser/bin";

// ## macOS runs the executable native client directly
void test("macOS runs the executable native client directly", async (t) => {
  for (const arch of ["arm64", "x64"]) {
    t.check(chooseLaunch({ platform: "darwin", arch, binDir: BIN, executable: () => true }), {
      command: `${BIN}/agent-browser-darwin-${arch}`,
      prefix: [],
    });
  }
});

// ## A native file that is not executable goes through the shim, which repairs it
void test("A native file that is not executable goes through the shim, which repairs it", async (t) => {
  t.check(chooseLaunch({ platform: "darwin", arch: "arm64", binDir: BIN, executable: () => false }), {
    command: "node",
    prefix: [`${BIN}/agent-browser.js`],
  });
});

// ## Other platforms keep the shim
void test("Other platforms keep the shim", async (t) => {
  const asked: string[] = [];
  const launch = chooseLaunch({ platform: "linux", arch: "x64", binDir: BIN, executable: (p) => { asked.push(p); return true; } });
  t.check(launch, { command: "node", prefix: [`${BIN}/agent-browser.js`] });
  t.check(asked, []);
});

// ## The trace names the subcommand, never a value
//
// `cookies set <name> <value>` carries the browse key.
void test("The trace names the subcommand, never a value", async (t) => {
  t.check(traceLabel(["cookies", "set", "bbx_browse_key", "secret", "--httpOnly"]), "cookies set");
  t.check(traceLabel(["get", "url"]), "get url");
  t.check(traceLabel(["eval", "document.title"]), "eval");
  t.check(traceLabel([]), "(none)");
});

// ## A timeout kills the shim's client, but never the daemon the native client launched
//
// The native client's child is the browser daemon it just started (still its
// child until the client exits); killing it would close the browser because a
// health probe timed out. The shim's child is the client, which holds our pipes.
void test("A timeout kills the shim's client, but never the daemon the native client launched", async (t) => {
  t.check(
    {
      native: killsChildren({ command: `${BIN}/agent-browser-darwin-arm64`, prefix: [] }),
      shim: killsChildren({ command: "node", prefix: [`${BIN}/agent-browser.js`] }),
    },
    { native: false, shim: true },
  );
});
