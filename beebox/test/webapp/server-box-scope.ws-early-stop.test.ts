// # A subscription stopped at once does not stay open
//
// A client can stop a subscription in the same moment it starts it: a person
// passes through a chat, or a reconnecting socket resends a start for a page
// that is already closing. `@trpc/server` 11.17 discarded a stop that arrived
// before the start had been registered, so the subscription ran until the socket
// closed, and in chat presence a person stayed shown in a chat they had left
// (issues/closed/bugs/2026-11-12-trpc-ws-drops-early-subscription-stop.md). This holds
// the version we install to stopping it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { initTRPC } from "@trpc/server";
import { applyWSSHandler } from "@trpc/server/adapters/ws";
import { once } from "node:events";
import { WebSocket, WebSocketServer } from "ws";

test("a start and a stop sent together leave nothing running", async (t) => {
  const running = new Set<string>();
  const trpc = initTRPC.create();
  const router = trpc.router({
    ping: trpc.procedure.query(() => "pong"),
    watch: trpc.procedure.input((value) => String(value)).subscription(async function* ({ input, signal }) {
      running.add(input);
      try {
        yield "here";
        if (signal !== undefined && !signal.aborted) await once(signal, "abort");
      } finally {
        running.delete(input);
      }
    }),
  });
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  t.teardown(() => new Promise((resolve) => { wss.close(resolve); }));
  // The app's context is asynchronous too; that wait is where the stop was lost.
  applyWSSHandler({ wss, router, createContext: async () => ({}) });
  await once(wss, "listening");
  const address = wss.address();
  if (address === null || typeof address === "string") throw new TypeError("expected a TCP address");
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}`);
  t.teardown(() => socket.terminate());
  await once(socket, "open");
  const answered = new Set<unknown>();
  socket.on("message", (data) => { answered.add(JSON.parse(String(data)).id); });
  const send = (message: object) => { socket.send(JSON.stringify(message)); };
  const start = (id: number, input: string) => { send({ id, method: "subscription", params: { path: "watch", input } }); };

  // One frame per message; both are in the socket before the server reads either.
  start(1, "passing through");
  send({ id: 1, method: "subscription.stop" });
  // Sent last, so its answer comes after the server has handled both.
  send({ id: 2, method: "query", params: { path: "ping" } });
  await eventually(() => answered.has(2), { label: "the answer to a later query" });
  // A subscription that stays, to show that a running one is counted.
  start(3, "staying");
  await eventually(() => running.has("staying"), { label: "the second subscription" });
  t.check([...running], ["staying"]);

  send({ id: 3, method: "subscription.stop" });
  await eventually(() => running.size === 0, { label: "the second subscription to end" });
});
