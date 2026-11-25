/**
 * Where each app-server notification of a chat run goes
 * (plan:codex-chat-app-server, Track 3).
 *
 * Usage totals and error text are kept per thread. Parent items and the
 * parent's `turn/completed` drive the running parent turn. Child file changes
 * are kept for the child's settle. Every turn, item and status notification
 * also goes to the sub-agent tracker, whose task messages are published; a
 * child's native end hands off to the child settler. A consumed notification
 * that does not parse, or that breaks a protocol invariant, abandons the
 * connection: the run then ends through the loss path.
 */

import { errorMessage } from "../../../shared/error-guards.js";
import type { ChatRunContext } from "./context.js";
import { createChildSettler } from "./child-settle.js";
import { onParentItem, onParentTurnCompleted } from "./parent-turn.js";
import { parseChatNotification, subAgentNotification, type ChatNotification, type ChatTurn } from "./protocol.js";
import { trackSubAgents, type SubAgentNativeEnd } from "./sub-agents.js";

export interface NotificationRouter {
  route(method: string, params: unknown): void;
  /** Sub-agents not yet settled. */
  liveChildren(): number;
}

export function routeChatNotification({ run, now, newId }: { run: ChatRunContext; now: () => number; newId: () => string }): NotificationRouter {
  const tracker = trackSubAgents({ parentThreadId: run.threadId, now, newId });
  const settler = createChildSettler({ run, tracker });
  const abandon = (reason: string): void => {
    console.error(`[codex-app-chat] Abandoning the app-server connection of thread ${run.threadId}: ${reason}`);
    run.connection?.abandon(reason);
  };

  function dispatch(notification: ChatNotification): void {
    const isParent = notification.params.threadId === run.threadId;
    switch (notification.method) {
      case "thread/tokenUsage/updated":
        run.usage?.note(notification.params.threadId, notification.params.total);
        return;
      case "error":
        if (!notification.params.willRetry) run.lastErrors.set(notification.params.threadId, notification.params.message);
        return;
      case "item/completed": {
        const { threadId, turnId, item } = notification.params;
        if (isParent) onParentItem(run, notification.params);
        else if (item.kind === "fileChange" && item.status === "completed") settler.noteFileChange({ threadId, turnId, paths: item.paths });
        else if (item.kind === "agentMessage") settler.noteAgentMessage({ threadId, turnId, text: item.text });
        break;
      }
      case "turn/completed":
        // The turn's usage total is taken now, before a later turn's updates can replace it.
        if (isParent) onParentTurnCompleted(run, { turn: notification.params.turn, total: run.usage?.take(run.threadId) ?? null });
        break;
      case "turn/started":
      case "thread/status/changed":
        break;
    }
    const forTracker = subAgentNotification(notification);
    if (forTracker === null) return;
    const step = tracker.handle(forTracker);
    for (const message of step.messages) run.publish(message);
    if (step.nativeEnd !== null && notification.method === "turn/completed") settleChild(step.nativeEnd, notification.params.turn);
  }

  /** A child's turn ended: take its usage total and Codex's failure text now, then settle. */
  function settleChild(end: SubAgentNativeEnd, turn: ChatTurn): void {
    const total = run.usage?.take(end.threadId) ?? null;
    const failure = end.status === "completed" ? null : turn.error?.message ?? run.lastErrors.get(end.threadId) ?? null;
    void settler.settle(end, { total, failure }).catch((error: unknown) => { abandon(`settling sub-agent ${end.threadId}: ${errorMessage(error)}`); });
  }

  return {
    liveChildren: () => tracker.liveCount(),
    route(method, params) {
      if (run.terminated) return;
      try {
        const notification = parseChatNotification(method, params);
        if (notification !== null) dispatch(notification);
      } catch (error) {
        abandon(`${method}: ${errorMessage(error)}`);
      }
    },
  };
}
