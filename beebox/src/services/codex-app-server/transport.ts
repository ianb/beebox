/**
 * JSON-RPC over stdio to one `codex app-server` process: spawn, request
 * correlation with timeouts, notification and server-request dispatch, exit.
 *
 * It knows no chat or history nouns. Two clients use it: the history/admin
 * client (`../codex-history-server.ts`), which can only read, list and delete
 * threads, and the chat backend (plan:codex-chat-app-server).
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { Socket } from "node:net";
import { EventEmitter } from "node:events";
import { z } from "zod";
import { codexBinaryPath, codexCliArgs } from "../codex-binary.js";
import { jsonlLines } from "../../lib/jsonl-lines.js";
import { toError } from "../../shared/error-guards.js";

const rpcResponseSchema = z.looseObject({
  id: z.number(),
  result: z.unknown().optional(),
  error: z.looseObject({ code: z.number(), message: z.string() }).optional(),
});
const rpcMessageSchema = z.looseObject({
  id: z.number().optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
});

/** A JSON-RPC error answer, or a request the client gave up on (`rpcCode` null). */
export class AppServerRpcError extends Error {
  readonly operation: string;
  readonly rpcMessage: string;
  readonly rpcCode: number | null;

  constructor(options: { operation: string; rpcMessage: string; rpcCode: number | null }) {
    super(`Codex app-server request failed (${options.operation}): ${options.rpcMessage}`);
    this.name = "AppServerRpcError";
    this.operation = options.operation;
    this.rpcMessage = options.rpcMessage;
    this.rpcCode = options.rpcCode;
  }
}

export class AppServerExitError extends Error {
  readonly detail: string;

  constructor(options: { label: string; detail: string }) {
    super(`Codex ${options.label} app-server exited unexpectedly`);
    this.name = "AppServerExitError";
    this.detail = options.detail;
  }
}

export class AppServerClosedError extends Error {
  constructor(options: { label: string }) {
    super(`Codex ${options.label} app-server was closed by Bee Box`);
    this.name = "AppServerClosedError";
  }
}

/** A request the server sent us; the handler's return value is the JSON-RPC answer. */
export interface ServerRequest {
  id: number;
  method: string;
  params: unknown;
}

export type ServerRequestAnswer = { result: unknown } | { error: { code: number; message: string } };

interface PendingRequest {
  operation: string;
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

export interface AppServerTransportOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** Names the client in errors and logs ("history", "chat"). */
  label: string;
  /** Answers server requests; without it every one gets "method not supported". */
  onServerRequest?: ((request: ServerRequest) => ServerRequestAnswer) | undefined;
}

export class AppServerTransport {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly events = new EventEmitter();
  private readonly label: string;
  private readonly onServerRequest: AppServerTransportOptions["onServerRequest"];
  private nextId = 1;
  private stderr = "";
  private closing = false;

  constructor(options: AppServerTransportOptions) {
    this.label = options.label;
    this.onServerRequest = options.onServerRequest;
    this.child = spawn(codexBinaryPath(), codexCliArgs(["app-server", "--listen", "stdio://"]), {
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: options.env,
    });
    this.child.stderr.on("data", (chunk: Buffer) => { this.stderr += chunk.toString(); });
    this.readStdout().catch((error: unknown) => { this.failPending(toError(error)); });
    this.child.on("error", (error) => {
      this.failPending(new AppServerExitError({ label: this.label, detail: error.message }));
    });
    this.child.stdin.on("error", (error) => {
      this.failPending(new AppServerExitError({ label: this.label, detail: error.message }));
    });
    this.child.on("exit", (code, signal) => {
      if (this.closing) return;
      const error = new AppServerExitError({
        label: this.label,
        detail: `code=${String(code)} signal=${String(signal)} stderr=${this.stderr.trim()}`,
      });
      this.failPending(error);
      this.events.emit("exit", error);
    });
  }

  /** The `initialize` handshake, then the `initialized` notification. */
  async initialize(clientInfo: { name: string; title: string; version: string }): Promise<void> {
    await this.request({ operation: "initialize", params: { clientInfo, capabilities: { experimentalApi: true } }, timeoutMs: 180_000 });
    this.notify("initialized");
  }

  request({ operation, params, timeoutMs }: { operation: string; params: Record<string, unknown>; timeoutMs: number }): Promise<unknown> {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new AppServerRpcError({ operation, rpcMessage: "Operation timed out", rpcCode: null }));
      }, timeoutMs);
      this.pending.set(id, { operation, resolve, reject, timer });
      this.write({ id, method: operation, params });
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    this.write(params === undefined ? { method } : { method, params });
  }

  onNotification(listener: (method: string, params: unknown) => void): () => void {
    this.events.on("notification", listener);
    return () => this.events.off("notification", listener);
  }

  onExit(listener: (error: AppServerExitError) => void): () => void {
    this.events.on("exit", listener);
    return () => this.events.off("exit", listener);
  }

  /**
   * Whether this process holds the Node process open. An owner turns it off
   * while the server sits idle, so a process that is otherwise done exits
   * without waiting for the idle close.
   */
  keepProcessAlive(keep: boolean): void {
    if (keep) this.child.ref();
    else this.child.unref();
    // The pipes are sockets at runtime; each holds the process open as well.
    for (const stream of [this.child.stdin, this.child.stdout, this.child.stderr]) {
      if (!(stream instanceof Socket)) continue;
      if (keep) stream.ref();
      else stream.unref();
    }
  }

  close(): void {
    if (this.closing) return;
    this.closing = true;
    this.child.kill("SIGTERM");
    this.failPending(new AppServerClosedError({ label: this.label }));
  }

  private write(message: Record<string, unknown>): void {
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  /** Feed each stdout line to {@link handleLine}; a read failure fails every pending request. */
  private async readStdout(): Promise<void> {
    for await (const line of jsonlLines(this.child.stdout)) this.handleLine(line);
  }

  private handleLine(line: string): void {
    if (line.trim() === "") return;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch (error) {
      console.error(`[codex-${this.label}] invalid JSON from subprocess:`, error);
      return;
    }
    const message = rpcMessageSchema.safeParse(raw);
    if (!message.success) {
      console.error(`[codex-${this.label}] invalid protocol message:`, message.error);
      return;
    }
    const { id, method, params } = message.data;
    if (id !== undefined && method === undefined) this.handleResponse(raw);
    else if (id !== undefined && method !== undefined) this.answerServerRequest({ id, method, params });
    else if (method !== undefined) this.events.emit("notification", method, params);
  }

  private answerServerRequest(request: ServerRequest): void {
    const answer: ServerRequestAnswer = this.onServerRequest?.(request)
      ?? { error: { code: -32601, message: `Bee Box ${this.label} client does not accept server requests` } };
    this.write({ id: request.id, ...answer });
  }

  private handleResponse(raw: unknown): void {
    const parsed = rpcResponseSchema.safeParse(raw);
    if (!parsed.success) {
      console.error(`[codex-${this.label}] invalid response:`, parsed.error);
      return;
    }
    const pending = this.pending.get(parsed.data.id);
    if (pending === undefined) return;
    this.pending.delete(parsed.data.id);
    clearTimeout(pending.timer);
    if (parsed.data.error !== undefined) {
      pending.reject(new AppServerRpcError({
        operation: pending.operation,
        rpcMessage: parsed.data.error.message,
        rpcCode: parsed.data.error.code,
      }));
    } else {
      pending.resolve(parsed.data.result);
    }
  }

  private failPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
