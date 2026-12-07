/**
 * Browser side of an agent-initiated `bbx chat open` (`plan:agent-open-card`).
 *
 * The server broadcasts a transient `open-card-request` carrying the target
 * chat session, the card, the agent's one-line reason, and a deadline. A tab
 * acts only when it holds exactly that session and the page is visible: a
 * background browser tab is not a screen the person is looking at, and its
 * `shown` would be false.
 *
 * Order matters. The tab acks first and opens only when the server accepts
 * the ack: a 404 means the request already settled (`no-client`, timeout, or
 * another tab won), and opening then would contradict what the agent was told.
 * It opens the card the way a chat link click does, without moving keyboard
 * focus, then answers where the card landed.
 *
 * No consent prompt: opening a card sends nothing out and is undone in one
 * click, the same argument `ui-scan-request-handler.ts` makes for its scan.
 */

import { useCallback, useEffect, useRef } from "react";
import { errorMessage } from "@shared/error-guards";
import type { ChatChannel } from "@shared/chat-channel";
import type { OpenCardAnswer, OpenPlacement } from "@shared/open-card-request";
import { getApiBase } from "../../../../api-core";
import { currentChatChannel } from "../../../../lib/chat-channel";
import { resolveContentTarget, type ViewTarget } from "../../../../lib/view-url";
import { isRequestExpired, matchesRequestSession } from "./screenshot-request-logic";

/** A live open request — the transient `open-card-request` payload. */
export interface OpenCardRequest {
  requestId: string;
  session: string;
  target: string;
  why: string;
  expiresAt: string;
}

/** What became of one POSTed answer. Only `delivered` lets the tab go on. */
export type OpenPostOutcome = "delivered" | "settled-elsewhere" | "rejected";

export interface OpenCardDeps {
  viewSession: string | null;
  /** Whether the person can see this page now (`document.visibilityState`). */
  visible: () => boolean;
  nowMs: () => number;
  channel: () => ChatChannel;
  /** The conversation the workspace is showing now (the store's identity). */
  workspaceIdentity: () => string;
  /** Open the card without moving focus, record the reason, and say where it landed. */
  open: (target: ViewTarget, why: string) => OpenPlacement;
  post: (requestId: string, body: OpenCardAnswer) => Promise<OpenPostOutcome>;
}

/** Whether this tab should take the request at all. */
export function openCardRequestApplies(
  request: OpenCardRequest,
  at: { viewSession: string | null; visible: boolean; nowMs: number },
): boolean {
  return matchesRequestSession(request.session, at.viewSession) && at.visible && !isRequestExpired(request.expiresAt, at.nowMs);
}

/** Ack, open, answer. Resolves when the tab has said everything it will say. */
export async function fulfillOpenCardRequest(request: OpenCardRequest, deps: OpenCardDeps): Promise<void> {
  if (!openCardRequestApplies(request, { viewSession: deps.viewSession, visible: deps.visible(), nowMs: deps.nowMs() })) return;
  const identity = deps.workspaceIdentity();
  if ((await deps.post(request.requestId, { ack: true })) !== "delivered") return;
  // The ack round trip took time; the page may have been hidden or the deadline passed meanwhile.
  if (isRequestExpired(request.expiresAt, deps.nowMs())) return;
  if (!deps.visible()) {
    await deps.post(request.requestId, { failed: "the page was hidden before the card could open" });
    return;
  }
  // The person may have switched conversations while the ack was in flight;
  // the card must not land in the other one.
  if (deps.workspaceIdentity() !== identity) {
    await deps.post(request.requestId, { failed: "the person switched to another conversation before the card could open" });
    return;
  }
  const target = resolveContentTarget(undefined, request.target);
  if (target === null) {
    await deps.post(request.requestId, { failed: `the client could not read the target ${request.target}` });
    return;
  }
  let placement: OpenPlacement;
  try {
    placement = deps.open(target, request.why);
  } catch (e) {
    await deps.post(request.requestId, { failed: errorMessage(e) });
    return;
  }
  // A lost answer leaves the agent with `timeout`, which it is told may mean "open".
  await deps.post(request.requestId, { shown: true, placement, channel: deps.channel() });
}

/** POST one answer. A 404 is the ordinary settled/other-tab case; never rejects. */
export async function postOpenCardAnswer(requestId: string, body: OpenCardAnswer): Promise<OpenPostOutcome> {
  try {
    const res = await fetch(`${getApiBase()}/chat/open/${encodeURIComponent(requestId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return "delivered";
    if (res.status === 404) return "settled-elsewhere";
    console.warn(`[open-card] answer rejected: HTTP ${res.status}`);
    return "rejected";
  } catch (e) {
    console.warn(`[open-card] answer failed: ${errorMessage(e)}`);
    return "rejected";
  }
}

/**
 * The WS callback for this view's session. It stays stable while the
 * workspace re-renders; the latest opener is read at call time.
 */
export function useOpenCardRequests(
  viewSession: string | null,
  workspace: { openForAgent: (target: ViewTarget, why: string) => OpenPlacement; workspaceIdentity: () => string },
): (request: OpenCardRequest) => void {
  const workspaceRef = useRef(workspace);
  useEffect(() => { workspaceRef.current = workspace; });
  return useCallback((request: OpenCardRequest) => {
    void fulfillOpenCardRequest(request, {
      viewSession,
      visible: () => document.visibilityState === "visible",
      nowMs: () => Date.now(),
      channel: currentChatChannel,
      workspaceIdentity: () => workspaceRef.current.workspaceIdentity(),
      open: (cardTarget, why) => workspaceRef.current.openForAgent(cardTarget, why),
      post: postOpenCardAnswer,
    }).catch((e: unknown) => { console.warn(`[open-card] request handling failed: ${errorMessage(e)}`); });
  }, [viewSession]);
}
