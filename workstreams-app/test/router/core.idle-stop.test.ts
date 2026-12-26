// The router's idle stop asks the backend whether agent work is running
// (workstreams-app/src/router/core/idle-stop.ts). A chat turn with its tab
// closed, or a background task after its turn, sends no HTTP, so the timer
// alone used to stop a worktree with work running. Work running → keep and
// check again; no answer → stop as before; work past the cap → stop anyway.
//
// Run with:
//   node --import tsx --test workstreams-app/test/router/core.idle-stop.test.ts

import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { makeHarness, startReady, ticks } from "./core-harness.js";
import { decideIdleStop, IDLE_STOP_PING_QUIET_MS } from "../../src/router/core/idle-stop.js";
import { dispatchRouterRequest } from "../../src/router/server/dispatch.js";
import { parseWorkHold } from "../../src/router/server/work-hold.js";
import { readyLifecycle } from "../../src/router/lifecycle.js";
import type { RouterWorkHold } from "../../src/router/effects.js";

const IDLE = 300_000;
const working: RouterWorkHold = { held: true, reasons: ["test1: background-task"], unanswered: [] };
const quiet: RouterWorkHold = { held: false, reasons: [], unanswered: [] };

test("the decision: no answer or no work stops; work keeps until the cap", () => {
  const base = { lastActivity: 0, now: 1_000, maxHoldMs: 10_000 };
  assert.deepEqual(
    [
      decideIdleStop({ ...base, hold: null }),
      decideIdleStop({ ...base, hold: quiet }),
      decideIdleStop({ ...base, hold: working }),
      decideIdleStop({ ...base, hold: working, now: 9_999 }),
      decideIdleStop({ ...base, hold: working, now: 10_000 }),
    ],
    ["stop", "stop", "keep", "keep", "stop-capped"],
  );
});

test("a backend with no answer is stopped as before, and the log says why", async () => {
  const h = await makeHarness();
  try {
    const handle = await startReady(h, "wt");
    const port = readyLifecycle(handle)?.backendPort;
    h.clock.advance(IDLE);
    await ticks(20);
    assert.equal(h.core.getHandle("wt"), undefined);
    assert.deepEqual(h.workHoldCalls, [{ backendPort: port, probeKey: "router-probe-key" }]);
    assert.deepEqual(h.logs.filter((l) => l.includes("idle")), ["[wt] idle for 300000ms, shutting down (the backend gave no work answer)"]);
  } finally {
    await h.cleanup();
  }
});

test("work running keeps the worktree and checks again; it stops once the work ends", async () => {
  const h = await makeHarness();
  try {
    await startReady(h, "wt");
    h.workHoldAnswer.next = () => Promise.resolve(working);
    h.clock.advance(IDLE);
    await ticks(20);
    assert.notEqual(h.core.getHandle("wt"), undefined);
    h.workHoldAnswer.next = () => Promise.resolve({ held: false, reasons: [], unanswered: ["old"] });
    h.clock.advance(IDLE);
    await ticks(20);
    assert.equal(h.core.getHandle("wt"), undefined);
    assert.deepEqual(h.logs.filter((l) => l.includes("idle")), [
      "[wt] idle for 300000ms but agent work is running (test1: background-task); checking again in 300000ms",
      "[wt] idle for 600000ms, shutting down (no work answer from: old)",
    ]);
  } finally {
    await h.cleanup();
  }
});

test("work that holds past the cap since the last request is stopped anyway", async () => {
  const h = await makeHarness();
  try {
    await startReady(h, "wt");
    h.workHoldAnswer.next = () => Promise.resolve(working);
    for (let elapsed = 0; elapsed < 8 * 60 * 60 * 1000; elapsed += IDLE) {
      h.clock.advance(IDLE);
      await ticks(20);
    }
    assert.equal(h.core.getHandle("wt"), undefined);
    assert.equal(h.logs.at(-1), "[wt] agent work has held this worktree 28800000ms past its last request, over the 28800000ms cap; shutting down anyway (test1: background-task)");
  } finally {
    await h.cleanup();
  }
});

// A cap that is not a whole number of idle periods: the last keep checks again
// exactly at the cap, not a full period past it.
test("the check after a keep never lands past the cap", async () => {
  const h = await makeHarness({ maxWorkHoldMs: 400_000 });
  try {
    await startReady(h, "wt");
    h.workHoldAnswer.next = () => Promise.resolve(working);
    h.clock.advance(IDLE);
    await ticks(20);
    h.clock.advance(100_000);
    await ticks(20);
    assert.equal(h.core.getHandle("wt"), undefined);
    assert.deepEqual(h.logs.filter((l) => l.includes("agent work")), [
      "[wt] idle for 300000ms but agent work is running (test1: background-task); checking again in 100000ms",
      "[wt] agent work has held this worktree 400000ms past its last request, over the 400000ms cap; shutting down anyway (test1: background-task)",
    ]);
  } finally {
    await h.cleanup();
  }
});

// A request while the router waits for the answer re-arms the timer; the
// stale "no work" verdict must not stop the worktree under that request.
test("a request during the ask wins over a stale idle verdict", async () => {
  const h = await makeHarness();
  try {
    await startReady(h, "wt");
    let answer: (hold: RouterWorkHold | null) => void = () => {};
    h.workHoldAnswer.next = () => new Promise((resolve) => { answer = resolve; });
    h.clock.advance(IDLE);
    await ticks(5);
    const handle = await h.core.ensureRunning("wt");
    answer(quiet);
    await ticks(20);
    assert.equal(h.core.getHandle("wt"), handle);
    assert.notEqual(readyLifecycle(handle), null);
  } finally {
    await h.cleanup();
  }
});

// The key reaches the backend and never Vite, even when the shell exports one.
test("the probe key goes to the backend only", async () => {
  process.env.BBX_WORK_PROBE_KEY = "from-the-shell";
  const h = await makeHarness();
  try {
    await startReady(h, "wt");
    const [backend, vite] = h.spawner.lifecycleCalls();
    // `extendEnv: false`, or Execa would merge the shell's copy back into Vite's env.
    assert.deepEqual(
      [backend?.options.env?.BBX_WORK_PROBE_KEY, vite?.options.env?.BBX_WORK_PROBE_KEY, backend?.options.extendEnv, vite?.options.extendEnv],
      ["router-probe-key", undefined, false, false],
    );
  } finally {
    delete process.env.BBX_WORK_PROBE_KEY;
    await h.cleanup();
  }
});

// Anything but the exact shape is no answer, so the idle stop proceeds as before.
test("the router reads only a well-formed work-hold answer", () => {
  assert.deepEqual(
    [
      parseWorkHold({ held: true, reasons: ["a: chat-turn"], unanswered: [] }),
      parseWorkHold({ held: "yes", reasons: [], unanswered: [] }),
      parseWorkHold({ held: true, reasons: [1], unanswered: [] }),
      parseWorkHold({ held: true, reasons: [] }),
      parseWorkHold(null),
    ],
    [{ held: true, reasons: ["a: chat-turn"], unanswered: [] }, null, null, null, null],
  );
});

/** One request through the router's dispatch: its status, or the error code of a dropped connection. */
async function ask(server: http.Server, accept: string): Promise<number | string | undefined> {
  const address = server.address();
  assert.ok(typeof address === "object" && address !== null);
  const { port } = address;
  return new Promise((resolve) => {
    http.get({ host: "127.0.0.1", port, path: "/wt/", agent: false, headers: { accept } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", (error: NodeJS.ErrnoException) => { resolve(error.code); });
  });
}

// The stop closes an open tab's HMR socket, and Vite's client answers with an
// HTTP ping within milliseconds. That ping restarted the worktree every time.
// Any HTTP answer makes Vite reload the page, so the connection is dropped.
test("Vite's ping after an idle stop does not restart the worktree; other requests do", async () => {
  const h = await makeHarness();
  let authorizing = 0;
  const server = http.createServer((req, res) => {
    const arrivedAt = h.core.now();
    h.clock.advance(authorizing);
    void dispatchRouterRequest(
      { core: h.core, workstreamsApp: undefined },
      { req, res, arrivedAt, decision: { allow: true, route: { kind: "unauth-allowlist" } } },
    );
  });
  try {
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    await startReady(h, "wt");
    h.clock.advance(IDLE);
    await ticks(20);
    // From here a request that reaches the start path answers 404, not a real cold start.
    h.unknownNames.add("wt");
    assert.equal(await ask(server, "text/x-vite-ping"), "ECONNRESET");
    assert.equal(await ask(server, "text/html"), 404);
    // Authorization that outlasts the quiet period does not let a ping through.
    authorizing = IDLE_STOP_PING_QUIET_MS;
    assert.equal(await ask(server, "text/x-vite-ping"), "ECONNRESET");
    authorizing = 0;
    assert.equal(await ask(server, "text/x-vite-ping"), 404);
  } finally {
    server.close();
    await h.cleanup();
  }
});

test("only an idle stop quiets the ping, and only while the worktree is cold", async () => {
  const h = await makeHarness();
  try {
    await startReady(h, "wt");
    await h.core.stopWorktree("wt");
    assert.equal(h.core.recentlyIdleStopped("wt", h.clock.now()), false);
    await startReady(h, "wt");
    h.clock.advance(IDLE);
    await ticks(20);
    assert.equal(h.core.recentlyIdleStopped("wt", h.clock.now()), true);
    await startReady(h, "wt");
    assert.equal(h.core.recentlyIdleStopped("wt", h.clock.now()), false);
  } finally {
    await h.cleanup();
  }
});
