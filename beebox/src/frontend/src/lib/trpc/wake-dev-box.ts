/**
 * Start a stopped dev worktree and box child over HTTP, or keep them warm:
 * before a WebSocket opens (`./client.ts`), and once a minute from an open tab
 * (`hooks/useDevWorktreeKeepalive.ts`). Dev only; the caller checks.
 *
 * A hidden tab does nothing. The dev router's idle stop closes the tab's
 * socket, and tRPC reconnects on a timer, so a wake from a hidden tab undid
 * every idle stop. Its reconnects fail until the tab is shown;
 * `useDevWorktreeKeepalive` then wakes the box.
 */
export async function wakeDevBox(apiBase: string): Promise<void> {
  if (document.visibilityState !== "visible") return;
  try {
    await fetch(`${apiBase}/keepalive`, { method: "HEAD", cache: "no-store" });
  } catch (_error) {
    // The router is down. tRPC still reconnects as usual, and Vite's client
    // reloads the page once it is back.
  }
}
