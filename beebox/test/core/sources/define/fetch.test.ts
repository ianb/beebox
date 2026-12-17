// # ctx.fetch: passing failures, broken bodies, and the retry budget
//
// `makeFetcher` (`src/core/sources/define/fetch.ts`) tries a failure that may
// pass again, within a time budget for the whole run. A body that breaks off
// is a failure the recipe can return, never an exception. See
// plan:source-runs-and-readers (Track E).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any } from "@ianbicking/tap-check/check";
import * as http from "node:http";
import { makeFetcher, networkTransport, type RetryPolicy, type Transport } from "../../../../src/core/sources/define/fetch.js";

const URL_A = "https://a.example/list";

/** A transport that answers with each status in turn (0: no answer), and counts the calls. */
function answers(statuses: number[]): { transport: Transport; calls: () => number } {
  let calls = 0;
  return {
    calls: () => calls,
    transport: () => {
      const status = statuses[calls] ?? statuses.at(-1) ?? 200;
      calls += 1;
      return status === 0 ? Promise.reject(new Error("socket hang up")) : Promise.resolve(new Response("body", { status }));
    },
  };
}

/** A policy whose waits take no time; the waits asked for are recorded. */
function instantRetry(budgetMs: number): RetryPolicy & { waits: number[] } {
  const waits: number[] = [];
  return { waits, delaysMs: [2000, 8000], budgetMs, sleep: (ms) => { waits.push(ms); return Promise.resolve(); } };
}

void test("a 503 and a dropped connection are tried again; the third answer is used", async (t) => {
  const site = answers([503, 0, 200]);
  const retry = instantRetry(120_000);
  const res = await makeFetcher({ transport: site.transport, http: {}, retry }).fetch(URL_A);
  // The shorter waits are the half second between requests to one host.
  t.check([res.ok, site.calls(), retry.waits.filter((ms) => ms >= 2000)], [true, 3, [2000, 8000]]);
});

void test("after the last attempt the failure is the site's", async (t) => {
  const site = answers([503]);
  const res = await makeFetcher({ transport: site.transport, http: {}, retry: instantRetry(120_000) }).fetch(URL_A);
  t.check([res, site.calls()], [{ ok: false, failure: { kind: "unreachable", detail: "HTTP 503 from a.example" } }, 3]);
});

void test("an answer that will not pass by itself, or that the recipe accepts, is not tried again", async (t) => {
  for (const status of [404, 403, 429]) {
    const site = answers([status]);
    await makeFetcher({ transport: site.transport, http: {}, retry: instantRetry(120_000) }).fetch(URL_A);
    t.check(site.calls(), 1);
  }
  const accepted = answers([503]);
  const res = await makeFetcher({ transport: accepted.transport, http: {}, retry: instantRetry(120_000) }).fetch(URL_A, { accept: [503] });
  t.check([res.ok, accepted.calls()], [true, 1]);
});

// A dead network must not cost each of a source's pages its own retries.
void test("the budget is shared by the whole run", async (t) => {
  const site = answers([0]);
  // Room for one 2 s and one 8 s wait, and then for nothing.
  const fetcher = makeFetcher({ transport: site.transport, http: {}, retry: instantRetry(11_000) });
  await fetcher.fetch(URL_A);
  t.check(site.calls(), 3);
  await fetcher.fetch("https://b.example/list");
  t.check(site.calls(), 4);
});

void test("a fixture run gives no policy and is never tried again", async (t) => {
  const site = answers([0]);
  await makeFetcher({ transport: site.transport, http: {} }).fetch(URL_A);
  t.check(site.calls(), 1);
});

void test("a body that breaks off is a failure, not an exception", async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "content-length": "1000" });
    res.write("partial", () => { res.destroy(); });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.teardown(() => { server.close(); });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const res = await makeFetcher({ transport: networkTransport, http: {} }).fetch(`http://127.0.0.1:${String(port)}/`);
  t.check(res, { ok: false, failure: { kind: "unreachable", detail: any(String).startsWith("127.0.0.1:") } });
});

void test("a body over the limit is a failure and is not held", async (t) => {
  let sent = 0;
  const chunk = new Uint8Array(8 * 1024 * 1024);
  const transport: Transport = () => Promise.resolve(new Response(new ReadableStream({ pull: (controller) => { sent += 1; controller.enqueue(chunk); } })));
  const res = await makeFetcher({ transport, http: {}, retry: instantRetry(120_000) }).fetch(URL_A);
  t.check(res, { ok: false, failure: { kind: "changed", detail: "a.example: the answer is over the 50 MB limit" } });
  // Seven chunks pass 50 MB; an eighth may already be queued.
  t.check(sent, any(Number).between(1, 8));
});
