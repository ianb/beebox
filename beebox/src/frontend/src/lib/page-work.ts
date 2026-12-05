/**
 * Page work outside React Query that `<body data-bbx-loading>` must wait for:
 * a lazy view's code chunk (`lazy-component.tsx`).
 *
 * The marker reads only React Query's fetches and mutations, so while a
 * chunk downloads, nothing is in flight and it reads "false" after its 50 ms
 * debounce. A snapshot taken then shows the view's "Loading…" placeholder.
 * On a loaded machine smoke's browse step did exactly that (2026-12-05).
 */

let pending = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Counts `work` as pending until it settles, and returns it unchanged. */
export function trackPageWork<T>(work: Promise<T>): Promise<T> {
  pending += 1;
  notify();
  return work.finally(() => {
    pending -= 1;
    notify();
  });
}

export function subscribePageWork(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function pendingPageWork(): number {
  return pending;
}
