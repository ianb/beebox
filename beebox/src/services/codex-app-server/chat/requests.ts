/**
 * Every request and answer the chat backend writes to app-server, built in
 * one place (plan:codex-chat-app-server, Track 1). `pnpm codex-protocol`
 * typechecks these builders against the definitions the pinned binary
 * generates, so a protocol change that breaks what Bee Box sends fails there.
 */

import type { CodexBoxChoices } from "../../codex-binary.js";
import { codexSdkConfig } from "../../codex-sdk-session/core.js";
import { CODEX_BOX_SANDBOX } from "../../codex-sdk-session/sandbox.js";

/** `UserInput` entries the backend sends: text and local images. */
export type AppServerUserInput =
  | { type: "text"; text: string; text_elements: never[] }
  | { type: "localImage"; path: string };

type ThreadConfig = Omit<ReturnType<typeof codexSdkConfig>, "developer_instructions">;

/** The `thread/start` params the backend sets (`v2/ThreadStartParams.ts`). */
export interface ThreadStartRequest {
  model?: string;
  cwd: string;
  approvalPolicy: "never";
  sandbox: typeof CODEX_BOX_SANDBOX;
  developerInstructions: string;
  config: ThreadConfig;
}

/** `thread/resume`: the same settings; only the thread id is read back, so no history (`v2/ThreadResumeParams.ts`). */
export type ThreadResumeRequest = ThreadStartRequest & { threadId: string; excludeTurns: true };

export interface TurnStartRequest { threadId: string; input: AppServerUserInput[] }
export interface TurnInterruptRequest { threadId: string; turnId: string }

/**
 * The thread's settings: the box sandbox, no approvals, the developer
 * instructions as their own field, and the fixed config with the box's
 * telemetry and connected-apps choices. `additionalDirectories` has no app-server field; the box
 * sandbox is full access, so it adds nothing.
 */
export function threadStartParams(options: { cwd: string; model: string | undefined; systemPrompt: string } & CodexBoxChoices): ThreadStartRequest {
  const { developer_instructions: developerInstructions, ...config } = codexSdkConfig({ systemPrompt: options.systemPrompt, analytics: options.analytics, connectedApps: options.connectedApps });
  return {
    ...(options.model === undefined ? {} : { model: options.model }),
    cwd: options.cwd,
    approvalPolicy: "never",
    sandbox: CODEX_BOX_SANDBOX,
    developerInstructions,
    config,
  };
}

export function threadResumeParams(threadId: string, thread: ThreadStartRequest): ThreadResumeRequest {
  return { threadId, ...thread, excludeTurns: true };
}

/**
 * Keep a resumed thread out of the host's Codex memories. `thread/start` stores
 * that from the config (`CODEX_FIXED_CONFIG`), but a thread keeps the mode it
 * was made with, and those made before 2026-12-28 were made with memory on.
 */
export function threadMemoryOffParams(threadId: string): { threadId: string; mode: "disabled" } {
  return { threadId, mode: "disabled" };
}

export function turnStartParams(params: TurnStartRequest): TurnStartRequest {
  return { threadId: params.threadId, input: params.input };
}

export function turnInterruptParams(params: TurnInterruptRequest): TurnInterruptRequest {
  return { threadId: params.threadId, turnId: params.turnId };
}

/** Answers to approval requests, which `approvalPolicy: "never"` should never cause (`server-requests.ts`). */
export const APPROVAL_ANSWERS = {
  commandExecution: { decision: "decline" },
  fileChange: { decision: "decline" },
  permissions: { permissions: {}, scope: "turn" },
} as const;
