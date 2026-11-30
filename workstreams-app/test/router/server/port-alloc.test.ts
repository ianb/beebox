// The router's children get ports below the OS ephemeral range, where a
// process binding port 0 cannot land on them (server/port-alloc.ts).

import assert from "node:assert/strict";
import net from "node:net";
import test from "node:test";
import { freeRouterPort, NoRouterPortError, ROUTER_PORT_MAX, ROUTER_PORT_MIN } from "../../../src/router/server/port-alloc.js";

/** Listen on `port` at 127.0.0.1 until the returned close is called. */
async function hold(port: number): Promise<() => Promise<void>> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  return () => new Promise((resolve) => server.close(() => resolve()));
}

test("ports come from below both ephemeral ranges", async () => {
  const ports = await Promise.all(Array.from({ length: 8 }, () => freeRouterPort()));
  for (const p of ports) assert.ok(p >= ROUTER_PORT_MIN && p <= ROUTER_PORT_MAX && p < 32_768, `${String(p)} in range`);
  assert.equal(new Set(ports).size, ports.length, "parallel calls get distinct ports");
});

test("a port another process listens on is skipped", async (t) => {
  const taken = await freeRouterPort();
  const release = await hold(taken);
  t.after(release);
  const fallback = await freeRouterPort();
  const picks = [taken, fallback];
  // `now` far ahead so the first call's reservation of `taken` has expired and
  // only the listener can reject it.
  const got = await freeRouterPort({ pick: () => picks.shift() ?? fallback, now: () => Date.now() + 120_000 });
  assert.equal(got, fallback);
});

test("a port handed out a moment ago is not handed out again", async () => {
  const first = await freeRouterPort();
  // A free port whose own reservation is stamped two minutes ago, so it has
  // already expired: only `first` still counts as recently handed out.
  const fallback = await freeRouterPort({ now: () => Date.now() - 120_000 });
  const picks = [first, fallback];
  const got = await freeRouterPort({ pick: () => picks.shift() ?? fallback });
  assert.equal(got, fallback);
});

test("it gives up with a named error instead of looping", async (t) => {
  const taken = await freeRouterPort();
  const release = await hold(taken);
  t.after(release);
  await assert.rejects(freeRouterPort({ pick: () => taken, now: () => Date.now() + 240_000 }), NoRouterPortError);
});
