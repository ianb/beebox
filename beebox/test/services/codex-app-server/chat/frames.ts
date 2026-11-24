/**
 * App-server frames for chat backend tests, shaped like the probe recordings
 * of codex-cli 0.171.0 (`scratch/appserver-probe/log-*.jsonl` in the plan's
 * worktree) with synthetic ids and text. Fields the backend does not read are
 * kept where the recording had them, so a parser that grew too strict fails
 * here first.
 */

export interface Frame {
  method: string;
  params: unknown;
}

type Status = "completed" | "interrupted" | "failed" | "inProgress";

function turn(spec: { id: string; rootTurnId: string; status: Status; error?: string; durationMs?: number }) {
  return {
    id: spec.id,
    rootTurnId: spec.rootTurnId,
    items: [],
    itemsView: spec.status === "inProgress" ? "notLoaded" : "summary",
    status: spec.status,
    error: spec.error === undefined ? null : { message: spec.error, codexErrorInfo: null, additionalDetails: null, misalignment: null },
    startedAt: 1795547500,
    completedAt: spec.status === "inProgress" ? null : 1795547503,
    durationMs: spec.status === "inProgress" ? null : (spec.durationMs ?? 3116),
  };
}

export const threadResponse = (id: string): unknown => ({
  thread: { id, sessionId: id, forkedFromId: null, parentThreadId: null, preview: "", ephemeral: false },
  model: "gpt-test",
  modelProvider: "openai",
  approvalPolicy: "never",
});

export const turnResponse = (id: string): unknown => ({ turn: turn({ id, rootTurnId: id, status: "inProgress" }) });

export function turnStarted(threadId: string, spec: { id: string; rootTurnId: string }): Frame {
  return { method: "turn/started", params: { threadId, turn: turn({ ...spec, status: "inProgress" }) } };
}

export function turnCompleted(
  threadId: string,
  spec: { id: string; rootTurnId: string; status: Status; error?: string; durationMs?: number },
): Frame {
  return { method: "turn/completed", params: { threadId, turn: turn(spec) } };
}

function itemCompleted(threadId: string, { turnId, item }: { turnId: string; item: Record<string, unknown> }): Frame {
  return { method: "item/completed", params: { item, threadId, turnId, contentTokenCount: null, completedAtMs: 1795547503501 } };
}

export function agentMessage(threadId: string, spec: { turnId: string; id: string; text: string }): Frame {
  return itemCompleted(threadId, {
    turnId: spec.turnId,
    item: { type: "agentMessage", moderation: null, id: spec.id, text: spec.text, phase: "final_answer", memoryCitation: null, delivery: null, questions: null },
  });
}

export function commandItem(threadId: string, spec: { turnId: string; id: string; command: string }): Frame {
  return itemCompleted(threadId, {
    turnId: spec.turnId,
    item: {
      type: "commandExecution", id: spec.id, command: `/bin/bash -lc '${spec.command}'`, cwd: "/box", status: "completed",
      commandActions: [{ type: "unknown", command: spec.command }], aggregatedOutput: null, exitCode: 0, durationMs: 10,
    },
  });
}

export function fileChangeItem(threadId: string, spec: { turnId: string; id: string; paths: string[]; moveTo?: string }): Frame {
  // A rename is the old path with `kind.move_path` (`v2/PatchChangeKind.ts`).
  const kind = spec.moveTo === undefined ? { type: "add" } : { type: "update", move_path: spec.moveTo };
  return itemCompleted(threadId, {
    turnId: spec.turnId,
    item: { type: "fileChange", id: spec.id, status: "completed", changes: spec.paths.map((path) => ({ path, kind, diff: "" })) },
  });
}

/** How multi-agent v2 models report a spawn (`started`) and a child's end (`completed`) to the parent. */
export function subAgentActivityItem(
  threadId: string,
  spec: { turnId: string; id: string; kind: "started" | "completed"; agentThreadId: string; agentPath: string },
): Frame {
  return itemCompleted(threadId, {
    turnId: spec.turnId,
    item: {
      type: "subAgentActivity", model: spec.kind === "started" ? "gpt-test" : null, reasoningEffort: spec.kind === "started" ? "low" : null,
      id: spec.id, kind: spec.kind, agentThreadId: spec.agentThreadId, agentPath: spec.agentPath,
    },
  });
}

export function spawnItem(threadId: string, spec: { turnId: string; id: string; receivers: string[]; prompt: string }): Frame {
  return itemCompleted(threadId, {
    turnId: spec.turnId,
    item: {
      type: "collabAgentToolCall", id: spec.id, tool: "spawnAgent", status: "completed", senderThreadId: threadId,
      receiverThreadIds: spec.receivers, prompt: spec.prompt, model: "gpt-test", reasoningEffort: "low",
      agentsStates: Object.fromEntries(spec.receivers.map((receiver) => [receiver, { status: "pendingInit", message: null }])),
    },
  });
}

export function tokenUsage(threadId: string, spec: { turnId: string; input: number; output: number }): Frame {
  const total = { totalTokens: spec.input + spec.output, inputTokens: spec.input, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: spec.output, reasoningOutputTokens: 0 };
  return { method: "thread/tokenUsage/updated", params: { threadId, turnId: spec.turnId, tokenUsage: { total, last: total, modelContextWindow: 258400 } } };
}

export function threadStatus(threadId: string, type: "idle" | "active"): Frame {
  return { method: "thread/status/changed", params: { threadId, status: type === "idle" ? { type } : { type, activeFlags: [] } } };
}
