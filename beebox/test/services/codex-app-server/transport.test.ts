// # The app-server transport: one loss path, bounded stderr, server requests
//
// The chat backend keeps one `codex app-server` per chat for hours
// (plan:codex-chat-app-server), so the transport must notice every way the
// connection can break, report it once after the process is gone, keep only a
// tail of stderr, and answer server requests the way its owner says. A fake
// app-server (`fake-app-server.ts` beside this file) plays each case.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually, str } from "@ianbicking/tap-check/check";
import { AppServerTransport, type AppServerExitError } from "../../../src/services/codex-app-server/transport.js";
import { fakeScriptEnv, installFakeCodexAppServer, type FakeAppServerMode, type FakeScript } from "./fake-app-server.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

async function withFake(t: Test, { mode, script, lateAnswerIsLoss }: { mode: FakeAppServerMode; script?: FakeScript; lateAnswerIsLoss?: boolean }) {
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
    env: { ...process.env, ...(script === undefined ? { FAKE_APP_SERVER_MODE: mode } : fakeScriptEnv(script)) },
    label: "test",
    onServerRequest: (request) => ({ result: { permissions: {}, scope: "turn", for: request.method } }),
    lateAnswerIsLoss,
  });
  transport.onExit((error) => { losses.push(error); });
  transport.onNotification((method, params) => { notifications.push({ method, params }); });
  t.teardown(() => { transport.close(); });
  return { transport, losses, notifications };
}

const hello = { name: "test", title: "Test", version: "1" };

void test("A request gets its own answer, matched by id", async (t) => {
  const { transport } = await withFake(t, { mode: "echo" });
  await transport.initialize(hello);
  t.check(await transport.request({ operation: "thread/start", params: {}, timeoutMs: 5_000 }), { echoed: "thread/start" });
});

// A line that is not JSON is loss, not a logged skip: an answer may have been
// in it. Loss is reported once, after the process has exited.
void test("A line that is not protocol ends the connection, reported once after exit", async (t) => {
  const { transport, losses } = await withFake(t, { mode: "garbage" });
  await transport.initialize(hello);
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check(losses.map((error) => ({ name: error.name, detail: error.detail })), [
    { name: "AppServerExitError", detail: str`invalid JSON from subprocess: ${any(String)}` },
  ]);
});

void test("An exit during a request fails the request and reports the loss", async (t) => {
  const { transport, losses } = await withFake(t, { mode: "exit-on-request" });
  await transport.initialize(hello);
  await t.checkThrows(() => transport.request({ operation: "turn/start", params: {}, timeoutMs: 5_000 }), "AppServerExitError");
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check(losses.map((error) => error.detail.split(" stderr=")[0]), ["code=3 signal=null"]);
});

// The stderr tail is bounded: the diagnostic keeps the last 16 KB, including
// the final words, not the whole stream.
void test("stderr is kept as a bounded tail that still ends with the last words", async (t) => {
  const { transport, losses } = await withFake(t, { mode: "stderr-flood" });
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  const stderr = losses[0]?.detail.split(" stderr=")[1] ?? "";
  // 40 KB plus "\nlast words\n" was written; the last 16,384 characters are
  // kept, and the diagnostic trims the final newline.
  t.check({ length: stderr.length, end: stderr.slice(-10) }, { length: 16_383, end: "last words" });
});

void test("A server request gets the owner's answer", async (t) => {
  const { transport, notifications } = await withFake(t, { mode: "server-request" });
  await transport.initialize(hello);
  for (let i = 0; i < 200 && notifications.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  t.check(notifications, [
    { method: "fake/answer", params: { id: 900, result: { permissions: {}, scope: "turn", for: "item/permissions/requestApproval" } } },
  ]);
});

// Abandoning (a `turn/start` that timed out may still be running) takes the
// same path: pending requests fail, then the loss is reported after exit.
void test("Abandoning the connection fails what is pending and reports the loss once", async (t) => {
  const { transport, losses } = await withFake(t, { mode: "echo" });
  await transport.initialize(hello);
  transport.abandon("turn/start timed out");
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check(losses.map((error) => error.detail.split(" stderr=")[0]), ["abandoned: turn/start timed out"]);
});

// A request after the connection is lost fails at once with the loss, rather
// than going to a dead process and waiting out its timeout.
void test("A request after loss fails at once with the loss", async (t) => {
  const { transport } = await withFake(t, { mode: "echo" });
  await transport.initialize(hello);
  transport.abandon("gone");
  await t.checkThrows(() => transport.request({ operation: "turn/start", params: {}, timeoutMs: 60_000 }), "AppServerExitError");
});

// Once loss is declared, nothing buffered behind the bad line is dispatched,
// even while the process has not exited yet (this one ignores SIGTERM).
void test("A frame in the same write after a bad line is not dispatched", async (t) => {
  const { transport, losses, notifications } = await withFake(t, { mode: "garbage-then-frame" });
  const declared: string[] = [];
  transport.onLoss((error) => { declared.push(error.detail.split(":")[0] ?? ""); });
  await transport.initialize(hello);
  await transport.exited;
  await new Promise((resolve) => setImmediate(resolve));
  t.check({ declared, notifications, losses: losses.map((error) => error.detail.split(":")[0]) }, {
    declared: ["invalid JSON from subprocess"],
    notifications: [],
    losses: ["invalid JSON from subprocess"],
  });
});

// A response carries exactly one of `result` and `error`, and answers a
// pending request; anything else is a broken connection. A present
// `result: null` is a result.
void test("A response with neither result nor error is loss", async (t) => {
  const { transport } = await withFake(t, { mode: "script", script: { probe: [{ answer: {} }] } });
  await transport.initialize(hello);
  await t.checkThrows(() => transport.request({ operation: "probe", params: {}, timeoutMs: 5_000 }), "AppServerExitError");
});

void test("A response to no pending request is loss", async (t) => {
  const { transport } = await withFake(t, { mode: "script", script: { probe: [{ answer: { id: 999, result: {} } }] } });
  await transport.initialize(hello);
  await t.checkThrows(() => transport.request({ operation: "probe", params: {}, timeoutMs: 5_000 }), "AppServerExitError");
});

void test("A result of null is a result", async (t) => {
  const { transport } = await withFake(t, { mode: "script", script: { probe: [{ answer: { result: null } }] } });
  await transport.initialize(hello);
  t.check(await transport.request({ operation: "probe", params: {}, timeoutMs: 5_000 }), null);
});

// `RequestId` may be a string; the answer echoes it unchanged.
void test("A server request with a string id is answered with that id", async (t) => {
  const { transport, notifications } = await withFake(t, { mode: "script", script: {
    probe: [{ result: {}, followUps: [{ method: "item/permissions/requestApproval", params: {}, id: "approval-1" }] }],
  } });
  await transport.initialize(hello);
  await transport.request({ operation: "probe", params: {}, timeoutMs: 5_000 });
  await eventually(() => notifications.length > 0, { label: "answer reported" });
  t.check(notifications, [
    { method: "fake/answer", params: { id: "approval-1", result: { permissions: {}, scope: "turn", for: "item/permissions/requestApproval" } } },
  ]);
});

// An answer to a request that already timed out: the chat transport treats it
// as loss like any uncorrelated response; the history client, whose reads may
// be slow, skips it and keeps the server.
void test("A late answer to a timed-out request is loss only where the owner asks for it", async (t) => {
  // The late answer is followed by a marker notification, so the test knows it arrived.
  const script: FakeScript = { probe: [{ delayMs: 300, result: { late: true }, followUps: [{ method: "fake/late-answer-sent", params: {} }] }, { result: { prompt: true } }] };
  const strict = await withFake(t, { mode: "script", script, lateAnswerIsLoss: true });
  const lenient = await withFake(t, { mode: "script", script });
  const outcome = async (fake: typeof strict): Promise<string> => {
    await fake.transport.initialize(hello);
    await t.checkThrows(() => fake.transport.request({ operation: "probe", params: {}, timeoutMs: 50 }), "AppServerRpcError");
    await eventually(() => fake.notifications.length > 0 || fake.losses.length > 0, { label: "late answer arrived" });
    try {
      return JSON.stringify(await fake.transport.request({ operation: "probe", params: {}, timeoutMs: 5_000 }));
    } catch (error) {
      return error instanceof Error ? error.name : String(error);
    }
  };
  t.check({ strict: await outcome(strict), lenient: await outcome(lenient) }, { strict: "AppServerExitError", lenient: '{"prompt":true}' });
});
