// # A hidden tab does not wake a stopped dev worktree (`lib/trpc/wake-dev-box.ts`)
//
// tRPC reconnects its WebSocket on a timer, hidden tab or not, and asks for a
// wake before each try. From a hidden tab that request undid the dev router's
// idle stop within milliseconds.

import "../../helpers/dom-globals.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { wakeDevBox } from "../../../src/lib/trpc/wake-dev-box.js";

void test("a visible tab wakes the box; a hidden one sends nothing; a failed wake is ignored", async (t) => {
  const realFetch = globalThis.fetch;
  t.teardown(() => { globalThis.fetch = realFetch; });
  const sent: string[] = [];
  globalThis.fetch = async (url, init) => {
    sent.push(`${init?.method ?? "GET"} ${String(url)}`);
    throw new TypeError("Failed to fetch");
  };
  let visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  await wakeDevBox("/wt/box/api");
  t.check(sent, ["HEAD /wt/box/api/keepalive"]);
  visibility = "hidden";
  await wakeDevBox("/wt/box/api");
  t.check(sent, ["HEAD /wt/box/api/keepalive"]);
});
