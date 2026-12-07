// # The `bbx chat open` round trip
//
// The server half of `bbx chat open`: a loopback long-poll that parks until the
// visible tab holding a chat session opens the card and says where it landed. A
// sibling of `ui-routes.test.ts` — the same pending-request registry and 2 s ack
// window — with two checks of its own before anything is broadcast: the card
// must exist, and a `?viewState=` must be valid view state.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { getOrCreateAgentToken } from "../../../../src/core/agent/token.js";
import { makeTestServer, type TestServer } from "../../../helpers/test-route-server.js";
import type { EventMap } from "../../../../src/core/event-bus/schemas.js";

const CARD = "/_content/lessons/Electron_Shells.doc.card";

function agentAuth(ctx: TestServer) {
  return { authorization: `Bearer ${getOrCreateAgentToken(ctx.boxRoot)}` };
}

async function serverWithCard(t: Test): Promise<TestServer> {
  const ctx = await makeTestServer();
  t.teardown(async () => {
    try {
      await ctx.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  await mkdir(join(ctx.boxRoot, "_content/lessons"), { recursive: true });
  await writeFile(join(ctx.boxRoot, CARD.slice(1)), "---\ntitle: Electron shells\n---\n\n## Exercise\n\nCount the shells.\n");
  await writeFile(join(ctx.boxRoot, "_content/lessons/notes.md"), "# Notes\n");
  return ctx;
}

// The browser learns the request from the transient bus event. Subscribe before the long-poll starts.
function captureRequest(ctx: TestServer) {
  return new Promise<EventMap["open-card-request"]>((resolve) => {
    ctx.eventBus.subscribe({
      listener: (e) => {
        if (e.event === "open-card-request") resolve(e.data);
      },
    });
  });
}

function openRequest(ctx: TestServer, payload: Record<string, unknown>) {
  return ctx.request({ method: "POST", url: "/api/chat/open/request", payload, headers: agentAuth(ctx) });
}

// ## A plain user session cannot open cards on someone's screen
void test("the request route needs the agent bearer", async (t) => {
  const ctx = await serverWithCard(t);
  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/open/request",
    payload: { session: "s1", target: CARD, why: "the exercise" },
  });
  t.check(res, { statusCode: 403, body: { error: "forbidden", message: "Card opens are agent-initiated (loopback bearer required)" } });
});

// ## Refusals before anything reaches a screen
//
// A blank reason, a missing card, a file that is not a card, and a viewState
// the client would silently drop are all refused with a message the agent can act on.
void test("refusals name what is wrong", async (t) => {
  const ctx = await serverWithCard(t);
  const blank = await openRequest(ctx, { session: "s1", target: CARD, why: "  \n " });
  const missing = await openRequest(ctx, { session: "s1", target: "/_content/lessons/Gone.doc.card", why: "x" });
  const notCard = await openRequest(ctx, { session: "s1", target: "/_content/lessons/notes.md", why: "x" });
  const badState = await openRequest(ctx, { session: "s1", target: `${CARD}?viewState=%7Bnope`, why: "x" });
  // The browser applies the last of repeated values, so the last is the one checked.
  const repeated = await openRequest(ctx, { session: "s1", target: `${CARD}?viewState=%7B%22step%22%3A2%7D&viewState=oops`, why: "x" });
  t.check({ blank, missing, notCard, badState, repeated }, {
    blank: { statusCode: 400, body: { error: "bad-why", message: "--why must be a reason of 1-200 characters, shown to the person under the card" } },
    missing: { statusCode: 422, body: { error: "not-found", message: "no card at /_content/lessons/Gone.doc.card" } },
    notCard: { statusCode: 422, body: { error: "not-a-card", message: "/_content/lessons/notes.md is not a card" } },
    badState: { statusCode: 422, body: { error: "bad-view-state", message: "viewState is not a JSON object of view state: {nope" } },
    repeated: { statusCode: 422, body: { error: "bad-view-state", message: "viewState is not a JSON object of view state: oops" } },
  });
});

// ## Nobody looking: 504 no-client
void test("no visible tab acks within the window", async (t) => {
  const ctx = await serverWithCard(t);
  const res = await openRequest(ctx, { session: "s1", target: CARD, why: "the exercise", timeoutMs: 3000 });
  t.check(res, { statusCode: 504, body: { error: "no-client" } });
});

// ## A late ack is refused, so the tab does not open
//
// A tab that receives the request after the server has already answered
// `no-client` gets a 404 for its ack. The client opens only on a 200 ack, so the
// agent's "not on screen" stays true.
void test("an ack after no-client is refused", async (t) => {
  const ctx = await serverWithCard(t);
  const got = captureRequest(ctx);
  const res = await openRequest(ctx, { session: "s1", target: CARD, why: "the exercise", timeoutMs: 3000 });
  const { requestId } = await got;
  const lateAck = await ctx.request({ method: "POST", url: `/api/chat/open/${requestId}`, payload: { ack: true } });
  t.check({ res, lateAck }, {
    res: { statusCode: 504, body: { error: "no-client" } },
    lateAck: { statusCode: 404, body: { error: "unknown-request" } },
  });
});

// ## The full loop
//
// The broadcast carries the canonical path with the agent's query and fragment
// kept. The tab acks, opens, and answers where the card landed.
void test("a visible tab opens the card and says where", async (t) => {
  const ctx = await serverWithCard(t);
  const got = captureRequest(ctx);
  const longPoll = openRequest(ctx, {
    session: "s1",
    target: "_content/lessons/Electron_Shells.doc.card?viewState=%7B%22step%22%3A2%7D#exercise",
    why: "the exercise\nwe're about to do",
    timeoutMs: 8000,
  });
  const event = await got;
  const ack = await ctx.request({ method: "POST", url: `/api/chat/open/${event.requestId}`, payload: { ack: true } });
  const answer = await ctx.request({
    method: "POST",
    url: `/api/chat/open/${event.requestId}`,
    payload: { shown: true, placement: "beside-chat", channel: "web-desktop" },
  });
  // A second visible tab on the same session answers after the first won.
  const second = await ctx.request({
    method: "POST",
    url: `/api/chat/open/${event.requestId}`,
    payload: { shown: true, placement: "foreground", channel: "ios-native" },
  });
  const res = await longPoll;
  t.check({ event: { target: event.target, session: event.session }, ack, answer, second, res }, {
    event: {
      target: "/_content/lessons/Electron_Shells.doc.card?viewState=%7B%22step%22%3A2%7D#exercise",
      session: "s1",
    },
    ack: { statusCode: 200, body: { ok: true } },
    answer: { statusCode: 200, body: { ok: true } },
    second: { statusCode: 404, body: { error: "unknown-request" } },
    res: {
      statusCode: 200,
      // The reason comes back one line, for the chat to show with the open.
      body: { shown: "/_content/lessons/Electron_Shells.doc.card?viewState=%7B%22step%22%3A2%7D#exercise", placement: "beside-chat", channel: "web-desktop", why: "the exercise we're about to do" },
    },
  });
});

// ## Seen but not confirmed: 504 timeout
void test("an ack without an answer times out", async (t) => {
  const ctx = await serverWithCard(t);
  const got = captureRequest(ctx);
  const longPoll = openRequest(ctx, { session: "s1", target: CARD, why: "the exercise", timeoutMs: 3000 });
  const { requestId } = await got;
  await ctx.request({ method: "POST", url: `/api/chat/open/${requestId}`, payload: { ack: true } });
  t.check(await longPoll, { statusCode: 504, body: { error: "timeout" } });
});

// ## A tab that could not open says why
void test("failed carries the reason", async (t) => {
  const ctx = await serverWithCard(t);
  const got = captureRequest(ctx);
  const longPoll = openRequest(ctx, { session: "s1", target: CARD, why: "the exercise", timeoutMs: 8000 });
  const { requestId } = await got;
  await ctx.request({ method: "POST", url: `/api/chat/open/${requestId}`, payload: { failed: "workspace not ready" } });
  t.check(await longPoll, { statusCode: 502, body: { error: "failed", reason: "workspace not ready" } });
});
