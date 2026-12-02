// A start that loses a port to another process re-allocates and tries again in
// place, instead of parking `failed` until a person notices
// (issues/closed/bugs/2026-08-18-vite-port-walk-steals-the-hub-port.md; `main` sat
// failed for 13 hours on 2026-11-30 from one such collision).

import assert from "node:assert/strict";
import test from "node:test";
import { failedLifecycle, readyLifecycle } from "../../src/router/lifecycle.js";
import { isPortCollision, PORT_COLLISION_RETRIES } from "../../src/router/core/port-collision.js";
import { deferred, makeHarness, ticks, type FakeChild, type Harness } from "./core-harness.js";

/** The [fastify, vite] pair of the `n`th startup attempt (0-based). */
function attempt(h: Harness, n: number): { fastify: FakeChild; vite: FakeChild } {
  const calls = h.spawner.lifecycleCalls();
  const fastify = calls[n * 2]?.child;
  const vite = calls[n * 2 + 1]?.child;
  assert.ok(fastify && vite, `attempt ${String(n)} spawned both children`);
  return { fastify, vite };
}

/** The port Vite was told to bind in the `n`th attempt. */
function vitePort(h: Harness, n: number): number {
  const args = h.spawner.lifecycleCalls()[n * 2 + 1]?.args ?? [];
  return Number(args[args.indexOf("--port") + 1]);
}

/** A real child: prints, exits, then its promise settles once stdio closes. */
function dieWith(child: FakeChild, output: string): void {
  child.emitStderr(output);
  child.fireExit(1, null);
  child.reject(new Error("exited"));
}

test("isPortCollision matches only the exiting child's own port", () => {
  const ports = { frontendPort: 24001, backendPort: 24017 };
  const vite = { label: "vite", code: 1, signal: null };
  const hub = { label: "fastify", code: 1, signal: null };
  assert.equal(isPortCollision({ exit: vite, ports, output: "error when starting dev server:\nError: Port 24001 is already in use\n" }), 24001);
  assert.equal(isPortCollision({ exit: hub, ports, output: "Error: listen EADDRINUSE: address already in use 127.0.0.1:24017\n" }), 24017);
  // One of the hub's box children lost ITS port: not the hub's own bind.
  assert.equal(isPortCollision({ exit: hub, ports, output: "Error: listen EADDRINUSE: address already in use 127.0.0.1:240170\n" }), null);
  assert.equal(isPortCollision({ exit: hub, ports, output: "Error: listen EADDRINUSE: address already in use 127.0.0.1:51234\n" }), null);
  // The right message about the other child's port.
  assert.equal(isPortCollision({ exit: vite, ports, output: "Error: Port 24017 is already in use\n" }), null);
  assert.equal(isPortCollision({ exit: vite, ports, output: "SyntaxError: Unexpected token\n" }), null);
});

test("a Vite port collision re-allocates and the original request gets a ready worktree", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const started = h.core.ensureRunning("wt");
  await h.awaitProbes(2);
  const first = attempt(h, 0);
  dieWith(first.vite, `Error: Port ${String(vitePort(h, 0))} is already in use\n`);

  const probes = await h.awaitProbes(2);
  assert.equal(probes.length, 2, "a second attempt reached readiness");
  assert.notEqual(vitePort(h, 1), vitePort(h, 0), "the second attempt has a fresh port");
  for (const probe of probes) probe.resolve();
  const handle = await started;
  assert.ok(readyLifecycle(handle), "the same request ends ready");

  // The abandoned pair was killed and its pidfile removed.
  assert.ok(h.killCalls.some((k) => k.pid === first.fastify.pid), "old hub killed");
  assert.ok(h.removeCalls.some((r) => r.expect?.fastifyPid === first.fastify.pid), "old pidfile removed");
  assert.ok(h.logs.some((l) => /port \d+ was taken during startup; re-allocating \(attempt 1\/2\)/u.test(l)));

  // The killed hub's exit lands after the replacement is serving. It must not
  // tear the replacement down.
  first.fastify.fireExit(null, "SIGTERM");
  await ticks(4);
  assert.equal(h.core.getHandle("wt"), handle, "replacement still in the map");
  assert.ok(readyLifecycle(handle), "replacement still ready");
});

test("output that arrives after the exit event still counts", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const started = h.core.ensureRunning("wt");
  await h.awaitProbes(2);
  const { vite } = attempt(h, 0);
  // Node emits `exit` before the child's stdio has drained.
  vite.fireExitUnsettled(1, null);
  await ticks(4);
  vite.emitStderr(`Error: Port ${String(vitePort(h, 0))} is already in use\n`);
  vite.reject(new Error("exited"));

  const probes = await h.awaitProbes(2);
  for (const probe of probes) probe.resolve();
  assert.ok(readyLifecycle(await started));
});

test("a hub EADDRINUSE on its own port re-allocates too", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const started = h.core.ensureRunning("wt");
  await h.awaitProbes(2);
  const { fastify } = attempt(h, 0);
  const backendPort = vitePort(h, 0) + 1; // the harness hands out sequential ports
  dieWith(fastify, `Error: listen EADDRINUSE: address already in use 127.0.0.1:${String(backendPort)}\n`);

  const probes = await h.awaitProbes(2);
  for (const probe of probes) probe.resolve();
  assert.ok(readyLifecycle(await started));
});

test("any other child death still parks on the first failure", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const started = h.core.ensureRunning("wt");
  await h.awaitProbes(2);
  const settled = assert.rejects(started, /vite exited during startup/u);
  const { vite } = attempt(h, 0);
  // Exits, prints something unrelated, and never settles: the drain wait is
  // bounded by the clock, not by the child.
  vite.emitStderr("SyntaxError: Unexpected token\n");
  vite.fireExitUnsettled(1, null);
  await ticks(4);
  h.clock.advance(2_000);
  await settled;

  assert.equal(h.spawner.lifecycleCalls().length, 2, "no second attempt");
  assert.equal(failedLifecycle(h.core.getHandle("wt")!)?.lastError.phase, "childExit");
});

test("a port that keeps colliding parks as childExit with no load-retry", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const started = h.core.ensureRunning("wt");
  const settled = assert.rejects(started, /vite exited during startup/u);
  for (let n = 0; n <= PORT_COLLISION_RETRIES; n++) {
    await h.awaitProbes(2);
    dieWith(attempt(h, n).vite, `Error: Port ${String(vitePort(h, n))} is already in use\n`);
  }
  await settled;

  assert.equal(h.spawner.lifecycleCalls().length, (PORT_COLLISION_RETRIES + 1) * 2);
  const failed = failedLifecycle(h.core.getHandle("wt")!);
  assert.equal(failed?.lastError.phase, "childExit");
  assert.equal(failed?.retryAfter, null, "parked for good, not scheduled for the load-retry");
});

test("a child that dies while the pidfile write is pending is still childExit", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();
  const gate = deferred();
  h.writeGate.value = gate.promise;

  const started = h.core.ensureRunning("wt");
  const settled = assert.rejects(started, /vite exited during startup/u);
  while (h.spawner.lifecycleCalls().length < 2) await ticks(1);
  const { vite } = attempt(h, 0);
  vite.emitStderr("SyntaxError: Unexpected token\n");
  vite.fireExit(1, null);
  vite.reject(new Error("exited"));
  // The write finishes after the death; bring-up then moves on to readiness.
  gate.resolve();
  await settled;

  const failed = failedLifecycle(h.core.getHandle("wt")!);
  assert.equal(failed?.lastError.phase, "childExit", "not waitForHttp, which would schedule the load-retry");
  assert.equal(failed?.retryAfter, null);
});

test("a stop during the re-allocation spawns nothing more", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const started = h.core.ensureRunning("wt");
  const settled = assert.rejects(started, /superseded/u);
  await h.awaitProbes(2);
  const gate = deferred();
  h.removeGate.value = gate.promise;
  dieWith(attempt(h, 0).vite, `Error: Port ${String(vitePort(h, 0))} is already in use\n`);
  // Wait until the abandoned attempt is inside its pidfile removal.
  while (h.removeCalls.length === 0) await ticks(1);

  await h.core.stopWorktree("wt");
  gate.resolve();
  await settled;

  assert.equal(h.spawner.lifecycleCalls().length, 2, "no pair spawned after the stop");
  assert.equal(h.core.getHandle("wt"), undefined);
  const lastStream = h.logStreams.at(-1);
  assert.ok(lastStream?.writableEnded, "the unused attempt's log stream was closed");
});

test("a stale retry that resumes after a replacement is ready leaves the replacement alone", async (t) => {
  const h = await makeHarness();
  t.after(() => h.cleanup());
  h.manualProbes();

  const stale = h.core.ensureRunning("wt");
  const settled = assert.rejects(stale, /superseded/u);
  await h.awaitProbes(2);
  const gate = deferred();
  h.removeGate.value = gate.promise;
  dieWith(attempt(h, 0).vite, `Error: Port ${String(vitePort(h, 0))} is already in use\n`);
  while (h.removeCalls.length === 0) await ticks(1);

  // Stopped, then started again by a new request, while the stale start waits.
  await h.core.stopWorktree("wt");
  h.removeGate.value = undefined;
  const replacement = h.core.ensureRunning("wt");
  for (const probe of await h.awaitProbes(2)) probe.resolve();
  const ready = await replacement;
  assert.ok(readyLifecycle(ready));
  const hubConfigsBefore = h.hubConfigs.length;

  gate.resolve();
  await settled;

  assert.equal(h.spawner.lifecycleCalls().length, 4, "the stale start spawned nothing after resuming");
  assert.equal(h.hubConfigs.length, hubConfigsBefore, "nor rewrote the shared hub config");
  assert.equal(h.core.getHandle("wt"), ready, "the replacement still owns the name");
});
