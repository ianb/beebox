// # Chat mute: one value per page, shared with other tabs
//
// The voice control, the composer's mute guard, and schedule announcements all
// read one store. Two tabs share `localStorage`; the browser tells each other
// tab about a write with a `storage` event, never the tab that wrote.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createChatMuteStore } from "../../../src/lib/audio/chat-mute.js";
import type { FlagStorage } from "../../../src/lib/stored-flag.js";

/** Shared storage plus a `storage` event that reaches every tab but the writer. */
function browser() {
  const items = new Map<string, string>();
  const tabs: Array<{ deliver: (key: string | null) => void }> = [];
  function tab() {
    const listeners: Array<(event: { key: string | null }) => void> = [];
    const self = { deliver: (key: string | null) => { for (const listener of listeners) listener({ key }); } };
    tabs.push(self);
    const storage: FlagStorage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, value);
        for (const other of tabs) if (other !== self) other.deliver(key);
      },
    };
    return createChatMuteStore({
      flag: { storage: () => storage, key: "chat-muted" },
      events: { addEventListener: (_type, listener) => { listeners.push(listener); } },
    });
  }
  return { items, tab };
}

void test("a toggle flips the current value, including one another tab stored after this tab loaded", async (t) => {
  const { items, tab } = browser();
  const a = tab();
  const b = tab();
  b.toggle(); // muted in tab B
  t.check({ a: a.get(), b: b.get(), stored: items.get("chat-muted") }, { a: true, b: true, stored: "1" });
  // A per-tab copy read at load would still say unmuted here, so tab A's
  // toggle would store "muted" again while its control showed the opposite.
  a.toggle();
  t.check({ a: a.get(), b: b.get(), stored: items.get("chat-muted") }, { a: false, b: false, stored: "0" });
});

void test("subscribers hear changes from this tab and from another, once per change", async (t) => {
  const { tab } = browser();
  const a = tab();
  const b = tab();
  const heard: boolean[] = [];
  a.subscribe(() => { heard.push(a.get()); });
  a.set(true);
  a.set(true); // no change, no call
  b.set(false);
  t.check(heard, [true, false]);
});

void test("a store loads the stored value", async (t) => {
  const { items, tab } = browser();
  items.set("chat-muted", "1");
  t.check(tab().get(), true);
});

void test("storage that throws keeps the value for this page load", async (t) => {
  const throwing: FlagStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  const store = createChatMuteStore({ flag: { storage: () => throwing, key: "chat-muted" }, events: null });
  store.toggle();
  t.check(store.get(), true);
});
