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
import { materializeInput } from "../../codex-sdk-session/core.js";
import { normalizeCodexToolItem } from "../../codex-tool-activity.js";
import { createParentTurn, type ChatRunContext, type ParentTurn } from "./context.js";
import { turnIdOf, type AppServerUserInput, type ChatTurn, type ThreadItemView } from "./protocol.js";
import { AppServerClosedError, AppServerExitError, AppServerRpcError, type AppServerConnection } from "../transport.js";

const INTERRUPT_TIMEOUT_MS = 30_000;

type CodexSdkInput = Awaited<ReturnType<typeof materializeInput>>["input"];

function textInput(text: string): AppServerUserInput {
  return { type: "text", text, text_elements: [] };
}

function appServerInput(input: CodexSdkInput): AppServerUserInput[] {
  if (typeof input === "string") return [textInput(input)];
  return input.map((entry): AppServerUserInput => {
    switch (entry.type) {
      case "text":
        return textInput(entry.text);
      case "local_image":
        return { type: "localImage", path: entry.path };
    }
  });
}

/** A parent `item/completed`: agent text and tool steps become chat messages; completed edits are kept for validation. */
export function onParentItem(run: ChatRunContext, { item, raw }: { item: ThreadItemView; raw: unknown }): void {
  const turn = run.activeTurn;
  if (turn === null) {
    console.warn(`[codex-app-chat] Dropping a ${item.kind} item on thread ${run.threadId} outside a turn`);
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

/** A parent `turn/completed`. A completion for another turn is logged and ignored. */
export function onParentTurnCompleted(run: ChatRunContext, turn: ChatTurn): void {
  // A protocol break: the caller treats a throw here as loss.
  invariant(turn.status !== "inProgress", `Codex reported parent turn ${turn.id} completed while inProgress`);
  const active = run.activeTurn;
  if (active === null || (active.turnId !== null && active.turnId !== turn.id)) {
    console.warn(`[codex-app-chat] Ignoring turn/completed for turn ${turn.id} on thread ${run.threadId}: not the running turn`);
    return;
  }
  active.end({ kind: "completed", turn });
}

/** Ask Codex to stop the running parent turn; before its id is known, as soon as it is. */
export async function interruptParentTurn(run: ChatRunContext): Promise<void> {
  const turn = run.activeTurn;
  if (turn === null || run.connection === null) return;
  if (turn.turnId === null) {
    turn.interruptRequested = true;
    return;
  }
  await run.connection.request({ operation: "turn/interrupt", params: { threadId: run.threadId, turnId: turn.turnId }, timeoutMs: INTERRUPT_TIMEOUT_MS });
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
    response = await connection.request({ operation: "turn/start", params: { threadId: run.threadId, input }, timeoutMs: run.turnStartTimeoutMs });
  } catch (error) {
    const timedOut = error instanceof AppServerRpcError && error.rpcCode === null;
    if (timedOut) connection.abandon(`turn/start got no answer in ${String(run.turnStartTimeoutMs)} ms`);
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

async function finishParentTurn(run: ChatRunContext, options: { turn: ChatTurn; changedPaths: Set<string>; startedAt: number }): Promise<void> {
  const { turn, changedPaths, startedAt } = options;
  const { status } = turn;
  invariant(status !== "inProgress", "a parent turn ends with a final status");
  const validation = await validateHookPathsResult([...changedPaths]);
  if (validation.feedback !== null && !validation.hasErrors) {
    console.warn(`[codex-app-chat:validation-warning] ${validation.feedback}`);
  }
  await run.usage?.record(run.threadId, "web-chat");
  let turnError = turnErrorText(run, turn);
  if (turnError !== null && run.boxRoot !== null) {
    turnError = (await noteEngineUnavailability({ provider: "codex", message: turnError, boxRoot: run.boxRoot })) ?? turnError;
  }
  const failure = [
    turnError,
    validation.hasErrors ? `Bee Box validation failed:\n${validation.feedback ?? "Unknown validation error"}` : null,
  ].filter((detail): detail is string => detail !== null).join("\n\n");
  run.publish({
    type: "result",
    subtype: validation.hasErrors ? "failed" : status,
    session_id: run.threadId,
    is_error: status !== "completed" || validation.hasErrors,
    duration_ms: turn.durationMs ?? Math.round(performance.now() - startedAt),
    num_turns: 1,
    ...(failure === "" ? {} : { result: failure }),
  });
}

/** Run one parent turn to its result; returns early, publishing nothing more, when the connection is lost. */
export async function runParentTurn(run: ChatRunContext, content: ChatContentBlock[]): Promise<void> {
  const connection = run.connection;
  if (run.terminated || connection === null) return;
  run.publish({ type: "user", session_id: run.threadId, message: { role: "user", content } });
  const materialized = await materializeInput(content);
  const turn = createParentTurn();
  run.activeTurn = turn;
  run.lastErrors.delete(run.threadId);
  const notes = run.pendingNotes.splice(0);
  const startedAt = performance.now();
  try {
    const input = [...notes.map(textInput), ...appServerInput(materialized.input)];
    let started: boolean;
    try {
      started = await startTurn(run, { connection, turn, input });
    } catch (error) {
      run.pendingNotes.unshift(...notes);
      throw error;
    }
    if (!started) return;
    const outcome = await turn.ended;
    if (outcome.kind === "lost") return;
    await finishParentTurn(run, { turn: outcome.turn, changedPaths: turn.changedPaths, startedAt });
  } finally {
    if (run.activeTurn === turn) run.activeTurn = null;
    await materialized.cleanup();
  }
}
