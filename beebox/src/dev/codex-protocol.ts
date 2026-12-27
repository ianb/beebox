/**
 * Upgrade check for the Codex app-server protocol the chat backend speaks
 * (plan:codex-chat-app-server, Track 1). Run it when bumping `@openai/codex`:
 *
 *   pnpm codex-protocol            # generate from the pinned binary, then check
 *   pnpm codex-protocol --from DIR # check an already generated tree
 *
 * It runs `codex app-server generate-ts`, then:
 *
 * - typechecks the backend's request and answer builders
 *   (`codex-app-server/chat/requests.ts`) against the generated types, so
 *   what Bee Box sends still fits;
 * - checks that every message and field the backend reads is still declared
 *   as below: the methods, the discriminant unions (whole, so an added
 *   member fails too), and fields such as `receiverThreadIds`, `rootTurnId`,
 *   the turn `status` and the patch-apply `status` values.
 *
 * On a failure, read the new definitions, update the backend's parsers or
 * builders in `src/services/codex-app-server/`, then update this list.
 * Nothing generated is committed.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { codexBinaryPath, codexCliArgs } from "../services/codex-binary.js";
import { PACKAGE_ROOT } from "../lib/package-root.js";
import { isRecord } from "../shared/is-record.js";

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
  // The backend validates a change only when its status is "completed".
  "v2/PatchApplyStatus.ts": ['export type PatchApplyStatus = "inProgress" | "completed" | "failed" | "declined";'],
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

/** A module that assigns each builder's output to the generated type (under `dir`) it must fit. */
function builderCheck({ dir, requests, transport }: { dir: string; requests: string; transport: string }): string {
  const generated = (name: string): string => JSON.stringify(join(dir, name));
  return `import type { InitializeParams } from ${generated("InitializeParams")};
import type { ThreadStartParams } from ${generated("v2/ThreadStartParams")};
import type { ThreadResumeParams } from ${generated("v2/ThreadResumeParams")};
import type { TurnStartParams } from ${generated("v2/TurnStartParams")};
import type { TurnInterruptParams } from ${generated("v2/TurnInterruptParams")};
import type { CommandExecutionRequestApprovalResponse } from ${generated("v2/CommandExecutionRequestApprovalResponse")};
import type { FileChangeRequestApprovalResponse } from ${generated("v2/FileChangeRequestApprovalResponse")};
import type { PermissionsRequestApprovalResponse } from ${generated("v2/PermissionsRequestApprovalResponse")};
import { APPROVAL_ANSWERS, threadResumeParams, threadStartParams, turnInterruptParams, turnStartParams, type AppServerUserInput } from ${JSON.stringify(requests)};
import { initializeParams } from ${JSON.stringify(transport)};

const thread = threadStartParams({ cwd: "/box", model: "m", systemPrompt: "p", analytics: false, connectedApps: false });
const input: AppServerUserInput[] = [{ type: "text", text: "t", text_elements: [] }, { type: "localImage", path: "/i.png" }];
export const checked: [
  InitializeParams, ThreadStartParams, ThreadResumeParams, TurnStartParams, TurnInterruptParams,
  CommandExecutionRequestApprovalResponse, FileChangeRequestApprovalResponse, PermissionsRequestApprovalResponse,
] = [
  initializeParams({ name: "n", title: "t", version: "1" }), thread, threadResumeParams("t", thread), turnStartParams({ threadId: "t", input }), turnInterruptParams({ threadId: "t", turnId: "u" }),
  APPROVAL_ANSWERS.commandExecution, APPROVAL_ANSWERS.fileChange, APPROVAL_ANSWERS.permissions,
];
`;
}

/**
 * Typecheck the builders against the generated tree; the compiler's report on
 * failure. The check module goes in its own temp dir, never into the tree.
 */
function typecheckBuilders(dir: string): string[] {
  const checkDir = mkdtempSync(join(tmpdir(), "codex-protocol-check-"));
  const file = join(checkDir, "builders.check.ts");
  writeFileSync(file, builderCheck({
    dir: resolve(dir),
    requests: fileURLToPath(new URL("../services/codex-app-server/chat/requests.ts", import.meta.url)),
    transport: fileURLToPath(new URL("../services/codex-app-server/transport.ts", import.meta.url)),
  }));
  try {
    // The package's own compiler, as `pnpm typecheck` runs it.
    execFileSync("pnpm", ["exec", "tsc", "--ignoreConfig", "--noEmit", "--strict", "--target", "esnext", "--module", "esnext", "--moduleResolution", "bundler",
      "--allowImportingTsExtensions", "--skipLibCheck", "--types", "node", file], { cwd: PACKAGE_ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return [];
  } catch (error) {
    const output = isRecord(error) && typeof error["stdout"] === "string" ? error["stdout"] : String(error);
    return [`- the request builders no longer fit the generated types:\n${output}`];
  } finally {
    rmSync(checkDir, { recursive: true, force: true });
  }
}

function main(): void {
  const fromIndex = process.argv.indexOf("--from");
  const given = fromIndex === -1 ? undefined : process.argv[fromIndex + 1];
  const dir = given ?? mkdtempSync(join(tmpdir(), "codex-protocol-"));
  try {
    if (given === undefined) execFileSync(codexBinaryPath(), codexCliArgs(["app-server", "generate-ts", "--out", dir]), { stdio: ["ignore", "ignore", "inherit"] });
    const problems = [...typecheckBuilders(dir), ...check(dir)];
    if (problems.length > 0) throw new ProtocolDriftError(problems);
    console.log(`Codex app-server protocol: ${String(Object.keys(DECLARED).length)} definitions still match the chat backend.`);
  } finally {
    if (given === undefined) rmSync(dir, { recursive: true, force: true });
  }
}

main();
