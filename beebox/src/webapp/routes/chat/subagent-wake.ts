/**
 * A background sub-agent finished and its backend will not tell the agent:
 * take a turn so the agent checks the result and tells the person
 * (plan:codex-chat-app-server, wake turn). A Claude chat's CLI does this
 * itself; a Codex parent gets no signal from Codex.
 *
 * The turn goes through the same self-started path as an interrupted wake
 * (`sendFiredTurn`): admitted through the session, pinned against the live
 * cap, and broadcast to open tabs. It fires only when the chat is idle. A busy
 * chat gets no wake: the backend has already put the sub-agent's result in the
 * note that opens the next turn, so the person's next message carries it.
 */

import type { ChatSessionRegistry } from "../../../core/chat/session/registry/core.js";
import type { ChatSession } from "../../../core/chat/session/run/core.js";
import type { TaskEvent } from "../../../core/chat/message-types.js";
import type { EventBus } from "../../../core/event-bus/core.js";
import { escapeXmlAttr } from "../../../shared/self-note.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { sendFiredTurn } from "./schedule-fire.js";

/** The turn's input; display strips the tag (`frontend/.../message-parsing.ts`). */
export function subagentWakeMessage({ description, at }: { description: string; at: Date }): string {
  return `<background-wake at="${at.toISOString()}" task="${escapeXmlAttr(description)}">The Bee Box started this turn by itself: a background sub-agent you started has finished. Its result is in the sub-agent note at the start of this turn. Check the result yourself, then tell the person in a line or two what is done and what they can now do. Your reply is shown to the person.</background-wake>`;
}

/** Start the wake turn for one settled task, if the chat is idle; errors are logged. */
export async function wakeForSubagent(deps: { registry: ChatSessionRegistry; eventBus: EventBus; session: ChatSession; task: TaskEvent }): Promise<void> {
  const { registry, eventBus, session, task } = deps;
  if (task.phase !== "settled" || task.wake !== true) return;
  const sessionId = session.getSessionId();
  if (sessionId === null || registry.deletion.isBlocked(sessionId)) return;
  // The person's turn (or one queued behind it) will carry the note instead.
  if (session.isBusy()) return;
  const releasePin = registry.pinSession(session);
  console.log(`[subagent-wake] Waking ${sessionId}: ${task.description ?? task.taskId} finished`);
  try {
    const outcome = await sendFiredTurn({ session, eventBus, firedMessage: subagentWakeMessage({ description: task.description ?? "sub-agent", at: new Date() }) });
    if (outcome !== "delivered") console.warn(`[subagent-wake] Wake turn for ${sessionId} did not complete (${outcome})`);
  } catch (error) {
    console.error(`[subagent-wake] Wake turn for ${sessionId} failed: ${errorMessage(error)}`);
  } finally { releasePin(); }
}
