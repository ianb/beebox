/**
 * Cross-tab microphone mutual exclusion.
 *
 * Only one tab should hold the mic at a time. When a tab begins recording it
 * "claims" the mic; any other tab currently recording yields (its registered
 * eviction callback fires, stopping its capture). This keeps you from recording
 * in two places at once when chat is open in multiple tabs.
 *
 * Built on BroadcastChannel, which is inherently same-origin: tabs on
 * localhost:3210 and box.example.com never see each other's claims, which is
 * exactly the intended scope.
 */

import { isRecord } from "@shared/is-record";
import { registerReloadBlocker } from "../reload-blockers";

const CHANNEL_NAME = "callback-mic-lock";

/**
 * One Web Lock for the origin's microphone. Dictation holds it shared, from
 * any tab; a wake word listener holds it exclusively, so at most one tab
 * listens for the phrase and none does while any tab dictates. Dictation never
 * waits for it: a listener lets go when it hears the claim.
 */
export const MIC_LOCK_NAME = "bbx-mic";

interface ClaimMessage {
  type: "claim";
  /** Identifies the claiming tab so it ignores the echo of its own message. */
  tabId: string;
}

/** Per-tab identity, stable for the life of the document. */
const tabId =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

let channel: BroadcastChannel | null = null;
/** Eviction callbacks of holders in *this* tab (normally zero or one). */
const evictListeners = new Set<() => void>();

function ensureChannel(): BroadcastChannel | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === "undefined") return null;
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    // BroadcastChannel carries no type guarantee — another script (or a
    // stale message shape from a future version of this tab) could post
    // anything on this channel, so treat the payload as untrusted.
    const msg = event.data;
    if (!isRecord(msg) || msg.type !== "claim" || msg.tabId === tabId) return;
    // Another tab took the mic — yield ours. Copy first: an eviction callback
    // may release itself (mutating the set) as it runs.
    for (const evict of Array.from(evictListeners)) evict();
  };
  return channel;
}

/**
 * Claim the mic for this tab and register `onEvict`, called if another tab
 * later claims it. Returns a release function to call when this tab stops
 * recording (it unregisters the listener; nothing else needs to happen).
 *
 * Call this once when a recording session goes active, and release when it
 * ends — a tab only listens for evictions while it actually holds the mic.
 */
export function claimMicAcrossTabs(onEvict: () => void): () => void {
  const bc = ensureChannel();
  evictListeners.add(onEvict);
  const unblockReload = registerReloadBlocker("recording", () => true);
  // eslint-disable-next-line unicorn/require-post-message-target-origin -- BroadcastChannel.postMessage takes no targetOrigin (the rule targets window.postMessage)
  bc?.postMessage({ type: "claim", tabId } satisfies ClaimMessage);
  const releaseLock = holdMicLock();
  return () => {
    evictListeners.delete(onEvict);
    unblockReload();
    releaseLock();
  };
}

/** Keep wake word listeners out until the returned function is called. */
function holdMicLock(): () => void {
  if (typeof navigator === "undefined" || !("locks" in navigator)) return () => {};
  const waiting = new AbortController();
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  navigator.locks.request(MIC_LOCK_NAME, { mode: "shared", signal: waiting.signal }, () => held).catch((e: unknown) => {
    // Released before it was granted: the abort below.
    if (!waiting.signal.aborted) console.warn("[mic-lock] could not hold the microphone lock:", e);
  });
  return () => {
    release();
    waiting.abort();
  };
}

/** Run `onClaim` whenever another tab starts dictating. Returns the unsubscribe. */
export function onMicClaimedElsewhere(onClaim: () => void): () => void {
  ensureChannel();
  evictListeners.add(onClaim);
  return () => {
    evictListeners.delete(onClaim);
  };
}
