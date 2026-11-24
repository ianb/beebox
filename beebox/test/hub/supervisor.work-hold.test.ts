// # The hub asks a box before an idle stop, and relays the answer
//
// A lazy hub stops a box child after `idleMs` without a request. A chat turn
// with its tab closed, or a background task after the turn, sends none, so the
// hub first asks the child whether agent work is running
// (`src/hub/supervisor/work-hold-probe.ts`). The same answers, merged, are what
// the dev router reads from the hub's `/healthz/work`.

import { test } from "tap";
import http from "node:http";
import "@ianbicking/tap-check/tap";
import { Supervisor } from "../../src/hub/supervisor/core.js";
import { probeChildWorkHold, relayWorkHold, type ChildWorkAnswer } from "../../src/hub/supervisor/work-hold-probe.js";
import { makeFakeChild } from "./support/fake-child.js";
import { makeTmpBox } from "../helpers/test-helpers.js";
import { consoleLines } from "../helpers/console-lines.js";

const held = (...reasons: string[]): ChildWorkAnswer => ({ kind: "answer", hold: { held: true, reasons, unanswered: [] } });
const idle: ChildWorkAnswer = { kind: "answer", hold: { held: false, reasons: [], unanswered: [] } };
const never = new Promise<ChildWorkAnswer>(() => { /* a child that never answers */ });

// One busy child decides at once: a sibling that never answers cannot hold
// the relay past the router's budget.
void test("the relay answers held as soon as one child is held", async (t) => {
  t.check(await relayWorkHold([
    { slug: "stuck", answer: never },
    { slug: "test1", answer: Promise.resolve(held("background-task")) },
  ]), { held: true, reasons: ["test1: background-task"], unanswered: [] });
});

// With nothing held, every child is waited for, and those that gave no answer
// are named so the router's stop log can say which.
void test("the relay merges quiet answers and names the unanswered", async (t) => {
  t.check(await relayWorkHold([
    { slug: "old", answer: Promise.resolve({ kind: "none", why: "HTTP 404" }) },
    { slug: "test1", answer: Promise.resolve(idle) },
  ]), { held: false, reasons: [], unanswered: ["old"] });
  t.check(await relayWorkHold([]), { held: false, reasons: [], unanswered: [] });
});

// The probe over real HTTP. A child answers with the hub secret; an engine
// without the route answers 404; a child that sends half a reply and stops,
// or never finishes it, is cut off by the deadline instead of hanging.
void test("the child probe over HTTP", async (t) => {
  const server = http.createServer((request, response) => {
    if (request.headers["x-bbx-hub-secret"] !== "hub-secret") { response.writeHead(401).end(); return; }
    if (request.url !== "/healthz/work") { response.writeHead(404).end(); return; }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ held: true, reasons: ["chat-turn"], unanswered: [] }));
  });
  const trickle = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.write("{\"held\":");
  });
  const cut = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json", "content-length": "100" });
    response.write("{\"held\":");
    setImmediate(() => { response.socket?.destroy(); });
  });
  for (const s of [server, trickle, cut]) await new Promise<void>((resolve) => { s.listen(0, "127.0.0.1", resolve); });
  t.teardown(() => {
    for (const s of [server, trickle, cut]) { s.closeAllConnections(); s.close(); }
  });
  const at = (s: http.Server) => {
    const address = s.address();
    if (address === null || typeof address === "string") throw new Error("test server has no TCP address");
    return { slug: "b", origin: `http://127.0.0.1:${String(address.port)}` };
  };
  t.check(await probeChildWorkHold(at(server), "hub-secret"), held("chat-turn"));
  t.check(await probeChildWorkHold(at(server), "wrong"), { kind: "none", why: "HTTP 401" });
  t.check(await probeChildWorkHold(at(cut), "hub-secret"), { kind: "none", why: "box/b closed its reply before the end" });
  t.check(await probeChildWorkHold(at(trickle), "hub-secret"), { kind: "none", why: "box/b did not answer within 2000 ms" });
});

function makeLazySupervisor({ boxRoot, configPath, probe }: { boxRoot: string; configPath: string; probe: () => Promise<ChildWorkAnswer> }) {
  let pid = 960000;
  return new Supervisor({
    config: { port: undefined, host: undefined, boxes: { a: { path: boxRoot } }, configPath, lazy: true, idleMs: 100000, keepRecent: 0 },
    hubSecret: "test-hub-secret",
    spawnChild: () => makeFakeChild(pid++),
    checkReady: () => Promise.resolve(),
    probeWorkHold: probe,
  });
}

// Work keeps the box; no work, or no answer, stops it as before. A request
// that arrives while the hub waits for the answer re-arms the timer, and the
// stale verdict is dropped instead of stopping the box under the new request.
void test("evaluateIdle asks the child before it stops a box", async (t) => {
  const box = await makeTmpBox({ git: true });
  const logs = consoleLines(t, "log");
  let answer: () => Promise<ChildWorkAnswer> = () => Promise.resolve(held("background-task"));
  const supervisor = makeLazySupervisor({ boxRoot: box.root, configPath: box.path("hub.json"), probe: () => answer() });
  t.teardown(async () => {
    await supervisor.stopAll();
    await box.cleanup();
  });
  await supervisor.startAll();
  await supervisor.ensureRunning("a");

  t.check(await supervisor.evaluateIdle("a"), "kept-work");
  t.check(logs(), ["[hub] keeping box \"a\" alive: agent work running (background-task)"]);

  let release: (value: ChildWorkAnswer) => void = () => { /* replaced below */ };
  answer = () => new Promise((resolve) => { release = resolve; });
  const pending = supervisor.evaluateIdle("a");
  await new Promise((resolve) => setImmediate(resolve));
  await supervisor.ensureRunning("a");
  release(idle);
  t.check({ result: await pending, status: supervisor.getStatuses()[0]?.status }, { result: "superseded", status: "running" });

  answer = () => Promise.resolve({ kind: "none", why: "HTTP 404" });
  t.check(await supervisor.evaluateIdle("a"), "stopped");
  t.check(logs(), ["[hub] box \"a\" gave no work answer (HTTP 404); stopping as idle"]);
});
