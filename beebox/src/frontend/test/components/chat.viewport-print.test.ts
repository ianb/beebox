// # The chat layout holds still while the page prints
//
// A paper layout is narrower than the chat's phone breakpoint. If the chat
// switched to its phone layout then, it would rewrite history and Chrome would
// close the print dialog. The viewport answer freezes from `beforeprint` (or
// the `print` media type) until both `afterprint` and the end of the print
// media type.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createChatViewportStore } from "../../src/components/chat/everywhere/use-mobile-card-navigation.js";

class FakeQuery {
  matches = false;
  readonly listeners = new Set<() => void>();
  addEventListener(_type: string, listener: () => void) { this.listeners.add(listener); }
  set(matches: boolean) {
    this.matches = matches;
    for (const listener of this.listeners) listener();
  }
}

function fakeWindow(narrowAtStart: boolean) {
  const narrow = new FakeQuery();
  narrow.matches = narrowAtStart;
  const print = new FakeQuery();
  const events = new Map<string, Set<() => void>>();
  const env = {
    matchMedia: (query: string) => (query === "print" ? print : narrow),
    addEventListener(type: string, listener: () => void) {
      if (!events.has(type)) events.set(type, new Set());
      events.get(type)?.add(listener);
    },
  };
  const fire = (type: string) => { for (const listener of events.get(type) ?? []) listener(); };
  return { env, narrow, print, fire };
}

// The order Chrome's Page.printToPDF produced on the chat page, recorded with
// listeners: beforeprint, narrow:true, print:true, afterprint, narrow:false,
// print:false.
function printRun(narrowAtStart: boolean) {
  const { env, narrow, print, fire } = fakeWindow(narrowAtStart);
  const store = createChatViewportStore(env);
  const seen = [store.snapshot()];
  store.subscribe(() => seen.push(store.snapshot()));
  fire("beforeprint");
  narrow.set(true);
  print.set(true);
  fire("afterprint");
  narrow.set(narrowAtStart);
  print.set(false);
  return seen;
}

test("A wide desktop window keeps the desktop layout through a print", async (t) => {
  t.check(printRun(false), [false, false, false, false, false, false, false]);
});

// A fallback only: it holds when the print media type matches before the
// width changes. Chrome changes the width first, and `beforeprint` covers it.
test("The print media type alone freezes the layout when no print events fire", async (t) => {
  const { env, narrow, print } = fakeWindow(false);
  const store = createChatViewportStore(env);
  const seen = [store.snapshot()];
  t.teardown(store.subscribe(() => seen.push(store.snapshot())));
  print.set(true);
  narrow.set(true);
  narrow.set(false);
  print.set(false);
  t.check(seen, [false, false, false, false, false]);
});

test("A narrow window keeps the phone layout through a print", async (t) => {
  t.check(printRun(true), [true, true, true, true, true, true, true]);
});

test("Outside printing, the layout follows the window width", async (t) => {
  const { env, narrow } = fakeWindow(false);
  const store = createChatViewportStore(env);
  const seen = [store.snapshot()];
  t.teardown(store.subscribe(() => seen.push(store.snapshot())));
  narrow.set(true);
  narrow.set(false);
  t.check(seen, [false, true, false]);
});

// Every chat component can unmount mid-print (the person navigates away in
// another tab); the print still has to end for the next chat page.
test("A print that ends with no subscribers still unfreezes the layout", async (t) => {
  const { env, narrow, fire } = fakeWindow(false);
  const store = createChatViewportStore(env);
  const seen: boolean[] = [];
  const unsubscribe = store.subscribe(() => seen.push(store.snapshot()));
  fire("beforeprint");
  unsubscribe();
  fire("afterprint");
  t.teardown(store.subscribe(() => seen.push(store.snapshot())));
  narrow.set(true);
  t.check(seen, [false, true]);
});

// The window can be resized while no chat component listens; the print
// freezes the width at the moment printing starts.
test("A print freezes the width the window had when printing started", async (t) => {
  const { env, narrow, fire } = fakeWindow(false);
  const store = createChatViewportStore(env);
  narrow.set(true);
  fire("beforeprint");
  t.check(store.snapshot(), true);
});
