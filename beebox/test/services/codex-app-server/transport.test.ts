// # The app-server transport: one loss path, bounded stderr, server requests
//
// The chat backend keeps one `codex app-server` per chat for hours
// (plan:codex-chat-app-server), so the transport must notice every way the
// connection can break, report it once after the process is gone, keep only a
// tail of stderr, and answer server requests the way its owner says. A fake
// app-server (`fake-app-server.ts` beside this file) plays each case.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { AppServerTransport, type AppServerExitError } from "../../../src/services/codex-app-server/transport.js";
import { installFakeCodexAppServer, type FakeAppServerMode } from "./fake-app-server.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

async function withFake(t: Test, mode: FakeAppServerMode) {
  const box = await makeTmpBox();
  const previous = installFakeCodexAppServer(box.root);
  t.teardown(async () => {
    if (previous === undefined) delete process.env["BBX_CODEX_BINARY"];
    else process.env["BBX_CODEX_BINARY"] = previous;
    await box.cleanup();
  });
  const losses: AppServerExitError[] = [];
  const notifications: { method: string; params: unknown }[] = [];
  const transport = new AppServerTransport({
    cwd: box.root,
    env: { ...process.env, FAKE_APP_SERVER_MODE: mode },
    label: "test",
    onServerRequest: (request) => ({ result: { permissions: {}, scope: "turn", for: request.method } }),
  });
  transport.onExit((error) => { losses.push(error); });
  transport.onNotification((method, params) => { notifications.push({ method, params }); });
  t.teardown(() => { transport.close(); });
  return { transport, losses, notifications };
}

const hello = { name: "test", title: "Test", version: "1" };

void test("A request gets its own answer, matched by id", async (t) => {
  const { transport } = await withFake(t, "echo");
  await transport.initialize(hello);
  t.check(await transport.request({ operation: "thread/start", params: {}, timeoutMs: 5_000 }), { echoed: "thread/start" });
});

// A line that is not JSON is loss, not a logged skip: an answer may have been
// in it. Loss is reported once, after the process has exited.
void test("A line that is not protocol ends the connection, reported once after exit", async (t) => {
  const { transport, losses } = await withFake(t, "garbage");
  await transport.initialize(hello);
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check(losses.map((error) => ({ name: error.name, detail: error.detail })), [
    { name: "AppServerExitError", detail: str`invalid JSON from subprocess: ${any(String)}` },
  ]);
});

void test("An exit during a request fails the request and reports the loss", async (t) => {
  const { transport, losses } = await withFake(t, "exit-on-request");
  await transport.initialize(hello);
  await t.checkThrows(() => transport.request({ operation: "turn/start", params: {}, timeoutMs: 5_000 }), "AppServerExitError");
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check(losses.map((error) => error.detail.split(" stderr=")[0]), ["code=3 signal=null"]);
});

// The stderr tail is bounded: the diagnostic keeps the last 16 KB, including
// the final words, not the whole stream.
void test("stderr is kept as a bounded tail that still ends with the last words", async (t) => {
  const { transport, losses } = await withFake(t, "stderr-flood");
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  const stderr = losses[0]?.detail.split(" stderr=")[1] ?? "";
  // 40 KB plus "\nlast words\n" was written; the last 16,384 characters are
  // kept, and the diagnostic trims the final newline.
  t.check({ length: stderr.length, end: stderr.slice(-10) }, { length: 16_383, end: "last words" });
});

void test("A server request gets the owner's answer", async (t) => {
  const { transport, notifications } = await withFake(t, "server-request");
  await transport.initialize(hello);
  for (let i = 0; i < 200 && notifications.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  t.check(notifications, [
    { method: "fake/answer", params: { id: 900, result: { permissions: {}, scope: "turn", for: "item/permissions/requestApproval" } } },
  ]);
});

// Abandoning (a `turn/start` that timed out may still be running) takes the
// same path: pending requests fail, then the loss is reported after exit.
void test("Abandoning the connection fails what is pending and reports the loss once", async (t) => {
  const { transport, losses } = await withFake(t, "echo");
  await transport.initialize(hello);
  transport.abandon("turn/start timed out");
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check(losses.map((error) => error.detail.split(" stderr=")[0]), ["abandoned: turn/start timed out"]);
});

// A request after the connection is lost fails at once with the loss, rather
// than going to a dead process and waiting out its timeout.
void test("A request after loss fails at once with the loss", async (t) => {
  const { transport } = await withFake(t, "echo");
  await transport.initialize(hello);
  transport.abandon("gone");
  await t.checkThrows(() => transport.request({ operation: "turn/start", params: {}, timeoutMs: 60_000 }), "AppServerExitError");
});
