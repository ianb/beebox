// # A view runs a trick only from a press
//
// The server's checks are in `test/webapp/routes/view-trick/`. This is the
// page's side: no request without a press, a card and HTTPS, and no token sent.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { createPressTracker, makeRunTrick } from "../../src/lib/view-run-trick.js";

interface Page { pressed: boolean; secure: boolean; answer: Response }

/** Stand in for the browser's globals, and record each request. */
function onPage(t: Test, page: Page): unknown[] {
  const sent: unknown[] = [];
  t.intercept(globalThis, "window", { value: { isSecureContext: page.secure }, configurable: true });
  t.intercept(globalThis, "navigator", { value: { userActivation: { isActive: page.pressed } }, configurable: true });
  t.intercept(globalThis, "fetch", { value: async (url: string, init: RequestInit) => { sent.push([url, init.headers, init.body]); return page.answer; }, configurable: true });
  return sent;
}

let presses = createPressTracker();
const pressOn = (view: string, { card, ago }: { card: string; ago?: number }) => { presses.note({ view, card, at: performance.now() - (ago ?? 0) }); };
const run = (card: string | undefined) => makeRunTrick({ apiBase: "/b/api", view: "board", card, presses })("mark-read", { id: 7 }).then((value) => ({ value }), (e: Error) => e.message);
const CARD = "_content/Porch.memo.card";
pressOn("board", { card: CARD });

void test("a press sends the view, the card and the input, and gives the trick's answer", async (t) => {
  const sent = onPage(t, { pressed: true, secure: true, answer: Response.json({ value: { marked: 7 } }) });
  t.check(await run(CARD), { value: { marked: 7 } });
  t.check(sent, [["/b/api/view-trick", { "Content-Type": "application/json" }, `{"trick":"mark-read","view":"board","card":"${CARD}","input":{"id":7}}`]]);
});

void test("nothing is sent without a press, a card, or HTTPS", async (t) => {
  const answer = Response.json({ value: 1 });
  const noPress = onPage(t, { pressed: false, secure: true, answer });
  t.check(await run(CARD), "A script runs only from a press on a button.");
  t.check(noPress, []);
  // The click that opened this card was somewhere else, though the page still counts it:
  const opened = onPage(t, { pressed: true, secure: true, answer });
  presses = createPressTracker();
  t.check(await run(CARD), "A script runs only from a press on a button.");
  pressOn("list", { card: CARD });
  t.check(await run(CARD), "A script runs only from a press on a button.");
  pressOn("board", { card: "_content/Other.memo.card" });
  t.check(await run(CARD), "A script runs only from a press on a button.");
  pressOn("board", { card: CARD, ago: 6000 });
  t.check(await run(CARD), "A script runs only from a press on a button.");
  t.check(opened, []);
  pressOn("board", { card: CARD });
  const pressed = onPage(t, { pressed: true, secure: true, answer });
  t.check(await run(undefined), "This works only when the view shows a card.");
  t.check(pressed, []);
  const plainHttp = onPage(t, { pressed: true, secure: false, answer });
  t.check(await run(CARD), "This button needs a secure (HTTPS) connection to the box.");
  t.check(plainHttp, []);
});

void test("a refusal reaches the view in words", async (t) => {
  onPage(t, { pressed: true, secure: true, answer: Response.json({ error: "That item is gone." }, { status: 422 }) });
  t.check(await run(CARD), "That item is gone.");
  onPage(t, { pressed: true, secure: true, answer: new Response("bad gateway", { status: 502 }) });
  t.check(await run(CARD), "The box did not answer (HTTP 502).");
});
