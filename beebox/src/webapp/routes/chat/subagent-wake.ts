/**
 * A background sub-agent finished and its backend will not tell the agent:
 * take a turn so the agent checks the result and tells the person
 * (plan:codex-chat-app-server, wake turn). A Claude chat's CLI does this
 * itself; a Codex parent gets no signal from Codex.
 *
 * The turn goes through the same self-started path as an interrupted wake
 * (`sendFiredTurn`): admitted through the session, pinned against the live
 * cap, and broadcast to open tabs. It fires only when the chat is idle: a
 * ready live run with nothing queued, draining or being sent
 * (`ChatSession.wakeEligible`), checked again at admission and at dispatch.
 * Otherwise no wake goes out, so it never overtakes a message of the
 * person's: the backend has already put the sub-agent's result in the note
 * that opens the next turn, and that message carries it.
 */

import type { ChatSessionRegistry } from "../../../core/chat/session/registry/core.js";
import type { ChatSession } from "../../../core/chat/session/run/core.js";
import type { TaskEvent } from "../../../core/chat/message-types.js";
import type { EventBus } from "../../../core/event-bus/core.js";
import { escapeXmlAttr } from "../../../shared/self-note.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { sendFiredTurn } from "./schedule-fire.js";

/** A message of the person's (or a deletion) came first while the wake waited; the wake is withdrawn. */
class WakeOvertakenError extends Error {
  constructor(readonly sessionId: string) {
    super("Sub-agent wake withdrawn");
    this.name = "WakeOvertakenError";
  }
}

/** The turn's input; display strips the tag (`frontend/.../message-parsing.ts`). */
function subagentWakeMessage({ description, at }: { description: string; at: Date }): string {
  return `<background-wake at="${at.toISOString()}" task="${escapeXmlAttr(description)}">The Bee Box started this turn by itself: a background sub-agent you started has finished. Its result is in the sub-agent note at the start of this turn. Check the result yourself, then tell the person in a line or two what is done and what they can now do. Your reply is shown to the person.</background-wake>`;
}

/** Start the wake turn for one settled task, if the chat is idle; errors are logged. */
export async function wakeForSubagent(deps: { registry: ChatSessionRegistry; eventBus: EventBus; session: ChatSession; task: TaskEvent }): Promise<void> {
  const { registry, eventBus, session, task } = deps;
  if (task.phase !== "settled" || task.wake !== true) return;
  const sessionId = session.getSessionId();
  if (sessionId === null || registry.deletion.isBlocked(sessionId)) return;
  // The person's turn (or one queued or being sent) will carry the note instead.
  if (!session.wakeEligible(false)) return;
  const releasePin = registry.pinSession(session);
  console.log(`[subagent-wake] Waking ${sessionId}: ${task.description ?? task.taskId} finished`);
  try {
    const stillWanted = (): void => {
      if (registry.deletion.isBlocked(sessionId) || !session.wakeEligible(true)) throw new WakeOvertakenError(sessionId);
    };
    // Once the wake has started preparing its turn, a message the person sends
    // queues behind it and drains after its result; withdrawing at dispatch
    // would leave that message queued with nothing to drain it.
    const notDeleted = (): void => { if (registry.deletion.isBlocked(sessionId)) throw new WakeOvertakenError(sessionId); };
    const outcome = await sendFiredTurn({
      session, eventBus,
      firedMessage: subagentWakeMessage({ description: task.description ?? "sub-agent", at: new Date() }),
      checks: { onAdmitted: stillWanted, onDispatch: notDeleted },
    });
    if (outcome !== "delivered") console.warn(`[subagent-wake] Wake turn for ${sessionId} did not complete (${outcome})`);
  } catch (error) {
    if (error instanceof WakeOvertakenError) {
      console.log(`[subagent-wake] Wake for ${sessionId} withdrawn: the person's message or a deletion came first, and carries the result`);
      return;
    }
    console.error(`[subagent-wake] Wake turn for ${sessionId} failed: ${errorMessage(error)}`);
  } finally { releasePin(); }
}

/** The chat routes' wiring: each settled task marked `wake` on this session starts a wake turn when the chat is idle. */
export function wakeOnSettledSubagents(deps: { registry: ChatSessionRegistry; eventBus: EventBus; session: ChatSession }): void {
  deps.session.on("task", (task: TaskEvent) => {
    if (task.wake === true) void wakeForSubagent({ ...deps, task });
  });
}
