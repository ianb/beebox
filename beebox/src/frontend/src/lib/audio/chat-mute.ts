/**
 * Whether the box's speech is muted on this device. There is one value per
 * page: the voice control shows it, the composer machine's mute guard follows
 * it synchronously, and the TTS client refuses every request while it is on
 * (issues/closed/bugs/2026-11-13-speech-is-synthesized-while-the-chat-is-muted.md).
 *
 * The value is kept in `localStorage` as the `chat-muted` flag. A toggle flips
 * the current value, never a copy. Another tab's toggle arrives through the
 * `storage` event. When storage fails, the value lives for this page load.
 */

import { readStoredFlag, writeStoredFlag, type StoredFlag } from "../stored-flag";

export interface ChatMuteStore {
  get: () => boolean;
  /**
   * Muted here or in storage. Checked before a speech request, so another
   * tab's mute counts before its `storage` event reaches this tab.
   */
  mutedNow: () => boolean;
  set: (muted: boolean) => void;
  toggle: () => void;
  /** Called after every change, from this page or from another tab. */
  subscribe: (listener: () => void) => () => void;
}

interface StorageEvents {
  addEventListener: (type: "storage", listener: (event: { key: string | null }) => void) => void;
}

export function createChatMuteStore({ flag, events }: {
  flag: StoredFlag;
  /** Where another tab's `storage` events arrive (the window); null without one. */
  events: StorageEvents | null;
}): ChatMuteStore {
  let muted = readStoredFlag(flag);
  const listeners = new Set<() => void>();
  const change = (next: boolean) => {
    if (next === muted) return;
    muted = next;
    for (const listener of listeners) listener();
  };
  events?.addEventListener("storage", ({ key }) => {
    // A null key is `localStorage.clear()` in another tab.
    if (key === flag.key || key === null) change(readStoredFlag(flag));
  });
  const set = (next: boolean) => {
    writeStoredFlag(flag, next);
    change(next);
  };
  return {
    get: () => muted,
    mutedNow: () => muted || readStoredFlag(flag),
    set,
    toggle: () => { set(!muted); },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const CHAT_MUTED: StoredFlag = { storage: () => (typeof window === "undefined" ? null : localStorage), key: "chat-muted" };

let pageStore: ChatMuteStore | null = null;

/** The page's mute store, created on first use so a server render never touches `window`. */
export function chatMute(): ChatMuteStore {
  pageStore ??= createChatMuteStore({ flag: CHAT_MUTED, events: typeof window === "undefined" ? null : window });
  return pageStore;
}
