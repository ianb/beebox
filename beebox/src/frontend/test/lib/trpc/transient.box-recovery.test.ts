// # A retry goes when the box is back, not when its backoff ends (`lib/trpc/transient.ts`)
//
// The retry schedule reaches 30 s steps so it can span a deploy. Before this
// link, a query that failed while the box restarted waited out its step after
// the box was serving again, and the landmark menu opened on that query showed
// "Loading…" for a minute or more. These examples run the real
// `httpBatchStreamLink` and `boxRetryLink` against a tRPC server behind a
// stand-in gateway. Every retry delay is ten minutes, past tap's timeout, so a
// query that answers at all was released early.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import http from "node:http";
import assert from "node:assert";
import { initTRPC } from "@trpc/server";
import { createHTTPHandler } from "@trpc/server/adapters/standalone";
import { createTRPCClient, httpBatchStreamLink } from "@trpc/client";
import { eventually } from "@ianbicking/tap-check/check";
import { BoxRecovery, boxRetryLink, fetchFromBox, onBoxAnswered, shouldRetryOperation } from "../../../src/lib/trpc/transient.js";

const NEVER_MS = 10 * 60_000;

const trpc = initTRPC.create();
const router = trpc.router({ ping: trpc.procedure.query(() => "pong") });

/** A box behind a gateway that answers 502 to everything while `down` is true. */
async function restartingBox() {
  const handler = createHTTPHandler({ router });
  const state = { down: true, refused: 0 };
  const server = http.createServer((req, res) => {
    if (state.down) {
      state.refused++;
      res.writeHead(502, { "content-type": "text/html" });
      res.end("<html>502 Bad Gateway</html>");
      return;
    }
    handler(req, res);
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  assert(address !== null && typeof address === "object");
  const url = `http://127.0.0.1:${address.port}`;
  const close = () => new Promise<void>((resolve) => { server.close(() => resolve()); });
  return { url, state, close };
}

function clientFor({ url, recovery, stepMs }: { url: string; recovery: BoxRecovery; stepMs: number }) {
  return createTRPCClient<typeof router>({
    links: [
      boxRetryLink({
        retry: ({ op, attempts, error }) =>
          shouldRetryOperation({ type: op.type, attempts, error, idempotent: false }),
        retryDelayMs: () => stepMs,
        recovery,
      }),
      httpBatchStreamLink({ url, fetch: fetchFromBox }),
    ],
  });
}

// ## The probe finds the box back
//
// The query fails while the box is down and waits. The probe runs only while it
// waits; once the box is up, the probe's answer (any non-gateway status counts,
// here tRPC's 404 for an unknown path) sends the query at once, and the probe stops.
void test("The probe finds the box back, and the waiting query goes at once.", async (t) => {
  const box = await restartingBox();
  t.teardown(box.close);
  const recovery = new BoxRecovery({
    probeEveryMs: 20,
    probe: async () => {
      try {
        await fetchFromBox(`${box.url}/keepalive`, { method: "HEAD" });
        return true;
      } catch (_error) {
        return false;
      }
    },
  });
  t.check({ waiting: recovery.waiting, probing: recovery.probing }, { waiting: 0, probing: false });

  const answer = clientFor({ url: box.url, recovery, stepMs: NEVER_MS }).ping.query();
  // The first attempt plus at least one failed probe.
  await eventually(() => box.state.refused >= 2, { label: "probed while down" });
  t.check({ waiting: recovery.waiting, probing: recovery.probing }, { waiting: 1, probing: true });

  box.state.down = false;
  t.check(await answer, "pong");
  t.check({ waiting: recovery.waiting, probing: recovery.probing }, { waiting: 0, probing: false });
});

// ## Any answer from the box ends the wait
//
// The probe here never succeeds. Another request reaching the box (in the app,
// a heartbeat or any other query) releases the waiting one through
// `onBoxAnswered`, the hook `client.ts` wires to its recovery.
void test("Any other request the box answers releases the waiting query.", async (t) => {
  const box = await restartingBox();
  t.teardown(box.close);
  const recovery = new BoxRecovery({ probeEveryMs: NEVER_MS, probe: () => Promise.resolve(false) });
  t.teardown(onBoxAnswered(() => { recovery.release(); }));

  const answer = clientFor({ url: box.url, recovery, stepMs: NEVER_MS }).ping.query();
  await eventually(() => recovery.waiting === 1, { label: "query waiting" });

  box.state.down = false;
  t.check((await fetchFromBox(`${box.url}/elsewhere`)).status, 404);
  t.check(await answer, "pong");
});

// ## A box that answers the probe but not this request
//
// The probe can succeed while this request still gets a gateway status (a
// route that 502s on its own). Each early release used to spend one of the
// op's retries, so the budget ran out in seconds instead of the schedule's
// ~211 s. Now an early try that fails waits out the rest of its step on a
// plain timer: no waiter is left for the next probe to release.
void test("An early try that fails waits out its step; the probe cannot spend the retries.", async (t) => {
  const box = await restartingBox();
  t.teardown(box.close);
  const recovery = new BoxRecovery({ probeEveryMs: 10, probe: () => Promise.resolve(true) });
  const answer = clientFor({ url: box.url, recovery, stepMs: 300 }).ping.query();

  // The first attempt, then the one early try the probe sent.
  await eventually(() => box.state.refused === 2 && recovery.waiting === 0, { label: "early try failed" });
  t.check({ refused: box.state.refused, waiting: recovery.waiting, probing: recovery.probing }, {
    refused: 2,
    waiting: 0,
    probing: false,
  });

  // The step's own timer sends the next scheduled attempt.
  box.state.down = false;
  t.check(await answer, "pong");
  t.check(box.state.refused, 2);
});

// ## A cancelled wait is gone
//
// React Query cancels a query it no longer needs. Its wait must not fire on a
// later release, and with no waiter left the probe stops.
void test("A cancelled wait never fires, and the probe stops with it.", async (t) => {
  const recovery = new BoxRecovery({ probeEveryMs: NEVER_MS, probe: () => Promise.resolve(false) });
  let went = 0;
  const cancel = recovery.wait({ delayMs: NEVER_MS, releasable: true }, () => { went++; });
  t.check({ waiting: recovery.waiting, probing: recovery.probing }, { waiting: 1, probing: true });

  cancel();
  recovery.release();
  t.check({ went, waiting: recovery.waiting, probing: recovery.probing }, { went: 0, waiting: 0, probing: false });
});

// ## A release sends each waiter once
//
// Several queries waiting during one outage all go on the box's first answer,
// and a timer that would have fired later does not send any of them again.
void test("A release sends every waiter, each once.", async (t) => {
  const recovery = new BoxRecovery({ probeEveryMs: NEVER_MS, probe: () => Promise.resolve(false) });
  const went: string[] = [];
  recovery.wait({ delayMs: NEVER_MS, releasable: true }, () => { went.push("menu"); });
  recovery.wait({ delayMs: NEVER_MS, releasable: true }, () => { went.push("badge"); });
  recovery.release();
  recovery.release();

  t.check({ went, waiting: recovery.waiting, probing: recovery.probing }, {
    went: ["menu", "badge"],
    waiting: 0,
    probing: false,
  });
});

// ## Without an answer, the scheduled delay still ends the wait
void test("Without an answer, the scheduled delay still ends the wait.", async (t) => {
  const recovery = new BoxRecovery({ probeEveryMs: NEVER_MS, probe: () => Promise.resolve(false) });
  let went = 0;
  recovery.wait({ delayMs: 10, releasable: true }, () => { went++; });
  await eventually(() => went === 1, { label: "delay ended" });

  t.check({ went, waiting: recovery.waiting, probing: recovery.probing }, { went: 1, waiting: 0, probing: false });
});
