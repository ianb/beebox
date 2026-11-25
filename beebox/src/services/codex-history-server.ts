/** Narrow app-server compatibility client for SDK-unsupported history operations. */

import { agentAllowlistEnv } from "../core/script-env/core.js";
import { AppServerRpcError, AppServerTransport, type AppServerExitError } from "./codex-app-server/transport.js";

/**
 * Codex reports "no such thread" as an ordinary JSON-RPC error, distinguished
 * only by its wording — the app-server has no dedicated code for it, and the
 * `code` we do receive is the same generic value it uses for other failures.
 * So the wording is the test, and this is the ONE place it is spelled: a
 * missing thread is a routine answer for two callers (`codexSessionExists`,
 * `loadSessionHistory`) and a copy of the pattern in each is a copy that can
 * drift out of agreement about what "missing" means.
 */
const NOT_FOUND_RPC_MESSAGE = /not found|not loaded|unknown thread/i;

export class CodexHistoryRpcError extends Error {
  readonly operation: string;
  readonly rpcMessage: string;
  /** The JSON-RPC error code, or `null` for a client-side failure (timeout). */
  readonly rpcCode: number | null;

  constructor(options: { operation: string; rpcMessage: string; rpcCode?: number | null }) {
    // The RPC message is IN the user-visible message, not only on the field
    // beside it. A bare "Codex history request failed" is what reached a chat
    // error banner when a rewound session registry sent a history read at a
    // thread that never existed (2026-09-03): the one string that said what
    // actually went wrong was the one the surface could not see.
    super(`Codex history request failed (${options.operation}): ${options.rpcMessage}`);
    this.name = "CodexHistoryRpcError";
    this.operation = options.operation;
    this.rpcMessage = options.rpcMessage;
    this.rpcCode = options.rpcCode ?? null;
  }

  /** Whether this is Codex saying the thread does not exist, rather than a real failure. */
  get isNotFound(): boolean {
    return NOT_FOUND_RPC_MESSAGE.test(this.rpcMessage);
  }
}

const HISTORY_REQUEST_TIMEOUT_MS = 180_000;

/** This client deliberately cannot start or control turns: it reads, lists and deletes threads only. */
export class CodexHistoryServer {
  private readonly transport: AppServerTransport;

  constructor(cwd: string) {
    this.transport = new AppServerTransport({ cwd, env: agentAllowlistEnv(), label: "history" });
  }

  async initialize(): Promise<void> {
    await historyErrors("initialize", this.transport.initialize({ name: "beebox-history", title: "Bee Box History", version: "1" }));
  }

  readThread(threadId: string): Promise<unknown> {
    return this.request("thread/read", { threadId, includeTurns: true });
  }

  listThreads(params: Record<string, unknown>): Promise<unknown> {
    return this.request("thread/list", params);
  }

  deleteThread(threadId: string): Promise<void> {
    return this.request("thread/delete", { threadId }).then(() => {});
  }

  onExit(listener: (error: AppServerExitError) => void): () => void {
    return this.transport.onExit(listener);
  }

  /**
   * Whether this server holds the Node process open. The owner turns it off
   * while the server sits idle, so a process that is otherwise done exits
   * without waiting for the idle close.
   */
  keepProcessAlive(keep: boolean): void {
    this.transport.keepProcessAlive(keep);
  }

  close(): void {
    this.transport.close();
  }

  private request(operation: string, params: Record<string, unknown>): Promise<unknown> {
    return historyErrors(operation, this.transport.request({ operation, params, timeoutMs: HISTORY_REQUEST_TIMEOUT_MS }));
  }
}

/** Callers branch on {@link CodexHistoryRpcError} (`isNotFound`); the transport's RPC error becomes one. */
async function historyErrors<T>(operation: string, pending: Promise<T>): Promise<T> {
  try {
    return await pending;
  } catch (error) {
    if (error instanceof AppServerRpcError) {
      throw new CodexHistoryRpcError({ operation, rpcMessage: error.rpcMessage, rpcCode: error.rpcCode });
    }
    throw error;
  }
}
