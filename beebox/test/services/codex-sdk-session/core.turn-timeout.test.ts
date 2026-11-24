// # Codex turn timeout
//
// Each Codex SDK session caller states a wall-clock turn cap, or `null` for
// none. With `null` only the stop signal ends a turn. Unattended agent runs
// keep their cap (`codex-agent.prompt-only.test.ts`).

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import {
  runCodexSdkTurn,
  type CodexSdkEvent,
  type CodexSdkThreadLike,
} from "../../../src/services/codex-sdk-session/core.js";

/** A thread whose turn reports its id, then runs until its signal aborts. */
function runningThread(): CodexSdkThreadLike {
  return {
    id: "thread-1",
    runStreamed: async (_input, turnOptions) => {
      const signal = turnOptions?.signal;
      async function* events(): AsyncGenerator<CodexSdkEvent> {
        yield { type: "thread.started", thread_id: "thread-1" };
        await new Promise<void>((resolve) => {
          if (signal === undefined) return;
          if (signal.aborted) resolve();
          else signal.addEventListener("abort", () => resolve(), { once: true });
        });
        throw new DOMException("aborted", "AbortError");
      }
      return { events: events() };
    },
  };
}

/** Run `body` while recording the delay of every timer it arms. */
async function armedTimers<T>(t: Test, body: () => Promise<T>): Promise<{ result: T; delays: unknown[] }> {
  const calls = t.capture(globalThis, "setTimeout", globalThis.setTimeout);
  try {
    const result = await body();
    return { result, delays: calls().map((call) => call.args[1]) };
  } finally {
    calls.restore();
  }
}

// ## The stop signal ends an uncapped turn
//
// With no cap, no timer is armed, and the caller's signal (the chat's stop
// button) is what ends the turn.
void test("The stop signal ends an uncapped turn", async (t) => {
  const stop = new AbortController();
  const { result, delays } = await armedTimers(t, () =>
    runCodexSdkTurn(runningThread(), {
      input: "work",
      turnTimeoutMs: null,
      signal: stop.signal,
      onSessionId: () => stop.abort(),
    }),
  );
  t.check(delays, []);
  t.check(result, {
    sessionId: "thread-1",
    output: "",
    resultText: "",
    durationMs: any(Number),
    status: "interrupted",
    error: "Codex turn was interrupted",
    usage: null,
    items: [],
  });
});

// ## A capped turn still times out
//
// The cap's timer is unref'd so it never holds a process open, and the turn
// waits on nothing else; a ref'd interval keeps the test process alive until
// the timer fires.
void test("A capped turn still times out", async (t) => {
  const keepAlive = setInterval(() => {}, 1000);
  t.teardown(() => clearInterval(keepAlive));
  const { result, delays } = await armedTimers(t, () => runCodexSdkTurn(runningThread(), { input: "work", turnTimeoutMs: 20 }));
  t.check(delays, [20]);
  t.check(result, {
    sessionId: "thread-1",
    output: "",
    resultText: "",
    durationMs: any(Number),
    status: "failed",
    error: "Codex SDK turn did not complete before the timeout",
    usage: null,
    items: [],
  });
});
