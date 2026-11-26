// # The chat layout holds still while the page prints
//
// A paper layout is narrower than the chat's phone breakpoint. If the chat
// switched to its phone layout then, it would rewrite history and Chrome would
// close the print dialog. The viewport answer freezes from `beforeprint` (or
// the `print` media type) until `afterprint`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createChatViewportStore } from "../../src/components/chat/everywhere/use-mobile-card-navigation.js";

class FakeQuery {
  matches = false;
  readonly listeners = new Set<() => void>();
  addEventListener(_type: string, listener: () => void) { this.listeners.add(listener); }
  removeEventListener(_type: string, listener: () => void) { this.listeners.delete(listener); }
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
    removeEventListener(type: string, listener: () => void) { events.get(type)?.delete(listener); },
  };
  const fire = (type: string) => { for (const listener of events.get(type) ?? []) listener(); };
  return { env, narrow, print, fire, events };
}

/** Run a print with the given event order; record every answer a subscriber would read. */
function printRun(narrowAtStart: boolean, order: "events-first" | "media-only") {
  const { env, narrow, print, fire, events } = fakeWindow(narrowAtStart);
  const store = createChatViewportStore(env);
  const seen = [store.snapshot()];
  const unsubscribe = store.subscribe(() => seen.push(store.snapshot()));
  if (order === "events-first") fire("beforeprint");
  print.set(true);
  narrow.set(true); // The paper is narrow.
  narrow.set(false); // Still printing; preview pages resized.
  narrow.set(true);
  print.set(false);
  narrow.set(narrowAtStart); // Back to the screen.
  if (order === "events-first") fire("afterprint");
  const during = seen.slice(1, -2);
  const after = store.snapshot();
  unsubscribe();
  const listenersLeft = narrow.listeners.size + print.listeners.size + [...events.values()].reduce((n, set) => n + set.size, 0);
  return { start: seen[0], during: [...new Set(during)], after, listenersLeft };
}

test("A wide desktop window keeps the desktop layout while it prints", async (t) => {
  t.check(printRun(false, "events-first"), { start: false, during: [false], after: false, listenersLeft: 0 });
});

test("The print media type alone freezes the layout when no print events fire", async (t) => {
  t.check(printRun(false, "media-only"), { start: false, during: [false], after: false, listenersLeft: 0 });
});

test("A narrow window keeps the phone layout while it prints", async (t) => {
  t.check(printRun(true, "events-first"), { start: true, during: [true], after: true, listenersLeft: 0 });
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
