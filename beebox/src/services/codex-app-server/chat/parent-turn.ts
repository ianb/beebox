/**
 * One parent turn of a Codex app-server chat (plan:codex-chat-app-server,
 * Track 3): `turn/start` with any pending notes first, the parent's items
 * mapped to chat messages as the SDK backend maps them, and at the parent's
 * `turn/completed` file-change validation, the usage row, the
 * engine-unavailability note and the `result` frame.
 */

import { validateHookPathsResult } from "../../../cli/validate-hook/command.js";
import { noteEngineUnavailability } from "../../../core/agent/engine-unavailability-apply.js";
import { invariant } from "../../../shared/invariant.js";
import type { ChatContentBlock } from "../../claude-chat-types.js";
import type { ChatMessageResult } from "../../../core/chat/message-types.js";
import { normalizeCodexToolItem } from "../../codex-tool-activity.js";
import { publishTurnResult, type ChatRunContext, type ParentTurn } from "./context.js";
import { errorMessage } from "../../../shared/error-guards.js";
import type { CodexTokenUsage } from "../../../core/codex-usage.js";
import { turnIdOf, type ChatTurn, type ThreadItemView } from "./protocol.js";
import { turnInterruptParams, turnStartParams, type AppServerUserInput } from "./requests.js";
import { prepareTurnInput, textInput } from "./turn-input.js";
import { AppServerClosedError, AppServerExitError, AppServerRpcError, type AppServerConnection } from "../transport.js";

/**
 * A parent `item/completed`. Only the running turn's items are its steps:
 * agent text and tool steps become chat messages, completed edits are kept
 * for validation. Two strays are known and quiet: a child's lifecycle
 * activity (the tracker reads it), and items of a stopped turn, whose command
 * can still finish (`turn/interrupt` does not stop it), even while a newer
 * turn runs.
 */
export function onParentItem(run: ChatRunContext, { item, raw, turnId }: { item: ThreadItemView; raw: unknown; turnId: string }): void {
  const turn = run.activeTurn;
  const fromStoppedTurn = turnId === run.interruptedTurnId;
  const current = turn !== null && (turn.turnId === null ? !fromStoppedTurn : turn.turnId === turnId);
  if (turn === null || !current) {
    if (item.kind !== "subAgentActivity" && !fromStoppedTurn) {
      console.warn(`[codex-app-chat] Dropping a parent item of type ${item.kind === "other" ? item.type : item.kind} from turn ${turnId} on thread ${run.threadId}: not the running turn`);
    }
    return;
  }
  if (item.kind === "agentMessage") {
    run.publish({ type: "assistant", session_id: run.threadId, uuid: item.id, message: { role: "assistant", content: [{ type: "text", text: item.text }] } });
    return;
  }
  const tool = normalizeCodexToolItem(raw);
  if (tool !== null) run.publish({ type: "assistant", session_id: run.threadId, uuid: tool.id, message: { role: "assistant", content: [tool] } });
  if (item.kind === "fileChange" && item.status === "completed") {
    for (const path of item.paths) turn.changedPaths.add(path);
  }
}

/**
 * A parent `turn/completed`, with the usage total taken at that moment. The
 * usage row is reserved now, so the run's teardown waits for it before a
 * resumed run reads the ledger. A completion for another turn is logged and
 * ignored.
 */
export function onParentTurnCompleted(run: ChatRunContext, { turn, total }: { turn: ChatTurn; total: CodexTokenUsage | null }): void {
  // A protocol break: the caller treats a throw here as loss.
  invariant(turn.status !== "inProgress", `Codex reported parent turn ${turn.id} completed while inProgress`);
  const usageWritten = run.usage?.record({ threadId: run.threadId, task: "web-chat", total }) ?? Promise.resolve();
  const active = run.activeTurn;
  if (active === null || (active.turnId !== null && active.turnId !== turn.id)) {
    console.warn(`[codex-app-chat] Ignoring turn/completed for turn ${turn.id} on thread ${run.threadId}: not the running turn`);
    return;
  }
  active.end({ kind: "completed", turn, usageWritten });
}

/**
 * Stop. While the input is still being prepared, the turn ends at once
 * without starting. After `turn/start` went out but before its answer, the
 * interrupt goes as soon as the turn id is known. An interrupt that goes
 * unanswered while the turn is still running is loss: nothing else would
 * ever end the turn.
 */
export async function interruptParentTurn(run: ChatRunContext): Promise<void> {
  const turn = run.activeTurn;
  const connection = run.connection;
  if (turn === null || connection === null) return;
  if (turn.stopPreparing !== null) {
    turn.stopPreparing();
    return;
  }
  if (turn.turnId === null) {
    turn.interruptRequested = true;
    return;
  }
  try {
    await connection.request({ operation: "turn/interrupt", params: turnInterruptParams({ threadId: run.threadId, turnId: turn.turnId }), timeoutMs: run.controlTimeoutMs });
  } catch (error) {
    if (!(error instanceof AppServerRpcError && error.rpcCode === null && run.activeTurn === turn)) throw error;
    connection.abandon(`turn/interrupt got no answer in ${String(run.controlTimeoutMs)} ms`);
  }
}

/**
 * `turn/start`. False when the connection was lost, in which case the loss
 * path has published the failure. A timeout is loss too: the turn may have
 * reached Codex, so the connection is abandoned.
 */
async function startTurn(run: ChatRunContext, options: { connection: AppServerConnection; turn: ParentTurn; input: AppServerUserInput[] }): Promise<boolean> {
  const { connection, turn, input } = options;
  let response: unknown;
  try {
    response = await connection.request({ operation: "turn/start", params: turnStartParams({ threadId: run.threadId, input }), timeoutMs: run.controlTimeoutMs });
  } catch (error) {
    const timedOut = error instanceof AppServerRpcError && error.rpcCode === null;
    if (timedOut) connection.abandon(`turn/start got no answer in ${String(run.controlTimeoutMs)} ms`);
    // An RPC error answer leaves the connection usable: the caller reports the turn's failure.
    if (!timedOut && !(error instanceof AppServerExitError || error instanceof AppServerClosedError)) throw error;
    await turn.ended;
    return false;
  }
  try {
    turn.turnId = turnIdOf(response);
  } catch (error) {
    connection.abandon(error instanceof Error ? error.message : String(error));
    await turn.ended;
    return false;
  }
  if (turn.interruptRequested) void interruptParentTurn(run).catch((error: unknown) => { console.warn(`[codex-app-chat] Interrupt failed: ${String(error)}`); });
  return true;
}

function turnErrorText(run: ChatRunContext, turn: ChatTurn): string | null {
  if (turn.status === "completed") return null;
  const reported = turn.error?.message ?? run.lastErrors.get(run.threadId) ?? null;
  if (reported !== null) return reported;
  return turn.status === "interrupted" ? "Codex turn was interrupted" : "Codex reported the turn failed with no error detail";
}

/** Publish the turn's one result frame. */
function publishResult(run: ChatRunContext, { turn, result }: { turn: ParentTurn; result: Omit<ChatMessageResult, "type" | "session_id"> }): void {
  publishTurnResult(run, { turn, message: { type: "result", session_id: run.threadId, ...result } });
}

/**
 * A stopped turn's command may outlive the turn. With no sub-agent live the
 * run closes after this result, taking the command with it; admission closes
 * first, so no message is sent into the closing run. With sub-agents live the
 * process stays for them.
 */
function noteStopped(run: ChatRunContext, turnId: string): void {
  run.interruptedTurnId = turnId;
  const live = run.liveChildren();
  if (live === 0) {
    run.closeForStop();
    return;
  }
  console.info(`[codex-app-chat] Stop ended the turn on thread ${run.threadId}; ${String(live)} sub-agent(s) keep the process, so a command the stopped turn started may still finish`);
}

async function finishParentTurn(run: ChatRunContext, options: { turn: ParentTurn; outcome: { turn: ChatTurn; usageWritten: Promise<void> }; startedAt: number }): Promise<void> {
  const { turn, outcome, startedAt } = options;
  const { status } = outcome.turn;
  invariant(status !== "inProgress", "a parent turn ends with a final status");
  const validation = await validateHookPathsResult([...turn.changedPaths]);
  if (validation.feedback !== null && !validation.hasErrors) {
    console.warn(`[codex-app-chat:validation-warning] ${validation.feedback}`);
  }
  await outcome.usageWritten;
  let turnError = turnErrorText(run, outcome.turn);
  if (turnError !== null && run.boxRoot !== null) {
    turnError = (await noteEngineUnavailability({ provider: "codex", message: turnError, boxRoot: run.boxRoot })) ?? turnError;
  }
  const failure = [
    turnError,
    validation.hasErrors ? `Bee Box validation failed:\n${validation.feedback ?? "Unknown validation error"}` : null,
  ].filter((detail): detail is string => detail !== null).join("\n\n");
  if (status === "interrupted") noteStopped(run, outcome.turn.id);
  publishResult(run, {
    turn,
    result: {
      subtype: validation.hasErrors ? "failed" : status,
      is_error: status !== "completed" || validation.hasErrors,
      duration_ms: outcome.turn.durationMs ?? Math.round(performance.now() - startedAt),
      num_turns: 1,
      ...(failure === "" ? {} : { result: failure }),
    },
  });
}

/** The prepared turn: started, then waited on to its result. */
/** The prepared turn: started, then waited on to its result. */
async function startAndFinish(run: ChatRunContext, options: { connection: AppServerConnection; turn: ParentTurn; input: AppServerUserInput[]; startedAt: number }): Promise<void> {
  const { turn, startedAt } = options;
  const notes = run.pendingNotes.splice(0);
  let started: boolean;
  try {
    started = await startTurn(run, { ...options, input: [...notes.map(textInput), ...options.input] });
  } catch (error) {
    run.pendingNotes.unshift(...notes);
    throw error;
  }
  if (!started) return;
  const outcome = await turn.ended;
  if (outcome.kind === "lost") return;
  await finishParentTurn(run, { turn, outcome, startedAt });
}

/**
 * Run one accepted turn to its result. `send` created the turn, so the run
 * owes it one result from then: a loss while the input is being prepared (an
 * image download) ends it through the loss path's failure, and Stop then
 * ends it at once, interrupted and never started. A cleanup failure after the
 * result is only logged.
 */
export async function runParentTurn(run: ChatRunContext, { turn, content }: { turn: ParentTurn; content: ChatContentBlock[] }): Promise<void> {
  const connection = run.connection;
  if (run.terminated || connection === null || turn.resultPublished) return;
  run.activeTurn = turn;
  run.lastErrors.delete(run.threadId);
  run.publish({ type: "user", session_id: run.threadId, message: { role: "user", content } });
  const startedAt = performance.now();
  try {
    const prepared = await prepareTurnInput(content, turn);
    if (prepared === "lost") return;
    if (prepared === "stopped") {
      publishResult(run, { turn, result: { subtype: "interrupted", is_error: true, duration_ms: Math.round(performance.now() - startedAt), num_turns: 0, result: "Codex turn was interrupted" } });
      return;
    }
    try {
      await startAndFinish(run, { connection, turn, input: prepared.input, startedAt });
    } finally {
      await prepared.cleanup().catch((error: unknown) => { console.warn(`[codex-app-chat] Removing the turn's images failed: ${errorMessage(error)}`); });
    }
  } finally {
    if (run.activeTurn === turn) run.activeTurn = null;
  }
}
