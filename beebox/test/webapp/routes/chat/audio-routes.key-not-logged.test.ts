// # A live dictation session does not log its provider key
//
// The realtime proxy logs one line when a session starts. That line used to
// carry the first 8 characters of the Mistral key, which then stayed in the
// service log (issue 2026-12-23-live-dictation-logs-part-of-the-mistral-key).
// It names the model only. The key here is a placeholder, and the provider
// connection is refused locally, so nothing leaves the machine.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import net from "node:net";
import tls from "node:tls";
import { WebSocket } from "ws";
import { makeTestServer, TEST_SLUG } from "../../../helpers/test-route-server.js";
import { eventually } from "@ianbicking/tap-check/check";
import { consoleLines } from "../../../helpers/console-lines.js";
import { grantSecret, setSecret } from "../../../../src/core/secrets/lifecycle.js";
import { boxSlug } from "../../../../src/lib/box-slug.js";

void test("the session-start line names the model, not the key", async (t) => {
  const ctx = await makeTestServer();
  t.teardown(() => ctx.cleanup());
  await setSecret({ name: "mistral", value: "placeholder-mistral-key" });
  await grantSecret({ slug: await boxSlug(ctx.boxRoot), name: "mistral", access: "server" });
  // `ws` opens a wss connection through `tls.connect`.
  t.intercept(tls, "connect", {
    value: () => {
      const socket = new net.Socket();
      process.nextTick(() => socket.destroy(new Error("provider refused by the test")));
      return socket;
    },
  });
  const logs = consoleLines(t, "log");
  const errors = consoleLines(t, "error");
  const origin = await ctx.server.listen({ port: 0, host: "127.0.0.1" });
  const socket = new WebSocket(`${origin.replace("http", "ws")}/${TEST_SLUG}/api/chat/transcribe-ws`);
  t.teardown(() => socket.terminate());
  const seen: string[] = [];
  await eventually(() => {
    seen.push(...logs().filter((line) => line.startsWith("[transcribe-ws] Session started")));
    return seen.length > 0;
  }, { label: "session started" });
  t.check(seen, ["[transcribe-ws] Session started (model: voxtral-mini-transcribe-realtime-2602)"]);
  const failures: string[] = [];
  await eventually(() => {
    failures.push(...errors());
    return failures.length > 0;
  }, { label: "provider refused" });
  t.check(failures, ["[transcribe-ws] Mistral error: provider refused by the test"]);
});
