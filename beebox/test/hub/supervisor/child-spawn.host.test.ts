// # A box child binds the address the hub dials
//
// The hub proxies to 127.0.0.1. A child left on the default host, `localhost`,
// came up on ::1 alone when another process already held 127.0.0.1:<port>, said
// it was serving, and the hub sent the box's traffic to that other process
// (2026-08-21-ipv4-ipv6-port-collision-serves-wrong-process). The child is told
// 127.0.0.1, so losing the port is a failed start, which the hub retries.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import fastify from "fastify";
import { once } from "node:events";
import net from "node:net";
import { defaultSpawnChild, spawnBoxChild, type SpawnChildFn } from "../../../src/hub/supervisor/child-spawn.js";
import { listenOn } from "../../../src/webapp/server/listen-target.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

void test("a child whose port is taken on 127.0.0.1 fails to start", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());

  // Record the arguments, then run a no-op node in place of `bbx engine serve`.
  let serveArgs: string[] = [];
  const spawn: SpawnChildFn = (params) => {
    serveArgs = params.args;
    const child = defaultSpawnChild({ ...params, bbxBinary: process.execPath, args: ["-e", ""] });
    // The stand-in child exits at once; the teardown settles this promise.
    child.catch(() => {});
    return child;
  };
  const { child, port } = await spawnBoxChild({ root: box.root, slug: "own", hubSecret: "h", spawn });
  t.teardown(() => Promise.allSettled([child]));

  const other = net.createServer().listen(port, "127.0.0.1");
  await once(other, "listening");
  t.teardown(() => { other.close(); });
  const server = fastify();
  t.teardown(() => server.close());
  const hostFlag = serveArgs.indexOf("--host");
  const host = hostFlag === -1 ? "localhost" : (serveArgs[hostFlag + 1] ?? "");
  await t.checkThrows(async () => { await listenOn(server, { kind: "tcp", port, host }); }, `Error: listen EADDRINUSE: address already in use 127.0.0.1:${String(port)}`);
});
