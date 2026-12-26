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
import { isRecord } from "../../shared/is-record.js";

const rpcErrorSchema = z.looseObject({ code: z.number(), message: z.string() });
/** `RequestId` of the pinned protocol: the server may use strings; Bee Box's own ids are numbers. */
const requestIdSchema = z.union([z.number(), z.string()]);
const rpcMessageSchema = z.looseObject({
  id: requestIdSchema.optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
});

export interface ClientInfo { name: string; title: string; version: string }

/**
 * The `initialize` params (`InitializeParams.ts`; `pnpm codex-protocol`
 * typechecks this builder). `experimentalApi` is on because the backend reads
 * experimental fields (`rootTurnId`, `collabAgentToolCall`). The protocol
 * requires `requestAttestation`; it is off because Bee Box answers no
 * `attestation/generate` request.
 */
export function initializeParams(clientInfo: ClientInfo): { clientInfo: ClientInfo; capabilities: { experimentalApi: true; requestAttestation: false } } {
  return { clientInfo, capabilities: { experimentalApi: true, requestAttestation: false } };
}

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
  /** Echoed back unchanged in the answer. */
  id: number | string;
  method: string;
  params: unknown;
}

export type ServerRequestAnswer = { result: unknown } | { error: { code: number; message: string } };

/** stderr kept for diagnostics: the tail only, since a chat's process can live for hours. */
const STDERR_TAIL_BYTES = 16 * 1024;
/** After SIGTERM, how long to wait before SIGKILL. */
const KILL_GRACE_MS = 2_000;

interface PendingRequest {
  id: number;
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
  /** The box's `codexTelemetry` choice, on the command line; off when omitted (a client that belongs to no box). */
  analytics?: boolean | undefined;
  /** The box's `codexConnectedApps` choice; off when omitted, as above. */
  connectedApps?: boolean | undefined;
  /**
   * Whether an answer to a request that already timed out is loss, like any
   * other uncorrelated response. The chat sets it: its timeouts already end
   * the connection. The history client leaves it off, so a slow read that
   * answers after its timeout does not take down a server other reads share.
   */
  lateAnswerIsLoss?: boolean | undefined;
}

export class AppServerTransport {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  /** Requests that timed out: a late answer to one is not an uncorrelated frame. */
  private readonly expired = new Set<number>();
  private readonly events = new EventEmitter();
  private readonly label: string;
  private readonly onServerRequest: AppServerTransportOptions["onServerRequest"];
  private readonly lateAnswerIsLoss: boolean;
  private nextId = 1;
  private stderr = "";
  private closing = false;
  /** Set once the connection is lost; a later request fails with it at once. */
  private lostError: AppServerExitError | null = null;
  private exitDetail: string | null = null;
  /** Resolves once the process has exited, whatever ended it. */
  readonly exited: Promise<void>;

  constructor(options: AppServerTransportOptions) {
    this.label = options.label;
    this.onServerRequest = options.onServerRequest;
    this.lateAnswerIsLoss = options.lateAnswerIsLoss === true;
    this.child = spawn(codexBinaryPath(), codexCliArgs(["app-server", "--listen", "stdio://"], { analytics: options.analytics === true, connectedApps: options.connectedApps === true }), {
      cwd: options.cwd,
      stdio: ["pipe", "pipe", "pipe"],
      env: options.env,
    });
    this.exited = new Promise((resolve) => {
      this.child.once("exit", () => { resolve(); });
      // A process that never started (a missing binary) sends no exit event.
      this.child.once("error", () => { if (this.child.pid === undefined) resolve(); });
    });
    this.child.stderr.on("data", (chunk: Buffer) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-STDERR_TAIL_BYTES);
    });
    this.readStdout().then(
      // Output ends just before the exit event; wait briefly so the loss names the exit code.
      () => {
        const settleWindow = new Promise((resolve) => { setTimeout(resolve, KILL_GRACE_MS).unref(); });
        void Promise.race([this.exited, settleWindow]).then(() => { this.lose(this.exitDetail ?? "stdout ended"); });
      },
      (error: unknown) => { this.lose(`stdout read failed: ${toError(error).message}`); },
    );
    this.child.on("error", (error) => { this.lose(error.message); });
    this.child.stdin.on("error", (error) => { this.lose(`stdin: ${error.message}`); });
    this.child.on("exit", (code, signal) => {
      this.exitDetail = `code=${String(code)} signal=${String(signal)}`;
      this.lose(this.exitDetail);
    });
  }

  /** The `initialize` handshake, then the `initialized` notification. */
  async initialize(clientInfo: ClientInfo): Promise<void> {
    await this.request({ operation: "initialize", params: initializeParams(clientInfo), timeoutMs: 180_000 });
    this.notify("initialized");
  }

  request({ operation, params, timeoutMs }: { operation: string; params: object; timeoutMs: number }): Promise<unknown> {
    // Written to a dead process, the request would wait out its whole timeout.
    if (this.lostError !== null) return Promise.reject(this.lostError);
    if (this.closing) return Promise.reject(new AppServerClosedError({ label: this.label }));
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.expired.add(id);
        reject(new AppServerRpcError({ operation, rpcMessage: "Operation timed out", rpcCode: null }));
      }, timeoutMs);
      this.pending.set(id, { id, operation, resolve, reject, timer });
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

  /**
   * Fires once, synchronously, the moment the connection is declared lost and
   * before the process is reaped. From then on no frame is dispatched. An
   * owner closes admission here and waits on {@link exited} before letting
   * anything resume the same thread. Not fired after {@link close}.
   */
  onLoss(listener: (error: AppServerExitError) => void): () => void {
    this.events.on("loss", listener);
    return () => this.events.off("loss", listener);
  }

  /**
   * Fires once when the connection is lost: the process exited, its output
   * ended or could not be read, it wrote a line that is not protocol, or the
   * owner abandoned it. By then the process has exited. Not fired after
   * {@link close}.
   */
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
    if (this.closing || this.lostError !== null) return;
    this.closing = true;
    this.failPending(new AppServerClosedError({ label: this.label }));
    this.terminate();
  }

  /**
   * Give up on this connection: a request's answer may never come (a
   * `turn/start` that timed out may already have reached Codex). Runs the
   * loss path, so {@link onExit} listeners fire after the process is gone.
   */
  abandon(reason: string): void {
    this.lose(`abandoned: ${reason}`);
  }

  /**
   * The one loss path. Pending requests fail at once; the exit event waits
   * until the process is really gone, so whoever starts a new process on the
   * same thread never shares it with one still writing.
   */
  private lose(detail: string): void {
    if (this.closing || this.lostError !== null) return;
    const error = new AppServerExitError({ label: this.label, detail: `${detail} stderr=${this.stderr.trim()}` });
    this.lostError = error;
    this.failPending(error);
    this.events.emit("loss", error);
    this.terminate();
    void this.exited.then(() => { this.events.emit("exit", error); });
  }

  private terminate(): void {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    this.child.kill("SIGTERM");
    const escalate = setTimeout(() => { this.child.kill("SIGKILL"); }, KILL_GRACE_MS);
    escalate.unref();
    void this.exited.then(() => { clearTimeout(escalate); });
  }

  private write(message: Record<string, unknown>): void {
    if (this.closing || this.lostError !== null) return;
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  /** Feed each stdout line to {@link handleLine}; a read failure fails every pending request. */
  private async readStdout(): Promise<void> {
    for await (const line of jsonlLines(this.child.stdout)) this.handleLine(line);
  }

  private handleLine(line: string): void {
    // Frames buffered behind a loss (or after close) are not dispatched.
    if (this.closing || this.lostError !== null || line.trim() === "") return;
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch (error) {
      this.lose(`invalid JSON from subprocess: ${toError(error).message}`);
      return;
    }
    const message = rpcMessageSchema.safeParse(raw);
    if (!message.success) {
      this.lose(`invalid protocol message: ${message.error.message}`);
      return;
    }
    // A response carries no method; it is matched to its request by id.
    const { id, method, params } = message.data;
    if (id !== undefined && method === undefined) this.handleResponse(id, raw);
    else if (id !== undefined && method !== undefined) this.answerServerRequest({ id, method, params });
    else if (method !== undefined) this.events.emit("notification", method, params);
    else this.lose("protocol message with neither id nor method");
  }

  private answerServerRequest(request: ServerRequest): void {
    const answer: ServerRequestAnswer = this.onServerRequest?.(request)
      ?? { error: { code: -32601, message: `Bee Box ${this.label} client does not accept server requests` } };
    this.write({ id: request.id, ...answer });
  }

  /** A response: matched to a pending request by id, carrying exactly one of `result` (null included) and `error`. */
  private handleResponse(id: number | string, raw: unknown): void {
    const pending = typeof id === "number" ? this.pending.get(id) : undefined;
    if (pending === undefined) {
      // A late answer to a request that timed out is known; only an owner that does not treat it as loss skips it.
      if (typeof id === "number" && this.expired.delete(id) && !this.lateAnswerIsLoss) return;
      this.lose(`response to no pending request (id ${String(id)})`);
      return;
    }
    const hasResult = isRecord(raw) && "result" in raw;
    const error = isRecord(raw) && "error" in raw ? rpcErrorSchema.safeParse(raw["error"]) : null;
    if (hasResult === (error !== null)) {
      this.lose(`response ${String(id)} must carry exactly one of result and error`);
      return;
    }
    if (error?.success === false) {
      this.lose(`invalid error response: ${error.error.message}`);
      return;
    }
    this.pending.delete(pending.id);
    clearTimeout(pending.timer);
    if (error === null) pending.resolve(isRecord(raw) ? raw["result"] : undefined);
    else pending.reject(new AppServerRpcError({ operation: pending.operation, rpcMessage: error.data.message, rpcCode: error.data.code }));
  }

  private failPending(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

/** The part of {@link AppServerTransport} the chat backend uses; its tests pass an in-process fake. */
export type AppServerConnection = Pick<
  AppServerTransport,
  "initialize" | "request" | "notify" | "onNotification" | "onLoss" | "close" | "abandon" | "exited"
>;

export type ConnectAppServer = (options: AppServerTransportOptions) => AppServerConnection;
