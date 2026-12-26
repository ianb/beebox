// # Relay credentials are renewed before a long call opens another connection
//
// TURN credentials last three hours, and the page fetched them once, at join.
// A connection opened later (a reconnect rejoins the call) used the expired
// ones and failed (issue 2026-11-13-relayed-call-fails-after-turn-credentials-expire).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { IceServers, type IceServerReply } from "../../../src/lib/call/ice-servers.js";
import { consoleLines } from "../../../../../test/helpers/console-lines.js";

const HOUR = 60 * 60_000;
const relay = (n: number): IceServerReply => ({ iceServers: [{ urls: "turn:relay", username: `u${String(n)}` }], relay: true, serverNowMs: 0, ttlMs: 3 * HOUR });

/** A joined call at time 0. `log` records each frame handled with the username in use, and each refresh. */
async function joined(replies: (IceServerReply | Error)[]) {
  let now = 0;
  const log: string[] = [];
  const user = () => String(ice.servers[0]?.username);
  const ice = new IceServers({
    fetch: async () => {
      const next = replies.shift();
      if (next === undefined) throw new Error("unexpected fetch");
      if (next instanceof Error) throw next;
      return next;
    },
    nowMs: () => now,
    onRefreshed: () => { log.push(`refreshed ${user()}`); },
  });
  await ice.load();
  return {
    log,
    at: (ms: number) => { now = ms; },
    frame: (name: string) => ice.whenFresh(() => { log.push(`${name} ${user()}`); }),
  };
}

void test("a frame waits for new credentials near expiry, and frames keep their order", async (t) => {
  const call = await joined([relay(1), relay(2)]);
  call.at(2 * HOUR);
  call.frame("early");
  t.check(call.log, ["early u1"]);
  call.at(3 * HOUR - 60_000);
  call.frame("joined");
  call.frame("state");
  t.check(call.log, ["early u1"]);
  await eventually(() => call.log.length >= 4, { label: "both frames handled" });
  call.frame("signal");
  t.check(call.log, ["early u1", "refreshed u2", "joined u2", "state u2", "signal u2"]);
});

void test("a failed renewal still handles the frame, and is tried again a minute later", async (t) => {
  const warnings = consoleLines(t, "warn");
  const call = await joined([relay(1), new Error("offline"), relay(2)]);
  call.at(4 * HOUR);
  call.frame("joined");
  await eventually(() => call.log.length > 0, { label: "handled with the old list" });
  call.frame("state");
  call.at(4 * HOUR + 60_000);
  call.frame("signal");
  await eventually(() => call.log.length >= 4, { label: "renewed" });
  t.check(call.log, ["joined u1", "state u1", "refreshed u2", "signal u2"]);
  t.check(warnings(), ["[call] relay credentials not refreshed: offline"]);
});

void test("with no relay there is nothing to renew", async (t) => {
  const call = await joined([{ iceServers: [{ urls: "stun:x" }], relay: false, serverNowMs: 0, ttlMs: null }]);
  call.at(24 * HOUR);
  call.frame("state");
  t.check(call.log, ["state undefined"]);
});
