// # Page work the readiness marker waits for
//
// A lazy view's chunk counts as pending until it settles. A chunk that fails
// must release its count too, or `<body data-bbx-loading>` stays "true" and
// every automated reader waits out its full timeout on that page.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { pendingPageWork, subscribePageWork, trackPageWork } from "../../src/lib/page-work.js";

void test("a load counts while pending, and a failed load is released", async (t) => {
  let notified = 0;
  const unsubscribe = subscribePageWork(() => {
    notified += 1;
  });
  let fail: (e: Error) => void = () => {};
  const failing = trackPageWork(new Promise<never>((_resolve, reject) => {
    fail = reject;
  }));
  const loaded = trackPageWork(Promise.resolve("chunk"));
  const during = pendingPageWork();
  await loaded;
  fail(new Error("chunk 404"));
  const failure = await failing.then(() => "resolved", (e: unknown) => (e instanceof Error ? e.message : "?"));
  unsubscribe();
  t.check([during, pendingPageWork(), failure, notified], [2, 0, "chunk 404", 4]);
});
