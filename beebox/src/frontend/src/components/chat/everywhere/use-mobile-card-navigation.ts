import { useSyncExternalStore } from "react";

const NARROW_QUERY = "(max-width: 767px)";

interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

interface ViewportEnvironment {
  matchMedia(query: string): MediaQueryLike;
  addEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
  removeEventListener(type: "beforeprint" | "afterprint", listener: () => void): void;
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
  let printEvent = false;
  let value = narrow.matches;
  const printing = () => printEvent || print.matches;
  const snapshot = () => {
    if (!printing()) value = narrow.matches;
    return value;
  };
  const subscribe = (onChange: () => void) => {
    const before = () => {
      printEvent = true;
      onChange();
    };
    const after = () => {
      printEvent = false;
      onChange();
    };
    narrow.addEventListener("change", onChange);
    print.addEventListener("change", onChange);
    env.addEventListener("beforeprint", before);
    env.addEventListener("afterprint", after);
    return () => {
      narrow.removeEventListener("change", onChange);
      print.removeEventListener("change", onChange);
      env.removeEventListener("beforeprint", before);
      env.removeEventListener("afterprint", after);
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
