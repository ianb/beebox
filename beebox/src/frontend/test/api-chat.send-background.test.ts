// # A send whose request dies in the background retries once the page is back
//
// A phone suspends a hidden page and drops its connections. The send's one
// network retry used to fire on a 2 s timer, which could run while the page
// was still hidden, fail the same way, and leave the send reading as failed
// (2026-12-09). The retry now waits until the page is shown and online, both
// before and after its pause.

// First, and bare: the send path reads the window (API base, chat channel).
import "./helpers/dom-globals.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { startChatTurn } from "../src/api-chat.js";

function setVisibility(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

void test("A retry waits for the page to be shown, even when it hides again during the pause", async (t) => {
  const realFetch = globalThis.fetch;
  const posts: string[] = [];
  globalThis.fetch = async () => {
    posts.push(document.visibilityState);
    if (posts.length === 1) throw new TypeError("Load failed");
    return new Response(JSON.stringify({ turnId: "turn-1" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  t.teardown(() => {
    globalThis.fetch = realFetch;
    setVisibility("visible");
  });

  // The person sends, then switches away before the answer comes back; the
  // request dies while the page is hidden.
  setVisibility("hidden");
  const sending = startChatTurn({ session: "00000000-0000-4000-8000-000000000001", message: "hi", messageId: "m-bg" });
  await eventually(() => posts.length === 1);

  // Shown again: the 2 s pause starts. Hidden again before it ends: no POST.
  setVisibility("visible");
  setVisibility("hidden");
  await new Promise((resolve) => setTimeout(resolve, 2_300));
  t.check(posts, ["hidden"]);

  // Shown for good: the one retry goes out, with the same message id.
  setVisibility("visible");
  const turn = await sending;
  t.check({ posts, turnId: turn.turnId }, { posts: ["hidden", "visible"], turnId: "turn-1" });
});
