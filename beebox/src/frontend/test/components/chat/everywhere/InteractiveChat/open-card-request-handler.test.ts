// # A tab answering `bbx chat open`
//
// The browser half of `plan:agent-open-card`. A tab acts only when it holds the
// request's session and the page is visible. It opens only after the server
// accepted its ack, so a request already settled as `no-client` never changes
// the screen. It answers where the card landed, or why it could not open.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import type { ViewTarget } from "../../../../../src/lib/view-url.js";
import type { OpenCardAnswer } from "@shared/open-card-request";
import {
  fulfillOpenCardRequest,
  type OpenCardDeps,
  type OpenCardRequest,
  type OpenPostOutcome,
} from "../../../../../src/components/chat/everywhere/InteractiveChat/open-card-request-handler.js";

const NOW = Date.parse("2026-12-06T15:00:00Z");

const request: OpenCardRequest = {
  requestId: "00000000-0000-0000-0000-000000000001",
  session: "s1",
  target: "/_content/lessons/Electron_Shells.doc.card?viewState=%7B%22step%22%3A2%7D#exercise-2",
  why: "the exercise we're about to do",
  expiresAt: "2026-12-06T15:00:15Z",
};

interface Run {
  posts: OpenCardAnswer[];
  opened: { target: ViewTarget; why: string }[];
}

/** Run one request against a fake tab; `visibleAfterAck` models the page being hidden during the ack. */
async function run(opts: { session?: string | null; visible?: boolean; visibleAfterAck?: boolean; switchedAfterAck?: boolean; ack?: OpenPostOutcome; openThrows?: boolean }): Promise<Run> {
  const result: Run = { posts: [], opened: [] };
  let acked = false;
  const deps: OpenCardDeps = {
    viewSession: opts.session === undefined ? "s1" : opts.session,
    visible: () => (acked ? opts.visibleAfterAck ?? opts.visible ?? true : opts.visible ?? true),
    nowMs: () => NOW,
    channel: () => "web-desktop",
    workspaceIdentity: () => (acked && opts.switchedAfterAck === true ? "chat-b" : "chat-a"),
    open: (target, why) => {
      if (opts.openThrows === true) throw new Error("workspace not ready");
      result.opened.push({ target, why });
      return "beside-chat";
    },
    post: async (_id, body) => {
      result.posts.push(body);
      if ("ack" in body) {
        acked = true;
        return opts.ack ?? "delivered";
      }
      return "delivered";
    },
  };
  await fulfillOpenCardRequest(request, deps);
  return result;
}

// ## The ordinary open
//
// The target's query and fragment become the view state and the place to
// scroll to, as for a chat link (`resolveContentTarget`).
void test("a visible tab on the session acks, opens, and says where", async (t) => {
  t.check(await run({}), {
    posts: [{ ack: true }, { shown: true, placement: "beside-chat", channel: "web-desktop" }],
    opened: [{
      target: { path: "_content/lessons/Electron_Shells.doc.card", viewer: null, params: {}, viewState: { step: 2 }, fragment: "exercise-2" },
      why: "the exercise we're about to do",
    }],
  });
});

// ## Tabs that stay out of it
//
// Another conversation's tab, and a background browser tab, say nothing: the
// agent hears `no-client` unless a screen the person can see takes it.
void test("other sessions and hidden pages do not act", async (t) => {
  t.check({ other: await run({ session: "s2" }), hidden: await run({ visible: false }), noSession: await run({ session: null }) }, {
    other: { posts: [], opened: [] },
    hidden: { posts: [], opened: [] },
    noSession: { posts: [], opened: [] },
  });
});

// ## A refused ack means do nothing
//
// A 404 ack means the server already answered (`no-client`, timeout, or another
// tab won); opening then would contradict what the agent was told.
void test("an ack the server refused stops the open", async (t) => {
  t.check({ settled: await run({ ack: "settled-elsewhere" }), rejected: await run({ ack: "rejected" }) }, {
    settled: { posts: [{ ack: true }], opened: [] },
    rejected: { posts: [{ ack: true }], opened: [] },
  });
});

// ## After the ack, every way out answers
//
// Once acked, silence would read as `timeout`; a reason is better.
//
// A switch to another conversation during the ack must not put the card there.
void test("hidden or switched during the ack, or a throwing open, is reported as failed", async (t) => {
  t.check({ hiddenAfterAck: await run({ visibleAfterAck: false }), switched: await run({ switchedAfterAck: true }), throws: await run({ openThrows: true }) }, {
    hiddenAfterAck: { posts: [{ ack: true }, { failed: "the page was hidden before the card could open" }], opened: [] },
    switched: { posts: [{ ack: true }, { failed: "the person switched to another conversation before the card could open" }], opened: [] },
    throws: { posts: [{ ack: true }, { failed: "workspace not ready" }], opened: [] },
  });
});
