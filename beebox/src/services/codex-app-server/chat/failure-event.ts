/**
 * The `result` frame a Codex chat run emits when a step fails before the
 * turn's own result: shared by the app-server backend and the SDK backend it
 * replaces (plan:codex-chat-app-server).
 */

import type { NativeChatBackendMessage } from "../../claude-chat-types.js";
import type { ChatResultPhase } from "../../../core/chat/message-types.js";
import { errorMessage } from "../../../shared/error-guards.js";

const FAILURE_PREFIX: Record<ChatResultPhase, string> = {
  "session-start": "Could not start codex session",
  turn: "Codex turn threw before completing",
};

/**
 * The result frame a codex run emits when a step of its promise chain rejects.
 * The phase — and the prefix built from it — say which step threw, so a reader
 * can tell "no session was ever created" from "a session ran and the turn did
 * not finish"; both otherwise arrive as `num_turns=0 duration_ms=0`.
 *
 * The stack goes to the console because the frame carries a message only. A
 * thrown `TypeError` reaches the user as its bare message, which names a
 * property and no location; without the stack the throw site is unrecoverable.
 */
export function codexFailureEvent(
  { phase, sessionId, error }: { phase: ChatResultPhase; sessionId: string; error: unknown },
): NativeChatBackendMessage {
  const trace = error instanceof Error
    ? error.stack ?? `${error.name}: ${error.message} (no stack)`
    : `non-Error throw: ${String(error)}`;
  console.error(`[codex-chat] ${phase} failure: ${errorMessage(error)}\n${trace}`);
  return { provider: "codex", message: {
    type: "result",
    subtype: "failed",
    session_id: sessionId,
    is_error: true,
    phase,
    duration_ms: 0,
    num_turns: 0,
    result: `${FAILURE_PREFIX[phase]}: ${errorMessage(error)}`,
  } };
}
