/**
 * An in-process stand-in for one app-server connection, for chat backend
 * tests that need exact control of frame order: the test answers each
 * request from a script, pushes notifications when it chooses, and can lose
 * the connection at any point. `fake-app-server.ts` covers the real
 * transport against a process.
 */

import { EventEmitter } from "node:events";
import { isRecord } from "../../../../src/shared/is-record.js";
import { eventually } from "@ianbicking/tap-check/check";
import type { AppServerConnection, ConnectAppServer } from "../../../../src/services/codex-app-server/transport.js";
import {
  AppServerClosedError,
  AppServerExitError,
  AppServerRpcError,
  type AppServerTransportOptions,
} from "../../../../src/services/codex-app-server/transport.js";

/** How the fake answers one request: a result, a result once `later` resolves, an RPC error, or never (so its timeout fires). */
export type FakeAnswer = { result: unknown } | { later: Promise<unknown> } | { error: string } | "hang";

export interface FakeConnection extends AppServerConnection {
  readonly options: AppServerTransportOptions;
  /** Every request, in order, with `initialize` included. */
  readonly requests: { operation: string; params: Record<string, unknown> }[];
  readonly closedByOwner: () => boolean;
  /** Deliver a notification, unless the connection is already lost or closed (as the transport does). */
  emit(method: string, params: unknown): void;
  /**
   * The connection is lost: pending requests fail and `onLoss` fires now; the
   * process exits at once, or when the returned function is called with
   * `holdExit`.
   */
  lose(detail: string, options?: { holdExit?: boolean }): () => void;
  /** Resolve once `operation` has been requested `count` times. */
  requested(operation: string, count?: number): Promise<void>;
}

export function createFakeConnection(
  options: AppServerTransportOptions,
  answer: (operation: string, params: Record<string, unknown>) => FakeAnswer,
): FakeConnection {
  const events = new EventEmitter();
  const pending = new Set<(error: Error) => void>();
  let ended: Error | null = null;
  let closed = false;
  let exit: () => void = () => {};
  const exited = new Promise<void>((resolve) => { exit = resolve; });
  const requests: FakeConnection["requests"] = [];

  const failPending = (error: Error): void => {
    for (const reject of pending) reject(error);
    pending.clear();
  };
  const lose = (detail: string, loseOptions?: { holdExit?: boolean }): (() => void) => {
    if (ended !== null) return () => {};
    const error = new AppServerExitError({ label: options.label, detail: `${detail} stderr=` });
    ended = error;
    failPending(error);
    events.emit("loss", error);
    if (loseOptions?.holdExit === true) return exit;
    exit();
    return () => {};
  };

  const request: AppServerConnection["request"] = ({ operation, params: sent, timeoutMs }) => {
    if (ended !== null) return Promise.reject(ended);
    // As it goes over the wire: a plain JSON object.
    const wire: unknown = JSON.parse(JSON.stringify(sent));
    const params = isRecord(wire) ? wire : {};
    requests.push({ operation, params });
    const reply = answer(operation, params);
    if (reply === "hang") {
      return new Promise((_resolve, reject) => {
        pending.add(reject);
        setTimeout(() => {
          if (!pending.delete(reject)) return;
          reject(new AppServerRpcError({ operation, rpcMessage: "Operation timed out", rpcCode: null }));
        }, timeoutMs);
      });
    }
    if ("later" in reply) return reply.later;
    if ("error" in reply) return Promise.reject(new AppServerRpcError({ operation, rpcMessage: reply.error, rpcCode: -32600 }));
    return Promise.resolve(reply.result);
  };

  return {
    options,
    requests,
    exited,
    closedByOwner: () => closed,
    request,
    async initialize(clientInfo) {
      await request({ operation: "initialize", params: { clientInfo }, timeoutMs: 1_000 });
    },
    notify() {},
    onNotification(listener) {
      events.on("notification", listener);
      return () => events.off("notification", listener);
    },
    onLoss(listener) {
      events.on("loss", listener);
      return () => events.off("loss", listener);
    },
    close() {
      if (ended !== null || closed) return;
      closed = true;
      ended = new AppServerClosedError({ label: options.label });
      failPending(ended);
      exit();
    },
    abandon(reason) { lose(`abandoned: ${reason}`); },
    emit(method, params) { if (ended === null) events.emit("notification", method, params); },
    lose,
    async requested(operation, count) {
      await eventually(
        () => requests.filter((entry) => entry.operation === operation).length >= (count ?? 1),
        { label: `${operation} requested ${String(count ?? 1)} time(s)` },
      );
    },
  };
}

/** A `connect` that hands out one fake per run, answering from `answer`. */
export function fakeConnector(answer: (operation: string, params: Record<string, unknown>) => FakeAnswer): {
  connect: ConnectAppServer;
  connections: FakeConnection[];
} {
  const connections: FakeConnection[] = [];
  return {
    connections,
    connect: (options) => {
      const connection = createFakeConnection(options, answer);
      connections.push(connection);
      return connection;
    },
  };
}
