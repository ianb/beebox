import { useSyncExternalStore } from "react";

const NARROW_QUERY = "(max-width: 767px)";

interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
}

interface ViewportEnvironment {
  matchMedia(query: string): MediaQueryLike;
  addEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
}

/**
 * Whether the chat uses its phone layout. The answer holds still while the
 * page prints: a paper layout is narrower than the breakpoint, and flipping
 * to the phone layout then rewrites history, which makes Chrome close its
 * print dialog. Printing is between `beforeprint` and `afterprint`, or
 * whenever the `print` media type matches.
 */
export function createChatViewportStore(env: ViewportEnvironment) {
  const narrow = env.matchMedia(NARROW_QUERY);
  const print = env.matchMedia("print");
  const subscribers = new Set<() => void>();
  const notify = () => {
    for (const subscriber of subscribers) subscriber();
  };
  // The store lives as long as the page, so these listeners stay attached:
  // a print that ends while no component is subscribed still unfreezes it.
  let printEvent = false;
  let value = narrow.matches;
  env.addEventListener("beforeprint", () => {
    // Freeze the screen's answer, which may have changed while unsubscribed.
    if (!print.matches) value = narrow.matches;
    printEvent = true;
    notify();
  });
  env.addEventListener("afterprint", () => {
    printEvent = false;
    notify();
  });
  narrow.addEventListener("change", notify);
  print.addEventListener("change", notify);
  const snapshot = () => {
    if (!printEvent && !print.matches) value = narrow.matches;
    return value;
  };
  const subscribe = (onChange: () => void) => {
    subscribers.add(onChange);
    return () => {
      subscribers.delete(onChange);
    };
  };
  return { subscribe, snapshot };
}

let store: ReturnType<typeof createChatViewportStore> | undefined;

function browserStore() {
  store ??= createChatViewportStore(window);
  return store;
}

const subscribeBrowser = (onChange: () => void) => browserStore().subscribe(onChange);
const browserSnapshot = () => browserStore().snapshot();

export function useMobileChatViewport() {
  return useSyncExternalStore(subscribeBrowser, browserSnapshot, () => false);
}
