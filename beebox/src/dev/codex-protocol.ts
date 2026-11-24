/**
 * Upgrade check for the Codex app-server protocol the chat backend speaks
 * (plan:codex-chat-app-server, Track 1). Run it when bumping `@openai/codex`:
 *
 *   pnpm codex-protocol            # generate from the pinned binary, then check
 *   pnpm codex-protocol --from DIR # check an already generated tree
 *
 * It runs `codex app-server generate-ts` and checks that every message and
 * field the backend reads or writes is still declared as below: the methods,
 * the discriminant unions (whole, so an added member fails too), and fields
 * such as `receiverThreadIds`, `rootTurnId` and the turn `status`. On a
 * failure, read the new definitions, update the backend's parsers in
 * `src/services/codex-app-server/`, then update this list. Nothing generated
 * is committed.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codexBinaryPath, codexCliArgs } from "../services/codex-binary.js";

/** Per generated file, text that must appear in it once comments are removed and whitespace collapsed. */
const DECLARED: Record<string, readonly string[]> = {
  "ClientRequest.ts": [
    '{ "method": "initialize", id: RequestId, params: InitializeParams, }',
    '{ "method": "thread/start", id: RequestId, params: ThreadStartParams, }',
    '{ "method": "thread/resume", id: RequestId, params: ThreadResumeParams, }',
    '{ "method": "turn/start", id: RequestId, params: TurnStartParams, }',
    '{ "method": "turn/interrupt", id: RequestId, params: TurnInterruptParams, }',
  ],
  "ServerNotification.ts": [
    '{ "method": "error", "params": ErrorNotification }',
    '{ "method": "thread/status/changed", "params": ThreadStatusChangedNotification }',
    '{ "method": "thread/tokenUsage/updated", "params": ThreadTokenUsageUpdatedNotification }',
    '{ "method": "turn/started", "params": TurnStartedNotification }',
    '{ "method": "turn/completed", "params": TurnCompletedNotification }',
    '{ "method": "item/completed", "params": ItemCompletedNotification }',
  ],
  "ServerRequest.ts": [
    '{ "method": "item/commandExecution/requestApproval", id: RequestId, params: CommandExecutionRequestApprovalParams, }',
    '{ "method": "item/fileChange/requestApproval", id: RequestId, params: FileChangeRequestApprovalParams, }',
    '{ "method": "item/permissions/requestApproval", id: RequestId, params: PermissionsRequestApprovalParams, }',
  ],
  "RequestId.ts": ["export type RequestId = string | number;"],
  "v2/ThreadStartParams.ts": [
    "model?: string | null,", "cwd?: string | null,", "approvalPolicy?: AskForApproval | null,", "sandbox?: SandboxMode | null,",
    "config?: { [key in string]?: JsonValue } | null,", "developerInstructions?: string | null,",
  ],
  "v2/ThreadResumeParams.ts": [
    "{threadId: string, model?: string | null,", "cwd?: string | null,", "approvalPolicy?: AskForApproval | null,",
    "sandbox?: SandboxMode | null,", "config?: { [key in string]?: JsonValue } | null,", "developerInstructions?: string | null,",
    "excludeTurns?: boolean}",
  ],
  "v2/TurnStartParams.ts": ["{threadId: string,", "input: Array<UserInput>,"],
  "v2/TurnInterruptParams.ts": ["export type TurnInterruptParams = { threadId: string, turnId: string, };"],
  "v2/UserInput.ts": ['{ "type": "text", text: string, text_elements: Array<TextElement>, }', '{ "type": "localImage", detail?: ImageDetail, path: string, }'],
  "v2/SandboxMode.ts": ['"danger-full-access"'],
  "v2/AskForApproval.ts": ['| "never";'],
  "v2/ThreadStartResponse.ts": ["{thread: Thread,"],
  "v2/ThreadResumeResponse.ts": ["{thread: Thread,"],
  "v2/Thread.ts": ["id: string,"],
  "v2/TurnStartResponse.ts": ["export type TurnStartResponse = { turn: Turn, };"],
  "v2/Turn.ts": ["id: string,", "rootTurnId: string | null,", "status: TurnStatus,", "error: TurnError | null,", "durationMs: number | null,"],
  "v2/TurnStatus.ts": ['export type TurnStatus = "completed" | "interrupted" | "failed" | "inProgress";'],
  "v2/TurnError.ts": ["{ message: string,"],
  "v2/ThreadStatus.ts": ['export type ThreadStatus = { "type": "notLoaded" } | { "type": "idle" } | { "type": "systemError" } | { "type": "active", activeFlags: Array<ThreadActiveFlag>, };'],
  "v2/ThreadStatusChangedNotification.ts": ["{ threadId: string, status: ThreadStatus, }"],
  "v2/TurnStartedNotification.ts": ["{ threadId: string, turn: Turn, }"],
  "v2/TurnCompletedNotification.ts": ["{ threadId: string, turn: Turn, }"],
  "v2/ItemCompletedNotification.ts": ["{ item: ThreadItem, threadId: string, turnId: string,"],
  "v2/ErrorNotification.ts": ["{ error: TurnError, willRetry: boolean, threadId: string, turnId: string, }"],
  "v2/ThreadTokenUsageUpdatedNotification.ts": ["{ threadId: string, turnId: string, tokenUsage: ThreadTokenUsage, }"],
  "v2/ThreadTokenUsage.ts": ["{ total: TokenUsageBreakdown,"],
  "v2/TokenUsageBreakdown.ts": ["inputTokens: number, cachedInputTokens: number, cacheWriteInputTokens: number, outputTokens: number, reasoningOutputTokens: number,"],
  "v2/ThreadItem.ts": [
    '"type": "agentMessage", moderation: AgentMessageModeration | null, id: string, text: string,',
    '"type": "fileChange", id: string, changes: Array<FileUpdateChange>, status: PatchApplyStatus, }',
    '"type": "collabAgentToolCall", id: string, tool: CollabAgentTool, status: CollabAgentToolCallStatus, senderThreadId: string, receiverThreadIds: Array<string>, prompt: string | null,',
    '"type": "subAgentActivity", model: string | null, reasoningEffort: ReasoningEffort | null, id: string, kind: SubAgentActivityKind, agentThreadId: string, agentPath: string, }',
  ],
  "v2/CollabAgentTool.ts": ['"spawnAgent"'],
  "v2/SubAgentActivityKind.ts": ['export type SubAgentActivityKind = "started" | "interacted" | "interrupted" | "completed";'],
  "v2/FileUpdateChange.ts": ["{ path: string, kind: PatchChangeKind,"],
  "v2/PatchChangeKind.ts": ['export type PatchChangeKind = { "type": "add" } | { "type": "delete" } | { "type": "update", move_path: string | null, };'],
  "v2/CommandExecutionRequestApprovalResponse.ts": ["{ decision: CommandExecutionApprovalDecision, }"],
  "v2/CommandExecutionApprovalDecision.ts": ['| "decline" |'],
  "v2/FileChangeRequestApprovalResponse.ts": ["{ decision: FileChangeApprovalDecision, }"],
  "v2/FileChangeApprovalDecision.ts": ['| "decline" |'],
  "v2/PermissionsRequestApprovalResponse.ts": ["{ permissions: GrantedPermissionProfile, scope: PermissionGrantScope,"],
  "v2/PermissionGrantScope.ts": ['"turn"'],
};

class ProtocolDriftError extends Error {
  constructor(problems: readonly string[]) {
    super(`The pinned Codex app-server protocol changed where the chat backend depends on it:\n${problems.join("\n")}`);
    this.name = "ProtocolDriftError";
  }
}

function normalized(file: string): string | null {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (_error) {
    return null; // ignore: reported as a missing file by the caller
  }
  return text.replace(/\/\*[\S\s]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s+/g, " ").trim();
}

function check(dir: string): string[] {
  const problems: string[] = [];
  for (const [file, fragments] of Object.entries(DECLARED)) {
    const text = normalized(join(dir, file));
    if (text === null) {
      problems.push(`- ${file}: no longer generated`);
      continue;
    }
    for (const fragment of fragments) if (!text.includes(fragment)) problems.push(`- ${file}: no longer declares ${fragment}`);
  }
  return problems;
}

function main(): void {
  const fromIndex = process.argv.indexOf("--from");
  const given = fromIndex === -1 ? undefined : process.argv[fromIndex + 1];
  const dir = given ?? mkdtempSync(join(tmpdir(), "codex-protocol-"));
  try {
    if (given === undefined) execFileSync(codexBinaryPath(), codexCliArgs(["app-server", "generate-ts", "--out", dir]), { stdio: ["ignore", "ignore", "inherit"] });
    const problems = check(dir);
    if (problems.length > 0) throw new ProtocolDriftError(problems);
    console.log(`Codex app-server protocol: ${String(Object.keys(DECLARED).length)} definitions still match the chat backend.`);
  } finally {
    if (given === undefined) rmSync(dir, { recursive: true, force: true });
  }
}

main();
