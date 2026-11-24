/**
 * A stand-in for `codex app-server` that speaks newline-delimited JSON-RPC on
 * stdio, for transport and chat-backend tests. `installFakeCodexAppServer`
 * writes a wrapper script and points `BBX_CODEX_BINARY` at it; the mode comes
 * from `FAKE_APP_SERVER_MODE` in the spawned process's environment.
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
  | "stderr-flood";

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

function serve(mode: FakeAppServerMode): void {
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
      if (mode === "server-request") send({ id: 900, method: "item/permissions/requestApproval", params: {} });
      return;
    }
    if (mode === "exit-on-request") process.exit(3);
    send({ id, result: { echoed: method } });
  });
}

if (process.argv[1] !== undefined && import.meta.filename === path.resolve(process.argv[1])) {
  const mode = process.env["FAKE_APP_SERVER_MODE"];
  if (mode !== "echo" && mode !== "garbage" && mode !== "exit-on-request" && mode !== "server-request" && mode !== "stderr-flood") {
    process.stderr.write(`unknown FAKE_APP_SERVER_MODE: ${String(mode)}\n`);
    process.exit(2);
  }
  serve(mode);
}
