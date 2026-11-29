/**
 * A stand-in for `codex app-server` that speaks newline-delimited JSON-RPC on
 * stdio, for transport and chat-backend tests. `installFakeCodexAppServer`
 * writes a wrapper script and points `BBX_CODEX_BINARY` at it; the mode comes
 * from `FAKE_APP_SERVER_MODE` in the spawned process's environment. The
 * `script` mode answers from `FAKE_APP_SERVER_SCRIPT` ({@link fakeScriptEnv}).
 *
 * Run as a process (the wrapper executes this file); imported, it only
 * exports the installer.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { createInterface } from "node:readline";

export type FakeAppServerMode =
  /** Answer every request with `{ echoed: <method> }`. */
  | "echo"
  /** After `initialize`, write a line that is not JSON. */
  | "garbage"
  /** Exit with code 3 on the first request after `initialize`. */
  | "exit-on-request"
  /** After `initialize`, send a server request and report its answer as a notification. */
  | "server-request"
  /** Write 40 KB of stderr, then exit with code 4. */
  | "stderr-flood"
  /** Answer each method from the JSON script in `FAKE_APP_SERVER_SCRIPT`. */
  | "script"
  /**
   * After `initialize`, write a line that is not JSON and a valid
   * notification in one write, and ignore SIGTERM so the exit waits for SIGKILL.
   */
  | "garbage-then-frame";

const FAKE_MODES: readonly FakeAppServerMode[] = ["echo", "garbage", "exit-on-request", "server-request", "stderr-flood", "script", "garbage-then-frame"];

/** One scripted answer: a result or an error, then notifications, then optionally an exit. */
export interface FakeReply {
  /** Wait this long before answering. */
  delayMs?: number;
  /** Sent as the whole answer, merged over `{ id }`: for malformed or uncorrelated responses. */
  answer?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
  /** Frames written after the answer, each `{ method, params }`; one with an `id` is a server request. */
  followUps?: { method: string; params: unknown; id?: number | string }[];
  exit?: number;
}

/** Replies per request method, used in order; the last one repeats. */
export type FakeScript = Record<string, FakeReply[]>;

/** The environment that runs `script` mode with this script. */
export function fakeScriptEnv(script: FakeScript): Record<string, string> {
  return { FAKE_APP_SERVER_MODE: "script", FAKE_APP_SERVER_SCRIPT: JSON.stringify(script) };
}

/** Write the wrapper script into `dir` and point `BBX_CODEX_BINARY` at it; returns the previous value. */
export function installFakeCodexAppServer(dir: string): string | undefined {
  const tsx = import.meta.resolve("tsx");
  const self = import.meta.filename;
  const wrapper = path.join(dir, "fake-codex");
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec "${process.execPath}" --import "${tsx}" "${self}" "$@"\n`, { mode: 0o755 });
  const previous = process.env["BBX_CODEX_BINARY"];
  process.env["BBX_CODEX_BINARY"] = wrapper;
  return previous;
}

function send(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function scripted(script: FakeScript, { id, method }: { id: unknown; method: string }): void {
  const replies = script[method] ?? [];
  const reply = replies.length > 1 ? replies.shift() : replies[0];
  if (reply?.delayMs !== undefined) {
    const { delayMs, ...now } = reply;
    setTimeout(() => { answer(now, { id, method }); }, delayMs);
    return;
  }
  answer(reply, { id, method });
}

function answer(reply: FakeReply | undefined, { id, method }: { id: unknown; method: string }): void {
  if (reply === undefined) {
    send({ id, error: { code: -32601, message: `fake: no script for ${method}` } });
    return;
  }
  if (reply.answer !== undefined) send({ id, ...reply.answer });
  else send(reply.error === undefined ? { id, result: reply.result ?? {} } : { id, error: reply.error });
  for (const frame of reply.followUps ?? []) send(frame);
  if (reply.exit !== undefined) process.exit(reply.exit);
}

function serve(mode: FakeAppServerMode): void {
  // eslint-disable-next-line no-restricted-syntax -- test fixture: the script is written by the test through fakeScriptEnv
  const script = mode === "script" ? JSON.parse(process.env["FAKE_APP_SERVER_SCRIPT"] ?? "{}") as FakeScript : {};
  if (mode === "stderr-flood") {
    process.stderr.write(`${"x".repeat(40 * 1024)}\nlast words\n`, () => process.exit(4));
    return;
  }
  let initialized = false;
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    const message: unknown = JSON.parse(line);
    if (typeof message !== "object" || message === null) return;
    const id = "id" in message ? message.id : undefined;
    const method = "method" in message ? message.method : undefined;
    if (method === undefined) {
      // An answer to our server request.
      send({ method: "fake/answer", params: message });
      return;
    }
    if (id === undefined) return;
    if (!initialized) {
      initialized = true;
      send({ id, result: { userAgent: "fake" } });
      if (mode === "garbage") process.stdout.write("this is not json\n");
      if (mode === "garbage-then-frame") {
        process.on("SIGTERM", () => { /* ignore: the transport must not wait on a polite exit */ });
        process.stdout.write(`this is not json\n${JSON.stringify({ method: "turn/completed", params: { threadId: "t" } })}\n`);
      }
      if (mode === "server-request") send({ id: 900, method: "item/permissions/requestApproval", params: {} });
      return;
    }
    if (mode === "exit-on-request") process.exit(3);
    if (mode === "script" && typeof method === "string") scripted(script, { id, method });
    else send({ id, result: { echoed: method } });
  });
}

if (process.argv[1] !== undefined && import.meta.filename === path.resolve(process.argv[1])) {
  const mode = FAKE_MODES.find((known) => known === process.env["FAKE_APP_SERVER_MODE"]);
  if (mode === undefined) {
    process.stderr.write(`unknown FAKE_APP_SERVER_MODE: ${String(process.env["FAKE_APP_SERVER_MODE"])}\n`);
    process.exit(2);
  }
  serve(mode);
}
